import { and, desc, eq, max, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { agentChatMessageTable, userTable } from "../../database/schema";
import type { DbOrTx } from "../../project-access/db-or-tx";
import { CHAT_PAGE_SIZE } from "../constants";
import type { ChatMessageRow } from "./to-chat-message";

/** People's messages with their authors' names; add the filter. */
export function selectChatMessages(executor: DbOrTx) {
  return executor
    .select({
      id: agentChatMessageTable.id,
      body: agentChatMessageTable.body,
      status: agentChatMessageTable.status,
      dropReason: agentChatMessageTable.dropReason,
      clientId: agentChatMessageTable.clientId,
      runId: agentChatMessageTable.runId,
      createdAt: agentChatMessageTable.createdAt,
      authorId: userTable.id,
      authorName: userTable.name,
    })
    .from(agentChatMessageTable)
    .leftJoin(userTable, eq(userTable.id, agentChatMessageTable.authorUserId));
}

/**
 * The messages the thread shows besides its entries, oldest first: those
 * waiting for Hermes, and those dropped since the last one he read, except
 * any sent again.
 */
export async function loadPendingChatMessages(
  executor: DbOrTx,
  taskId: string,
): Promise<ChatMessageRow[]> {
  const other = alias(agentChatMessageTable, "other");
  const lastDelivered = executor
    .select({ at: max(other.createdAt) })
    .from(other)
    .where(and(eq(other.taskId, taskId), eq(other.status, "delivered")));
  const sentAgain = executor
    .select({ id: other.id })
    .from(other)
    .where(
      and(
        eq(other.taskId, agentChatMessageTable.taskId),
        eq(other.retryOf, agentChatMessageTable.id),
      ),
    );
  const rows = await selectChatMessages(executor)
    .where(
      and(
        eq(agentChatMessageTable.taskId, taskId),
        or(
          eq(agentChatMessageTable.status, "queued"),
          and(
            eq(agentChatMessageTable.status, "dropped"),
            sql`${agentChatMessageTable.createdAt} > coalesce((${lastDelivered}), '-infinity')`,
          ),
        ),
        notExists(sentAgain),
      ),
    )
    .orderBy(
      desc(agentChatMessageTable.createdAt),
      desc(agentChatMessageTable.id),
    )
    .limit(CHAT_PAGE_SIZE);
  return rows.reverse();
}
