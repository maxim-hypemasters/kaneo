import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { agentChatMessageTable, agentRunTable } from "../../database/schema";
import type { DbOrTx } from "../../project-access/db-or-tx";
import type { SettlingMessage } from "./plan-message-settlement";

/**
 * A queued message waits for a run that ended or is gone. Needs agent_run
 * left-joined on the message's run.
 */
export const waitsForEndedRun = () =>
  and(
    eq(agentChatMessageTable.status, "queued"),
    or(
      isNull(agentChatMessageTable.runId),
      inArray(agentRunTable.status, ["succeeded", "failed", "cancelled"]),
    ),
  );

/** The task's queued messages whose run ended or is gone, oldest first. */
export async function loadSettlingMessages(
  executor: DbOrTx,
  taskId: string,
): Promise<Array<SettlingMessage & { authorUserId: string | null }>> {
  const rows = await executor
    .select({
      id: agentChatMessageTable.id,
      authorUserId: agentChatMessageTable.authorUserId,
      rolledOver: agentChatMessageTable.rolledOver,
      runStatus: agentRunTable.status,
      runErrorCode: agentRunTable.errorCode,
      runChat: agentRunTable.chat,
    })
    .from(agentChatMessageTable)
    .leftJoin(agentRunTable, eq(agentRunTable.id, agentChatMessageTable.runId))
    .where(and(eq(agentChatMessageTable.taskId, taskId), waitsForEndedRun()))
    .orderBy(
      asc(agentChatMessageTable.createdAt),
      asc(agentChatMessageTable.id),
    );
  return rows.map((row) => ({
    id: row.id,
    authorUserId: row.authorUserId,
    rolledOver: row.rolledOver,
    run:
      row.runStatus === null
        ? null
        : {
            status: row.runStatus,
            errorCode: row.runErrorCode,
            chat: row.runChat ?? false,
          },
  }));
}
