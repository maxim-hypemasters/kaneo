import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import db from "../../database";
import {
  agentChatEntryTable,
  agentRunTable,
  userTable,
} from "../../database/schema";
import { buildChatSeed } from "../chat/build-chat-seed";
import type { ChatContext } from "../response";

// Enough lines to fill the seed even when they are short.
const SEED_LINES = 200;

function loadSeedEntries(taskId: string) {
  return db
    .select({
      kind: agentChatEntryTable.kind,
      body: agentChatEntryTable.body,
      data: agentChatEntryTable.data,
      author: userTable.name,
    })
    .from(agentChatEntryTable)
    .leftJoin(userTable, eq(agentChatEntryTable.authorUserId, userTable.id))
    .where(
      and(
        eq(agentChatEntryTable.taskId, taskId),
        inArray(agentChatEntryTable.kind, ["person", "hermes", "system"]),
      ),
    )
    .orderBy(desc(agentChatEntryTable.id))
    .limit(SEED_LINES);
}

// How the task's last Ship that really started ended: a follow-up continues
// its work.
async function loadPreviousShip(taskId: string) {
  const [previous] = await db
    .select({
      status: agentRunTable.status,
      errorCode: agentRunTable.errorCode,
      result: agentRunTable.result,
    })
    .from(agentRunTable)
    .where(
      and(
        eq(agentRunTable.taskId, taskId),
        eq(agentRunTable.kind, "ship"),
        isNotNull(agentRunTable.startedAt),
        isNotNull(agentRunTable.finishedAt),
        or(
          isNull(agentRunTable.errorCode),
          ne(agentRunTable.errorCode, "assessment_outdated"),
        ),
      ),
    )
    .orderBy(desc(agentRunTable.createdAt))
    .limit(1);
  if (!previous) return null;
  return {
    status: previous.status,
    errorCode: previous.errorCode,
    prUrl: previous.result?.prUrl ?? null,
    summary: previous.result?.summary ?? null,
  };
}

/** What a chat run starts from: the thread so far and, for a follow-up, the last Ship. */
export async function loadChatContext(run: {
  taskId: string;
  followUp: boolean;
  attempts: number;
}): Promise<ChatContext> {
  const [entries, previous] = await Promise.all([
    loadSeedEntries(run.taskId),
    run.followUp ? loadPreviousShip(run.taskId) : null,
  ]);
  return {
    followUp: run.followUp,
    restarted: run.attempts > 1,
    seed: buildChatSeed(entries),
    previous,
  };
}
