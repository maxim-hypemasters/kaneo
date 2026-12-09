import { and, eq, inArray } from "drizzle-orm";
import db from "../../database";
import { agentChatMessageTable } from "../../database/schema";
import type { ChatBlocker, ChatDropReason } from "../agent-types";
import { loadAgentTask } from "../controllers/load-agent-task";
import { loadEffectiveAgentSetting } from "../controllers/load-project-agent-setting";
import { publishAgentUpdate } from "../controllers/publish-agent-update";
import { loadSettlingMessages } from "./load-settling-messages";
import { type ChatTransaction, lockTaskChat } from "./lock-task-chat";
import { moveTaskForFollowUp } from "./move-task-for-follow-up";
import {
  type MessageSettlement,
  planMessageSettlement,
} from "./plan-message-settlement";
import { publishChatUpdate } from "./publish-chat-update";
import { resolveChatRoute } from "./resolve-chat-route";
import {
  loadUnfinishedChatRuns,
  writeRunFinishedLines,
} from "./write-run-finished-lines";

const rebinds = (step: MessageSettlement) => "rebind" in step;

async function applySettlement(
  tx: ChatTransaction,
  steps: MessageSettlement[],
  runId: string | null,
) {
  const dropped = new Map<ChatDropReason, string[]>();
  const moved = new Map<boolean, string[]>();
  for (const step of steps) {
    if ("drop" in step)
      dropped.set(step.drop, [...(dropped.get(step.drop) ?? []), step.id]);
    else
      moved.set(step.rebind.rolledOver, [
        ...(moved.get(step.rebind.rolledOver) ?? []),
        step.id,
      ]);
  }
  const queued = (ids: string[]) =>
    and(
      inArray(agentChatMessageTable.id, ids),
      eq(agentChatMessageTable.status, "queued"),
    );
  for (const [dropReason, ids] of dropped)
    await tx
      .update(agentChatMessageTable)
      .set({ status: "dropped", dropReason })
      .where(queued(ids));
  if (!moved.size) return;
  if (!runId) throw new Error("Messages to move on need a run");
  for (const [rolledOver, ids] of moved)
    await tx
      .update(agentChatMessageTable)
      .set({ runId, rolledOver })
      .where(queued(ids));
}

/**
 * Settles a task's chat after a run ended or changed: writes the run_finished
 * line of each finished chat run that lacks one, rolls queued messages whose
 * run ended over to the run the route picks now (once), and drops the rest
 * with a reason. Idempotent; safe to call after any path that ends a run.
 */
export async function settleTaskChat(taskId: string): Promise<void> {
  // Most runs end with nothing to settle. Checked under the lock, so a send
  // that bound a message to the run as it ended has committed by then; a
  // later send sees the run ended and doesn't bind to it.
  const pending = await db.transaction(async (tx) => {
    await lockTaskChat(tx, taskId);
    if ((await loadSettlingMessages(tx, taskId)).length) return true;
    return (await loadUnfinishedChatRuns(tx, taskId)).length > 0;
  });
  if (!pending) return;
  const loaded = await loadAgentTask(taskId);
  if (!loaded) return;
  const { task, inputHash } = loaded;
  const setting = await loadEffectiveAgentSetting(task.projectId);

  const outcome = await db.transaction(async (tx) => {
    await lockTaskChat(tx, taskId);
    const lines = await writeRunFinishedLines(tx, taskId);
    const messages = await loadSettlingMessages(tx, taskId);
    if (!messages.length)
      return { changed: lines > 0, created: null, requester: null };
    const plan = (blockers: readonly ChatBlocker[]) =>
      planMessageSettlement({
        messages,
        agentEnabled: setting.enabled,
        blockers,
      });
    // Blockers only drop messages, so this is the first a new run would read.
    const first = plan([]).find(rebinds);
    const requester =
      messages.find((message) => message.id === first?.id)?.authorUserId ??
      null;
    const { route, run } = await resolveChatRoute(tx, {
      task,
      repository: setting.repository,
      inputHash,
      requestedByUserId: requester,
      needsRun: (candidate) => plan(candidate.blockers).some(rebinds),
    });
    const steps = plan(route.blockers);
    await applySettlement(tx, steps, run?.id ?? null);
    return {
      changed: lines > 0 || steps.length > 0,
      created: run?.created ? { kind: run.created, runId: run.id } : null,
      requester,
    };
  });

  if (!outcome.changed) return;
  await publishChatUpdate(taskId, task.projectId);
  if (!outcome.created) return;
  await publishAgentUpdate(taskId, task.projectId);
  if (outcome.created.kind === "follow_up" && outcome.requester)
    await moveTaskForFollowUp(task, outcome.requester, outcome.created.runId);
}
