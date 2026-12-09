import { and, inArray, lt, sql } from "drizzle-orm";
import db from "../database";
import { agentChatEntryTable, agentChatMessageTable } from "../database/schema";
import { CHAT_RETENTION_MS } from "./constants";

const BATCH = 500;

// Spelled as the partial indexes' predicates, so every plan can use them.
const toolLines = sql`${agentChatEntryTable.kind} in ('tool', 'tool_failed')`;
const settledMessages = sql`${agentChatMessageTable.status} in ('delivered', 'dropped')`;

async function inBatches(prune: () => Promise<unknown[]>, deadline: number) {
  do {
    if ((await prune()).length < BATCH) return;
  } while (Date.now() < deadline);
}

function pruneToolLines(cutoff: Date) {
  const old = db
    .select({ id: agentChatEntryTable.id })
    .from(agentChatEntryTable)
    .where(and(toolLines, lt(agentChatEntryTable.createdAt, cutoff)))
    .limit(BATCH)
    .for("update", { skipLocked: true });
  return db
    .delete(agentChatEntryTable)
    .where(inArray(agentChatEntryTable.id, old))
    .returning({ id: agentChatEntryTable.id });
}

function pruneSettledMessages(cutoff: Date) {
  const old = db
    .select({ id: agentChatMessageTable.id })
    .from(agentChatMessageTable)
    .where(and(settledMessages, lt(agentChatMessageTable.createdAt, cutoff)))
    .limit(BATCH)
    .for("update", { skipLocked: true });
  return db
    .delete(agentChatMessageTable)
    .where(inArray(agentChatMessageTable.id, old))
    .returning({ id: agentChatMessageTable.id });
}

/**
 * Deletes tool lines and settled messages past retention. People's and
 * Hermes's lines stay with the task; a delivered message lives on as its
 * person line.
 */
export async function pruneAgentChat() {
  const cutoff = new Date(Date.now() - CHAT_RETENTION_MS);
  const deadline = Date.now() + 60_000;
  await inBatches(() => pruneToolLines(cutoff), deadline);
  await inBatches(() => pruneSettledMessages(cutoff), deadline);
}
