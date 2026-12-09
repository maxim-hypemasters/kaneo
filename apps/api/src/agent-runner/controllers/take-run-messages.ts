import { and, eq, inArray } from "drizzle-orm";
import { agentError } from "../../agent/agent-error";
import { lockTaskChat } from "../../agent/chat/lock-task-chat";
import { publishChatUpdate } from "../../agent/chat/publish-chat-update";
import db from "../../database";
import {
  agentChatEntryTable,
  agentChatMessageTable,
  agentRunTable,
  userTable,
} from "../../database/schema";
import type { TakenMessages } from "../response";
import { loadChatRun } from "./load-chat-run";
import type { RunnerRunRef } from "./load-runner-run";

/**
 * Delivers the messages waiting for a running chat run: marks them delivered
 * and writes them into the thread, in order. Under the task's chat lock, so
 * a message is never taken and dropped at once. While the run pushes or
 * stops it takes nothing; the messages roll over to the next run.
 */
export async function takeRunMessages(
  ref: RunnerRunRef,
): Promise<TakenMessages> {
  const run = await loadChatRun(ref);
  const messages = await db.transaction(async (tx) => {
    await lockTaskChat(tx, run.taskId);
    const [current] = await tx
      .select({
        phase: agentRunTable.phase,
        cancelRequestedAt: agentRunTable.cancelRequestedAt,
      })
      .from(agentRunTable)
      .where(
        and(
          eq(agentRunTable.id, run.id),
          eq(agentRunTable.status, "running"),
          eq(agentRunTable.attempts, run.attempts),
        ),
      );
    if (!current) throw agentError("AI_AGENT_RUN_NOT_RUNNING");
    if (current.phase === "finishing" || current.cancelRequestedAt) return [];

    const taken = await tx
      .update(agentChatMessageTable)
      .set({ status: "delivered", attempt: run.attempts })
      .where(
        and(
          eq(agentChatMessageTable.runId, run.id),
          eq(agentChatMessageTable.status, "queued"),
        ),
      )
      .returning();
    if (!taken.length) return [];
    taken.sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );
    await tx.insert(agentChatEntryTable).values(
      taken.map((message) => ({
        taskId: run.taskId,
        runId: run.id,
        attempt: run.attempts,
        kind: "person" as const,
        body: message.body,
        authorUserId: message.authorUserId,
        clientId: message.clientId,
        messageId: message.id,
      })),
    );

    const authorIds = taken.flatMap((message) =>
      message.authorUserId ? [message.authorUserId] : [],
    );
    const authors = authorIds.length
      ? await tx
          .select({ id: userTable.id, name: userTable.name })
          .from(userTable)
          .where(inArray(userTable.id, authorIds))
      : [];
    const names = new Map(authors.map((author) => [author.id, author.name]));
    return taken.map((message) => ({
      id: message.id,
      author: names.get(message.authorUserId ?? "") ?? "Unknown",
      body: message.body,
    }));
  });
  if (messages.length) await publishChatUpdate(run.taskId, run.projectId);
  return { messages };
}
