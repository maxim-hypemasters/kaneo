import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { taskTable } from "../../database/schema";
import { agentError } from "../agent-error";
import type { TaskChatQuery } from "./chat-request";
import type { TaskAgentChat } from "./chat-response";
import { loadPendingChatMessages } from "./load-chat-messages";
import { loadChatPage } from "./load-chat-page";
import { toChatEntry } from "./to-chat-entry";
import { toChatMessage } from "./to-chat-message";

/**
 * A page of a task's chat thread, with the messages Hermes has not read. The
 * thread stays readable after the agent is turned off for the project.
 */
export async function getTaskChat(
  taskId: string,
  query: TaskChatQuery,
): Promise<TaskAgentChat> {
  const [task] = await db
    .select({ type: taskTable.type })
    .from(taskTable)
    .where(eq(taskTable.id, taskId))
    .limit(1);
  if (!task) throw new HTTPException(404, { message: "Task not found" });
  if (task.type === "feature") throw agentError("AI_AGENT_NOT_WORK_ITEM");

  // One snapshot, so a message Hermes takes meanwhile shows either as
  // waiting or in the thread: never both, never neither.
  const { page, messages } = await db.transaction(
    async (tx) => {
      const page = await loadChatPage(tx, taskId, query);
      return { page, messages: await loadPendingChatMessages(tx, taskId) };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return {
    entries: page.rows.map(toChatEntry),
    messages: messages.map(toChatMessage),
    hasMore: page.hasMore,
    reset: page.reset,
  };
}
