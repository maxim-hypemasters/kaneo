import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useProjectWebSocket } from "./use-project-websocket";

const mocks = vi.hoisted(() => ({
  client: {
    getQueryCache: () => ({ findAll: () => [], subscribe: () => () => {} }),
    getQueryState: vi.fn(),
    getQueryData: vi.fn(),
    setQueryData: vi.fn(),
    getQueriesData: vi.fn().mockReturnValue([]),
    invalidateQueries: vi.fn(),
    isFetching: vi.fn(),
    cancelQueries: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => mocks.client,
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@kaneo/libs", () => ({ windowId: "test" }));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "u" } } }) },
}));
vi.mock("@/fetchers/task/get-task", () => ({
  default: () => new Promise(() => {}),
}));

class Socket {
  static current: Socket;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  close = vi.fn();
  constructor() {
    Socket.current = this;
  }
  message(body: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify({ projectId: "p", ...body }) });
  }
}

const invalidatedKeys = () =>
  mocks.client.invalidateQueries.mock.calls.map(
    ([filters]) => filters?.queryKey,
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  mocks.client.invalidateQueries.mockReset().mockResolvedValue(undefined);
  mocks.client.isFetching.mockReset().mockReturnValue(0);
  mocks.client.getQueryData.mockReset();
  // A board that is still loading queues board messages; agent state must
  // not wait behind it.
  mocks.client.getQueryState.mockReturnValue({ fetchStatus: "fetching" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("refreshes only that task's agent state", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "TASK_AGENT_UPDATED", taskId: "t1" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([["task-agent", "t1"]]);
});

it("refreshes every task's agent state when the project settings change", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "TASK_AGENT_UPDATED" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([["task-agent"]]);
});

it("refreshes only that task's chat thread, not its agent state", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "TASK_AGENT_CHAT_UPDATED", taskId: "t1" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([["task-agent-chat", "t1"]]);
});

it("never cancels a thread fetch on its way, and fetches once more after it", async () => {
  let fetched = () => {};
  mocks.client.isFetching.mockReturnValue(1);
  mocks.client.invalidateQueries.mockReturnValueOnce(
    new Promise<void>((done) => {
      fetched = done;
    }),
  );
  renderHook(() => useProjectWebSocket("p"));
  // Hermes works: a message about every second, while one fetch is slow.
  for (let message = 0; message < 3; message += 1)
    Socket.current.message({ type: "TASK_AGENT_CHAT_UPDATED", taskId: "t1" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(mocks.client.invalidateQueries).toHaveBeenCalledTimes(3);

  mocks.client.isFetching.mockReturnValue(0);
  fetched();
  await vi.advanceTimersByTimeAsync(0);

  expect(invalidatedKeys()).toEqual(
    Array.from({ length: 4 }, () => ["task-agent-chat", "t1"]),
  );
  for (const [, options] of mocks.client.invalidateQueries.mock.calls)
    expect(options).toEqual({ cancelRefetch: false });
});

it("refreshes the agent state for a thread's first line, which shows the thread to readers", async () => {
  const cached = (hasThread: boolean) => (key: readonly unknown[]) =>
    key[0] === "task-agent" ? { chat: { hasThread } } : undefined;
  mocks.client.getQueryData.mockImplementation(cached(false));
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "TASK_AGENT_CHAT_UPDATED", taskId: "t1" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([
    ["task-agent-chat", "t1"],
    ["task-agent", "t1"],
  ]);

  mocks.client.invalidateQueries.mockClear();
  mocks.client.getQueryData.mockImplementation(cached(true));
  Socket.current.message({ type: "TASK_AGENT_CHAT_UPDATED", taskId: "t1" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([["task-agent-chat", "t1"]]);
});

it("refreshes every chat thread for a chat message without a task", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "TASK_AGENT_CHAT_UPDATED" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([["task-agent-chat"]]);
});

it("refreshes agent state and chat threads after reconnecting, keeping fetches on their way", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.onopen?.();
  Socket.current.onclose?.();
  await vi.advanceTimersByTimeAsync(1000);
  mocks.client.invalidateQueries.mockClear();
  Socket.current.onopen?.();

  for (const queryKey of [["task-agent"], ["task-agent-chat"]])
    expect(mocks.client.invalidateQueries).toHaveBeenCalledWith(
      { queryKey },
      { cancelRefetch: false },
    );
});

it("refreshes the task views offering test cases when test cases change", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "TEST_CASES_UPDATED" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toEqual([["test-cases", "p"], ["task-agent"]]);
  const [{ predicate }] = mocks.client.invalidateQueries.mock.calls[1];
  const query = (suggestions?: { kind: string }[]) => ({
    state: { data: suggestions ? { assessment: { suggestions } } : undefined },
  });
  expect(predicate(query([{ kind: "test_cases" }]))).toBe(true);
  expect(predicate(query([{ kind: "priority" }]))).toBe(false);
  expect(predicate(query())).toBe(false);
});

it("leaves agent state alone when only milestones change", async () => {
  renderHook(() => useProjectWebSocket("p"));
  Socket.current.message({ type: "MILESTONES_UPDATED" });
  await vi.advanceTimersByTimeAsync(1000);

  expect(invalidatedKeys()).toContainEqual(["test-cases", "p"]);
  expect(invalidatedKeys()).not.toContainEqual(["task-agent"]);
});
