import type { AgentRun } from "@/fetchers/agent/get-task-agent";
import type {
  ChatEntry,
  ChatMessage,
  ChatSystemData,
  TaskChatState,
} from "@/fetchers/agent/get-task-agent-chat";
import {
  chatEntry,
  chatMessage,
} from "@/hooks/queries/agent/chat-page-fixtures";
import type { ChatAgent } from "./thread-starts-open";

// Thread entries, messages and agent states for the chat's tests.

export function hermesEntry(
  id: number,
  body = `Answer ${id}`,
  continued = false,
): ChatEntry {
  return { ...chatEntry(id), body, continued };
}

export function personEntry(
  id: number,
  body: string,
  clientId: string | null = null,
): ChatEntry {
  return {
    ...chatEntry(id),
    kind: "person",
    body,
    author: { id: "user-2", name: "Grace" },
    clientId,
  };
}

export function toolEntry(
  id: number,
  body = `read src/export-${id}.ts`,
): ChatEntry {
  return { ...chatEntry(id), kind: "tool", body };
}

export function failedToolEntry(
  id: number,
  body = "pnpm test\nError: 2 tests failed",
): ChatEntry {
  return { ...chatEntry(id), kind: "tool_failed", body };
}

export function systemEntry(
  id: number,
  system: ChatSystemData,
  body = "",
): ChatEntry {
  return { ...chatEntry(id), kind: "system", body, system };
}

export function queuedMessage(
  id: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return { ...chatMessage(id), ...overrides };
}

export function droppedMessage(
  id: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    ...chatMessage(id),
    status: "dropped",
    dropReason: "not_delivered",
    ...overrides,
  };
}

export function chatState(
  overrides: Partial<TaskChatState> = {},
): TaskChatState {
  return {
    hasThread: true,
    answering: null,
    mode: "answer",
    blockers: [],
    branch: null,
    ...overrides,
  };
}

export function shipRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: "r1",
    kind: "ship",
    status: "running",
    followUp: false,
    phase: null,
    requestedBy: null,
    cancelRequested: false,
    result: null,
    errorCode: null,
    error: null,
    createdAt: "2026-12-07T10:00:00.000Z",
    startedAt: "2026-12-07T10:00:05.000Z",
    finishedAt: null,
    ...overrides,
  };
}

export function chatAgent({
  chat = {},
  activeRun = null,
  canChat = true,
  online = true,
  openQuestions = false,
}: {
  chat?: Partial<TaskChatState>;
  activeRun?: AgentRun | null;
  canChat?: boolean;
  online?: boolean;
  openQuestions?: boolean;
} = {}): ChatAgent {
  return {
    chat: chatState(chat),
    runner: { configured: true, online, canChat },
    ship: { activeRun },
    assessment: openQuestions
      ? {
          score: 40,
          verdict: "needs_clarification",
          questions: [
            {
              id: "q1",
              text: "Which format should exports use?",
              options: ["CSV", "JSON"],
              blocking: true,
            },
          ],
          suggestions: [],
          assessedAt: "2026-12-07T09:00:00.000Z",
        }
      : null,
  };
}
