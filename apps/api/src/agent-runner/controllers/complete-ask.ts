import { settleTaskChat } from "../../agent/chat/settle-task-chat";
import { publishAgentUpdate } from "../../agent/controllers/publish-agent-update";
import db from "../../database";
import { finishRun } from "./finish-run";
import { loadChatRun } from "./load-chat-run";
import type { RunnerRunRef } from "./load-runner-run";

/**
 * Ends an ask run that answered every message it took. A message that
 * arrived after its last take is settled into a new ask.
 */
export async function completeAsk(ref: RunnerRunRef): Promise<void> {
  const run = await loadChatRun(ref, ["ask"]);
  await db.transaction((tx) => finishRun(tx, run, { status: "succeeded" }));
  await settleTaskChat(run.taskId);
  await publishAgentUpdate(run.taskId, run.projectId);
}
