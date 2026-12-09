import { and, eq } from "drizzle-orm";
import db from "../../database";
import {
  agentChatMessageTable,
  agentRunTable,
  projectTable,
  taskTable,
} from "../../database/schema";
import { CHAT_SETTLE_SWEEP_LIMIT } from "../constants";
import { waitsForEndedRun } from "./load-settling-messages";
import { settleTaskChat } from "./settle-task-chat";

/**
 * Settles tasks of the workspace whose queued messages wait for a run that
 * already ended, a few per call, so a message is never left waiting when the
 * path that ended its run did not settle it. One task failing doesn't stop
 * the others.
 */
export async function sweepTaskChats(
  workspaceId: string,
  limit = CHAT_SETTLE_SWEEP_LIMIT,
): Promise<void> {
  const tasks = await db
    .selectDistinct({ taskId: agentChatMessageTable.taskId })
    .from(agentChatMessageTable)
    .innerJoin(taskTable, eq(taskTable.id, agentChatMessageTable.taskId))
    .innerJoin(projectTable, eq(projectTable.id, taskTable.projectId))
    .leftJoin(agentRunTable, eq(agentRunTable.id, agentChatMessageTable.runId))
    .where(and(eq(projectTable.workspaceId, workspaceId), waitsForEndedRun()))
    .limit(limit);
  for (const { taskId } of tasks) {
    try {
      await settleTaskChat(taskId);
    } catch (error) {
      console.error("Failed to settle a task's chat messages:", error);
    }
  }
}
