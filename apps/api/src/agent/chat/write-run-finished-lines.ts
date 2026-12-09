import { and, asc, desc, eq, inArray, notExists, or } from "drizzle-orm";
import { agentChatEntryTable, agentRunTable } from "../../database/schema";
import type { DbOrTx } from "../../project-access/db-or-tx";
import type { ChatTransaction } from "./lock-task-chat";
import { toRunFinishedData } from "./to-run-finished-data";

/**
 * The task's chat runs that ended without their run_finished line: every
 * Ship that wrote the thread, and asks that failed. A run that was never
 * claimed by a runner with chat gets none.
 */
export async function loadUnfinishedChatRuns(executor: DbOrTx, taskId: string) {
  return executor
    .select({
      id: agentRunTable.id,
      kind: agentRunTable.kind,
      followUp: agentRunTable.followUp,
      status: agentRunTable.status,
      errorCode: agentRunTable.errorCode,
      result: agentRunTable.result,
    })
    .from(agentRunTable)
    .where(
      and(
        eq(agentRunTable.taskId, taskId),
        eq(agentRunTable.chat, true),
        inArray(agentRunTable.status, ["succeeded", "failed", "cancelled"]),
        or(
          eq(agentRunTable.kind, "ship"),
          and(
            eq(agentRunTable.kind, "ask"),
            eq(agentRunTable.status, "failed"),
          ),
        ),
        notExists(
          executor
            .select({ id: agentChatEntryTable.id })
            .from(agentChatEntryTable)
            .where(
              and(
                eq(agentChatEntryTable.runId, agentRunTable.id),
                eq(agentChatEntryTable.code, "run_finished"),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(agentRunTable.finishedAt), asc(agentRunTable.createdAt));
}

/**
 * Writes the run_finished line of each chat run of the task that ended
 * without one. Call it inside the chat lock; a line already written is
 * skipped. Returns how many were written.
 */
export async function writeRunFinishedLines(
  tx: ChatTransaction,
  taskId: string,
): Promise<number> {
  const runs = await loadUnfinishedChatRuns(tx, taskId);
  if (!runs.length) return 0;
  const lines = [];
  for (const run of runs) {
    const [needsInput] =
      run.errorCode === "needs_input"
        ? await tx
            .select({ data: agentChatEntryTable.data })
            .from(agentChatEntryTable)
            .where(
              and(
                eq(agentChatEntryTable.runId, run.id),
                eq(agentChatEntryTable.code, "needs_input"),
              ),
            )
            .orderBy(desc(agentChatEntryTable.id))
            .limit(1)
        : [];
    lines.push({
      taskId,
      runId: run.id,
      kind: "system" as const,
      code: "run_finished" as const,
      data: toRunFinishedData(run, needsInput?.data ?? null),
    });
  }
  const written = await tx
    .insert(agentChatEntryTable)
    .values(lines)
    .onConflictDoNothing()
    .returning({ id: agentChatEntryTable.id });
  return written.length;
}
