import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import getTaskAgentChat, {
  type TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";
import sendTaskAgentMessage, {
  type SentChatMessage,
} from "@/fetchers/agent/send-task-agent-message";
import { agentKeys } from "@/hooks/queries/agent/agent-keys";
import {
  chatMessage,
  chatPage,
} from "@/hooks/queries/agent/chat-page-fixtures";
import { useTaskAgentChat } from "@/hooks/queries/agent/use-task-agent-chat";
import { HttpError } from "@/lib/http-error";
import { invalidateTaskStatusChange } from "@/lib/invalidate-task-status-change";
import { useChatSendsInFlight } from "./use-chat-sends-in-flight";
import { useSendTaskAgentMessage } from "./use-send-task-agent-message";

vi.mock("@/fetchers/agent/get-task-agent-chat", () => ({ default: vi.fn() }));
vi.mock("@/fetchers/agent/send-task-agent-message", () => ({
  default: vi.fn(),
}));
vi.mock("@/lib/invalidate-task-status-change", () => ({
  invalidateTaskStatusChange: vi.fn(),
}));

const fetchChat = vi.mocked(getTaskAgentChat);
const send = vi.mocked(sendTaskAgentMessage);
const variables = { body: "Where is the export?", clientId: "client-m1" };
const queued = chatMessage("m1");

let queryClient: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const renderSend = () =>
  renderHook(() => useSendTaskAgentMessage({ taskId: "t1", projectId: "p1" }), {
    wrapper,
  });

beforeEach(() => {
  vi.resetAllMocks();
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

it("shows a message on its way until the refetched thread lists it", async () => {
  fetchChat.mockResolvedValueOnce(chatPage([1]));
  const thread = renderHook(
    () => useTaskAgentChat("t1", { open: true, runActive: false }),
    { wrapper },
  );
  await waitFor(() => expect(thread.result.current.isSuccess).toBe(true));
  const inFlight = renderHook(() => useChatSendsInFlight("t1"), { wrapper });
  const otherTask = renderHook(() => useChatSendsInFlight("t2"), { wrapper });

  const sent = deferred<SentChatMessage>();
  send.mockReturnValueOnce(sent.promise);
  const refetch = deferred<TaskAgentChat>();
  fetchChat.mockReturnValueOnce(refetch.promise);
  const sending = renderSend();
  act(() => sending.result.current.mutate(variables));
  await waitFor(() => expect(inFlight.result.current).toEqual([variables]));
  expect(otherTask.result.current).toEqual([]);
  expect(send).toHaveBeenCalledWith("t1", variables);

  act(() => sent.resolve({ message: queued, mode: "answer", runId: "r1" }));
  await waitFor(() =>
    expect(fetchChat).toHaveBeenLastCalledWith(
      "t1",
      { after: 1 },
      expect.any(AbortSignal),
    ),
  );
  expect(inFlight.result.current).toEqual([variables]);

  act(() => refetch.resolve(chatPage([], { messages: [queued] })));
  await waitFor(() => expect(inFlight.result.current).toEqual([]));
  expect(
    queryClient.getQueryData<TaskAgentChat>(agentKeys.chat("t1"))?.messages,
  ).toEqual([queued]);
  expect(invalidateTaskStatusChange).not.toHaveBeenCalled();
});

it("keeps a sent message in the thread when the refresh after it fails", async () => {
  fetchChat.mockResolvedValueOnce(chatPage([1]));
  const thread = renderHook(
    () => useTaskAgentChat("t1", { open: true, runActive: false }),
    { wrapper },
  );
  await waitFor(() => expect(thread.result.current.isSuccess).toBe(true));

  send.mockResolvedValueOnce({ message: queued, mode: "answer", runId: "r1" });
  fetchChat.mockRejectedValueOnce(new HttpError(400, "Bad request"));
  const sending = renderSend();
  await act(() => sending.result.current.mutateAsync(variables));

  await waitFor(() => expect(thread.result.current.isError).toBe(true));
  expect(thread.result.current.data?.messages).toEqual([queued]);
});

it("refreshes the task's status when the message starts follow-up work", async () => {
  send.mockResolvedValueOnce({
    message: queued,
    mode: "follow_up",
    runId: "r2",
  });
  const sending = renderSend();

  await act(() => sending.result.current.mutateAsync(variables));

  expect(invalidateTaskStatusChange).toHaveBeenCalledWith(queryClient, {
    id: "t1",
    projectId: "p1",
  });
});

it("hands a refusal to the caller and refreshes the agent state", async () => {
  const refusal = new Error("AI_AGENT_CHAT_BLOCKED");
  send.mockRejectedValueOnce(refusal);
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const sending = renderSend();

  await act(() =>
    expect(sending.result.current.mutateAsync(variables)).rejects.toBe(refusal),
  );

  expect(invalidate).toHaveBeenCalledWith({ queryKey: agentKeys.task("t1") });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: agentKeys.chat("t1") });
});
