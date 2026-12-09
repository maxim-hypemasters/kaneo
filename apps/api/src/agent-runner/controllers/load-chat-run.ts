import { agentError } from "../../agent/agent-error";
import { CHAT_RUN_KINDS, type ChatRunKind } from "../../agent/agent-types";
import { loadRunnerRun, type RunnerRunRef } from "./load-runner-run";

/**
 * A running run claimed with chat, so it writes the thread and takes
 * people's messages. A run claimed by a runner that cannot chat is refused.
 */
export async function loadChatRun(
  ref: RunnerRunRef,
  kinds: readonly ChatRunKind[] = CHAT_RUN_KINDS,
) {
  const run = await loadRunnerRun(ref, kinds);
  if (!run.chat) throw agentError("AI_AGENT_RUN_NOT_CHAT");
  return run;
}
