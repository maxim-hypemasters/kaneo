import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import getTaskAgentChat, {
  type TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";
import { agentKeys } from "./agent-keys";
import { chatMessage, chatPage, entryIds } from "./chat-page-fixtures";
import { useLoadEarlierTaskAgentChat } from "./use-load-earlier-task-agent-chat";
import { useTaskAgentChat } from "./use-task-agent-chat";

vi.mock("@/fetchers/agent/get-task-agent-chat", () => ({ default: vi.fn() }));

const fetchChat = vi.mocked(getTaskAgentChat);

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

// What a socket message does.
const invalidateThread = () =>
  act(() => {
    void queryClient.invalidateQueries({ queryKey: agentKeys.chat("t1") });
  });

function renderThread(open = true) {
  return renderHook(
    ({ open }) => useTaskAgentChat("t1", { open, runActive: false }),
    { wrapper, initialProps: { open } },
  );
}

beforeEach(() => {
  fetchChat.mockReset();
  // The app's defaults: a mounting query keeps what is cached.
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { refetchOnMount: false, refetchOnWindowFocus: false },
    },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
});

it("fetches nothing while closed, then the latest page, then only what came after it", async () => {
  fetchChat.mockResolvedValueOnce(
    chatPage([1, 2, 3], { hasMore: true, messages: [chatMessage("m1")] }),
  );
  const { result, rerender } = renderThread(false);
  expect(fetchChat).not.toHaveBeenCalled();

  rerender({ open: true });
  await waitFor(() => expect(entryIds(result.current.data)).toEqual([1, 2, 3]));
  expect(fetchChat).toHaveBeenLastCalledWith(
    "t1",
    { after: undefined },
    expect.any(AbortSignal),
  );

  fetchChat.mockResolvedValueOnce(chatPage([4, 5]));
  invalidateThread();
  await waitFor(() =>
    expect(entryIds(result.current.data)).toEqual([1, 2, 3, 4, 5]),
  );
  expect(fetchChat).toHaveBeenLastCalledWith(
    "t1",
    { after: 3 },
    expect.any(AbortSignal),
  );
  expect(result.current.data).toMatchObject({ messages: [], hasMore: true });
});

it("fetches what came after the cached thread when it opens again", async () => {
  queryClient.setQueryData(agentKeys.chat("t1"), chatPage([7, 8]));
  fetchChat.mockResolvedValueOnce(chatPage([9]));

  const { result } = renderThread();

  await waitFor(() => expect(entryIds(result.current.data)).toEqual([7, 8, 9]));
  expect(fetchChat).toHaveBeenCalledExactlyOnceWith(
    "t1",
    { after: 8 },
    expect.any(AbortSignal),
  );
});

it("keeps a page that Show earlier added while a poll was on its way", async () => {
  fetchChat.mockResolvedValueOnce(chatPage([101, 102], { hasMore: true }));
  const thread = renderThread();
  const earlier = renderHook(() => useLoadEarlierTaskAgentChat("t1"), {
    wrapper,
  });
  await waitFor(() =>
    expect(entryIds(thread.result.current.data)).toEqual([101, 102]),
  );

  const poll = deferred<TaskAgentChat>();
  fetchChat.mockReturnValueOnce(poll.promise);
  invalidateThread();
  await waitFor(() =>
    expect(fetchChat).toHaveBeenLastCalledWith(
      "t1",
      { after: 102 },
      expect.any(AbortSignal),
    ),
  );

  fetchChat.mockResolvedValueOnce(chatPage([99, 100]));
  await act(() => earlier.result.current.mutateAsync());
  expect(fetchChat).toHaveBeenLastCalledWith("t1", { before: 101 });
  await waitFor(() =>
    expect(entryIds(thread.result.current.data)).toEqual([99, 100, 101, 102]),
  );

  act(() => poll.resolve(chatPage([103], { hasMore: true })));
  await waitFor(() =>
    expect(entryIds(thread.result.current.data)).toEqual([
      99, 100, 101, 102, 103,
    ]),
  );
  expect(thread.result.current.data?.hasMore).toBe(false);
});

it("adds a page from Show earlier to what a poll brought meanwhile", async () => {
  fetchChat.mockResolvedValueOnce(chatPage([101, 102], { hasMore: true }));
  const thread = renderThread();
  const earlier = renderHook(() => useLoadEarlierTaskAgentChat("t1"), {
    wrapper,
  });
  await waitFor(() =>
    expect(entryIds(thread.result.current.data)).toEqual([101, 102]),
  );

  const page = deferred<TaskAgentChat>();
  fetchChat.mockReturnValueOnce(page.promise);
  let loaded: Promise<void> | undefined;
  act(() => {
    loaded = earlier.result.current.mutateAsync();
  });
  await waitFor(() =>
    expect(fetchChat).toHaveBeenLastCalledWith("t1", { before: 101 }),
  );

  fetchChat.mockResolvedValueOnce(chatPage([103]));
  invalidateThread();
  expect(fetchChat).toHaveBeenLastCalledWith(
    "t1",
    { after: 102 },
    expect.any(AbortSignal),
  );
  await waitFor(() =>
    expect(entryIds(thread.result.current.data)).toEqual([101, 102, 103]),
  );

  await act(async () => {
    page.resolve(chatPage([99, 100]));
    await loaded;
  });
  await waitFor(() =>
    expect(entryIds(thread.result.current.data)).toEqual([
      99, 100, 101, 102, 103,
    ]),
  );
  expect(thread.result.current.data?.hasMore).toBe(false);
});

it("polls every 15 seconds only while a run is active", async () => {
  vi.useFakeTimers();
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  fetchChat.mockResolvedValue(chatPage([1]));
  const { rerender } = renderHook(
    ({ runActive }) => useTaskAgentChat("t1", { open: true, runActive }),
    { wrapper, initialProps: { runActive: true } },
  );
  await advance(0);
  expect(fetchChat).toHaveBeenCalledTimes(1);

  await advance(15_000);
  expect(fetchChat).toHaveBeenCalledTimes(2);
  expect(fetchChat).toHaveBeenLastCalledWith(
    "t1",
    { after: 1 },
    expect.any(AbortSignal),
  );

  rerender({ runActive: false });
  await advance(60_000);
  expect(fetchChat).toHaveBeenCalledTimes(2);
});
