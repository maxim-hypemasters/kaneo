import type {
  ChatEntry,
  ChatMessage,
  TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";

// Thread pages for tests.

export function chatEntry(id: number): ChatEntry {
  return {
    id,
    kind: "hermes",
    body: `Line ${id}`,
    continued: false,
    system: null,
    author: null,
    clientId: null,
    runId: "run-1",
    createdAt: "2026-12-07T10:00:00.000Z",
  };
}

export function chatMessage(id: string): ChatMessage {
  return {
    id,
    body: "Where is the export implemented?",
    status: "queued",
    dropReason: null,
    author: { id: "user-1", name: "Ada" },
    clientId: `client-${id}`,
    runId: "run-1",
    createdAt: "2026-12-07T10:00:00.000Z",
  };
}

export function chatPage(
  ids: number[],
  overrides: Partial<TaskAgentChat> = {},
): TaskAgentChat {
  return {
    entries: ids.map(chatEntry),
    messages: [],
    hasMore: false,
    reset: false,
    ...overrides,
  };
}

export const entryIds = (thread: TaskAgentChat | undefined) =>
  thread?.entries.map((entry) => entry.id);
