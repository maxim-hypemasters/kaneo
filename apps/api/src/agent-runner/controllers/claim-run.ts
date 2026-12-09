import {
  and,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { AgentRunKind } from "../../agent/agent-types";
import { settleTaskChat } from "../../agent/chat/settle-task-chat";
import { sweepTaskChats } from "../../agent/chat/sweep-task-chats";
import {
  MAX_RUN_ATTEMPTS,
  RUN_LEASE_MS,
  RUNNER_SEEN_THROTTLE_MS,
} from "../../agent/constants";
import { cancelAbandonedRuns } from "../../agent/controllers/cancel-abandoned-runs";
import { loadAgentTask } from "../../agent/controllers/load-agent-task";
import { publishAgentUpdate } from "../../agent/controllers/publish-agent-update";
import db from "../../database";
import {
  agentRunTable,
  projectAgentSettingTable,
  projectTable,
  taskTable,
  workspaceAgentRunnerTable,
} from "../../database/schema";
import { buildRunContext } from "./build-run-context";
import { cancelChatRuns } from "./cancel-chat-runs";
import { failOutdatedShip } from "./fail-outdated-ship";
import { loadChatContext } from "./load-chat-context";
import { recordChatRunStart } from "./record-chat-run-start";

const utcNow = sql`(now() AT TIME ZONE 'utc')`;
const leaseEnd = sql`(now() AT TIME ZONE 'utc') + ${`${RUN_LEASE_MS} milliseconds`}::interval`;

export type RunnerReport = {
  runnerVersion?: string;
  canPush: boolean;
  canChat: boolean;
};

// A change in what the runner can do is written at once, so Start offers a
// draft pull request, and the chat its composer, as soon as the runner can.
async function markSeen(workspaceId: string, runner: RunnerReport) {
  await db
    .update(workspaceAgentRunnerTable)
    .set({
      lastSeenAt: utcNow,
      runnerVersion: runner.runnerVersion ?? null,
      canPush: runner.canPush,
      canChat: runner.canChat,
    })
    .where(
      and(
        eq(workspaceAgentRunnerTable.workspaceId, workspaceId),
        or(
          sql`${workspaceAgentRunnerTable.lastSeenAt} is null`,
          lt(
            workspaceAgentRunnerTable.lastSeenAt,
            sql`(now() AT TIME ZONE 'utc') - ${`${RUNNER_SEEN_THROTTLE_MS} milliseconds`}::interval`,
          ),
          ne(workspaceAgentRunnerTable.canPush, runner.canPush),
          ne(workspaceAgentRunnerTable.canChat, runner.canChat),
        ),
      ),
    );
}

// Runs of this workspace's tasks, whatever their project's setting.
const allWorkspaceRuns = (workspaceId: string) =>
  inArray(
    agentRunTable.taskId,
    db
      .select({ id: taskTable.id })
      .from(taskTable)
      .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
      .where(eq(projectTable.workspaceId, workspaceId)),
  );

// Runs of this workspace's tasks in projects that have the agent on.
const workspaceRuns = (workspaceId: string) =>
  inArray(
    agentRunTable.taskId,
    db
      .select({ id: taskTable.id })
      .from(taskTable)
      .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
      .innerJoin(
        projectAgentSettingTable,
        eq(projectAgentSettingTable.projectId, projectTable.id),
      )
      .where(
        and(
          eq(projectTable.workspaceId, workspaceId),
          eq(projectAgentSettingTable.enabled, true),
        ),
      ),
  );

const leaseExpired = and(
  eq(agentRunTable.status, "running"),
  lt(agentRunTable.leaseExpiresAt, utcNow),
);

/**
 * Takes the next due run for this workspace, or one whose runner stopped
 * heartbeating. SKIP LOCKED lets several runners and API replicas poll at
 * once without taking the same run.
 */
export async function claimRun(
  workspaceId: string,
  kinds: readonly AgentRunKind[],
  runner: RunnerReport,
) {
  await markSeen(workspaceId, runner);

  // A cancel asked for while no runner held the run ends it here, before it
  // could be reclaimed or failed. Projects turned off are included: turning
  // the agent off asks their running work to stop.
  await cancelAbandonedRuns(
    and(
      isNotNull(agentRunTable.cancelRequestedAt),
      allWorkspaceRuns(workspaceId),
    ),
  );

  // Runs that outlived their attempts fail instead of looping forever.
  const expired = await db
    .update(agentRunTable)
    .set({
      status: "failed",
      errorCode: "lease_expired",
      error: "The runner stopped reporting progress",
      phase: null,
      leaseExpiresAt: null,
      finishedAt: utcNow,
    })
    .where(
      and(
        leaseExpired,
        sql`${agentRunTable.attempts} >= ${MAX_RUN_ATTEMPTS}`,
        workspaceRuns(workspaceId),
      ),
    )
    .returning({ taskId: agentRunTable.taskId });
  for (const run of expired) {
    await settleTaskChat(run.taskId);
    const loaded = await loadAgentTask(run.taskId);
    if (loaded) await publishAgentUpdate(run.taskId, loaded.task.projectId);
  }
  // A runner that can't chat never takes asks or follow-ups, so they and
  // their messages would wait for good.
  if (!runner.canChat) await cancelChatRuns(allWorkspaceRuns(workspaceId));
  // Messages whose run ended on a path that did not settle them.
  await sweepTaskChats(workspaceId);

  // One assessment per task at a time, so an older one never lands last.
  const sibling = alias(agentRunTable, "sibling");
  const candidate = db
    .select({ id: agentRunTable.id })
    .from(agentRunTable)
    .where(
      and(
        inArray(agentRunTable.kind, [...kinds]),
        or(
          and(
            eq(agentRunTable.status, "queued"),
            lte(agentRunTable.notBefore, utcNow),
          ),
          // A lease can expire after the sweeps above; such a run waits for
          // the next poll rather than being resumed past a cancel or its cap.
          and(
            leaseExpired,
            isNull(agentRunTable.cancelRequestedAt),
            lt(agentRunTable.attempts, MAX_RUN_ATTEMPTS),
          ),
        ),
        workspaceRuns(workspaceId),
        // Asks and follow-ups read people's messages while they work.
        runner.canChat
          ? undefined
          : and(
              ne(agentRunTable.kind, "ask"),
              eq(agentRunTable.followUp, false),
            ),
        sql`not ${exists(
          db
            .select({ id: sibling.id })
            .from(sibling)
            .where(
              and(
                eq(sibling.taskId, agentRunTable.taskId),
                eq(sibling.kind, "assess"),
                eq(agentRunTable.kind, "assess"),
                eq(sibling.status, "running"),
                sql`${sibling.id} <> ${agentRunTable.id}`,
                sql`${sibling.leaseExpiresAt} >= ${utcNow}`,
              ),
            ),
        )}`,
      ),
    )
    .orderBy(agentRunTable.notBefore, agentRunTable.createdAt)
    .limit(1)
    .for("update", { of: agentRunTable, skipLocked: true });

  const [run] = await db
    .update(agentRunTable)
    .set({
      status: "running",
      attempts: sql`${agentRunTable.attempts} + 1`,
      leaseExpiresAt: leaseEnd,
      startedAt: sql`coalesce(${agentRunTable.startedAt}, ${utcNow})`,
      chat: runner.canChat
        ? sql`${agentRunTable.kind} in ('ask', 'ship')`
        : false,
      // A new attempt starts over.
      phase: null,
    })
    .where(inArray(agentRunTable.id, candidate))
    .returning();
  if (!run) return null;

  const context = await buildRunContext(run);
  if (!context) return null;
  // Only Ship carries out the assessed text; Start works from any version,
  // and a follow-up from what people said in the chat.
  if (
    run.kind === "ship" &&
    !run.followUp &&
    context.inputHash !== run.inputHash
  ) {
    await failOutdatedShip(run, context.projectId);
    return null;
  }
  if (run.kind === "assess" && context.inputHash !== run.inputHash) {
    // Assess what the task says now, and record that as the input.
    await db
      .update(agentRunTable)
      .set({ inputHash: context.inputHash })
      .where(eq(agentRunTable.id, run.id));
  }
  // Seeded before its own start line, which it has no use for.
  const chat = run.chat ? await loadChatContext(run) : undefined;
  if (run.chat) await recordChatRunStart(run, context.projectId);
  await publishAgentUpdate(run.taskId, context.projectId);
  return {
    run: { id: run.id, kind: run.kind, attempt: run.attempts },
    // Absent for a run without chat, so an older runner sees what it knows.
    context: chat ? { ...context.payload, chat } : context.payload,
  };
}
