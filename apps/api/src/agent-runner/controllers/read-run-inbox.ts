import { and, count, eq } from "drizzle-orm";
import db from "../../database";
import { agentChatMessageTable } from "../../database/schema";
import { loadChatRun } from "./load-chat-run";
import type { RunnerRunRef } from "./load-runner-run";

/**
 * How many messages a take would hand a running chat run, and whether to
 * stop. Messages wait for the next run while it pushes or stops, so they
 * are not counted then.
 */
export async function readRunInbox(
  ref: RunnerRunRef,
): Promise<{ queued: number; cancelRequested: boolean }> {
  const run = await loadChatRun(ref);
  const cancelRequested = run.cancelRequestedAt !== null;
  if (cancelRequested || run.phase === "finishing")
    return { queued: 0, cancelRequested };
  const [waiting] = await db
    .select({ queued: count() })
    .from(agentChatMessageTable)
    .where(
      and(
        eq(agentChatMessageTable.runId, run.id),
        eq(agentChatMessageTable.status, "queued"),
      ),
    );
  return { queued: waiting?.queued ?? 0, cancelRequested };
}
