import { and, count, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { agentError } from "../../agent/agent-error";
import { lockTaskChat } from "../../agent/chat/lock-task-chat";
import { publishChatUpdate } from "../../agent/chat/publish-chat-update";
import { publishAgentUpdate } from "../../agent/controllers/publish-agent-update";
import db from "../../database";
import { agentChatEntryTable, agentRunTable } from "../../database/schema";
import { capTranscript } from "../chat/cap-transcript";
import { transcriptEntryRow } from "../chat/transcript-entry-row";
import { transcriptPhase } from "../chat/transcript-phase";
import type { TranscriptEntry } from "../schema";
import { loadChatRun } from "./load-chat-run";
import type { RunnerRunRef } from "./load-runner-run";

/**
 * Records what a chat run reports in the task's thread, once per entry.
 * Under the task's chat lock, so the run's limits hold across concurrent
 * posts and its lines stay in order with the messages it takes. An attempt
 * a later claim replaced while it waited for the lock is refused, so its
 * lines never follow the restart. The phase lines also set where the run
 * stands; only that publishes agent.updated.
 */
export async function appendRunTranscript(
  ref: RunnerRunRef,
  entries: TranscriptEntry[],
): Promise<{ capped: boolean }> {
  const run = await loadChatRun(ref);
  const outcome = await db.transaction(async (tx) => {
    await lockTaskChat(tx, run.taskId);
    const [current] = await tx
      .select({ id: agentRunTable.id })
      .from(agentRunTable)
      .where(
        and(
          eq(agentRunTable.id, run.id),
          eq(agentRunTable.status, "running"),
          eq(agentRunTable.attempts, run.attempts),
        ),
      );
    if (!current) throw agentError("AI_AGENT_RUN_NOT_RUNNING");
    const ofRun = eq(agentChatEntryTable.runId, run.id);
    const [used] = await tx
      .select({
        entries: count(),
        chars:
          sql<number>`coalesce(sum(char_length(${agentChatEntryTable.body})), 0)`.mapWith(
            Number,
          ),
      })
      .from(agentChatEntryTable)
      .where(and(ofRun, isNotNull(agentChatEntryTable.seq)));
    const recorded = await tx
      .select({ seq: agentChatEntryTable.seq })
      .from(agentChatEntryTable)
      .where(
        and(
          ofRun,
          eq(agentChatEntryTable.attempt, run.attempts),
          inArray(
            agentChatEntryTable.seq,
            entries.map((entry) => entry.seq),
          ),
        ),
      );
    const { write, capped, truncate } = capTranscript({
      used: used ?? { entries: 0, chars: 0 },
      recorded: new Set(
        recorded.flatMap(({ seq }) => (seq === null ? [] : [seq])),
      ),
      entries,
    });

    const line = { taskId: run.taskId, runId: run.id, attempt: run.attempts };
    if (write.length)
      await tx
        .insert(agentChatEntryTable)
        .values(
          write.map((entry) => ({ ...line, ...transcriptEntryRow(entry) })),
        )
        .onConflictDoNothing();
    if (truncate)
      await tx.insert(agentChatEntryTable).values({
        ...line,
        kind: "system",
        code: "truncated",
        data: { code: "truncated" },
      });

    const phase = transcriptPhase(entries);
    const changed =
      phase === undefined
        ? []
        : await tx
            .update(agentRunTable)
            .set({ phase })
            .where(
              and(
                eq(agentRunTable.id, run.id),
                eq(agentRunTable.status, "running"),
                eq(agentRunTable.attempts, run.attempts),
                sql`${agentRunTable.phase} is distinct from ${phase}`,
              ),
            )
            .returning({ id: agentRunTable.id });
    return {
      capped,
      added: write.length > 0 || truncate,
      phaseChanged: changed.length > 0,
    };
  });
  if (outcome.added) await publishChatUpdate(run.taskId, run.projectId);
  if (outcome.phaseChanged) await publishAgentUpdate(run.taskId, run.projectId);
  return { capped: outcome.capped };
}
