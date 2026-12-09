import { and, asc, desc, eq, gt, lt, lte, type SQL } from "drizzle-orm";
import { agentChatEntryTable, userTable } from "../../database/schema";
import type { DbOrTx } from "../../project-access/db-or-tx";
import { CHAT_AFTER_WINDOW, CHAT_PAGE_SIZE } from "../constants";
import type { TaskChatQuery } from "./chat-request";
import type { ChatEntryRow } from "./to-chat-entry";

export type ChatPage = {
  // Oldest first.
  rows: ChatEntryRow[];
  hasMore: boolean;
  reset: boolean;
};

const selectEntries = (executor: DbOrTx, where: SQL | undefined) =>
  executor
    .select({
      id: agentChatEntryTable.id,
      kind: agentChatEntryTable.kind,
      code: agentChatEntryTable.code,
      body: agentChatEntryTable.body,
      data: agentChatEntryTable.data,
      clientId: agentChatEntryTable.clientId,
      runId: agentChatEntryTable.runId,
      createdAt: agentChatEntryTable.createdAt,
      authorId: userTable.id,
      authorName: userTable.name,
    })
    .from(agentChatEntryTable)
    .leftJoin(userTable, eq(userTable.id, agentChatEntryTable.authorUserId))
    .where(where);

// The page that ends before `before`, or the latest page without it.
async function pageBefore(executor: DbOrTx, taskId: string, before?: number) {
  const rows = await selectEntries(
    executor,
    and(
      eq(agentChatEntryTable.taskId, taskId),
      before === undefined ? undefined : lt(agentChatEntryTable.id, before),
    ),
  )
    .orderBy(desc(agentChatEntryTable.id))
    .limit(CHAT_PAGE_SIZE + 1);
  return {
    rows: rows.slice(0, CHAT_PAGE_SIZE).reverse(),
    hasMore: rows.length > CHAT_PAGE_SIZE,
  };
}

/**
 * A page of the task's thread. `after` returns what came after that entry,
 * unless more came than one poll returns: then the latest page, marked
 * `reset`. `hasMore` says whether entries earlier than the page exist.
 */
export async function loadChatPage(
  executor: DbOrTx,
  taskId: string,
  query: TaskChatQuery,
): Promise<ChatPage> {
  const { after, before } = query;
  if (after === undefined)
    return { ...(await pageBefore(executor, taskId, before)), reset: false };

  const ofTask = eq(agentChatEntryTable.taskId, taskId);
  const rows = await selectEntries(
    executor,
    and(ofTask, gt(agentChatEntryTable.id, after)),
  )
    .orderBy(asc(agentChatEntryTable.id))
    .limit(CHAT_AFTER_WINDOW + 1);
  if (rows.length > CHAT_AFTER_WINDOW)
    return { ...(await pageBefore(executor, taskId)), reset: true };
  const earlier = await executor
    .select({ id: agentChatEntryTable.id })
    .from(agentChatEntryTable)
    .where(and(ofTask, lte(agentChatEntryTable.id, after)))
    .limit(1);
  return { rows, hasMore: earlier.length > 0, reset: false };
}
