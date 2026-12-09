import type { TaskAgent } from "@/fetchers/agent/get-task-agent";

/** What the chat reads from the task's agent state. */
export type ChatAgent = Pick<TaskAgent, "chat" | "runner" | "assessment"> & {
  ship: Pick<TaskAgent["ship"], "activeRun">;
};

/**
 * Whether a run is writing to the thread: an ask that is queued or running,
 * or an active Ship, which includes one waiting for a reply to its
 * questions. A Ship writes to the thread only on a runner that can chat;
 * older runners keep the progress log, and Start never writes. The thread
 * opens then, and polls while it stays so.
 */
export function threadStartsOpen(
  agent: Pick<ChatAgent, "chat" | "runner" | "ship">,
): boolean {
  if (agent.chat.answering !== null) return true;
  return agent.ship.activeRun?.kind === "ship" && agent.runner.canChat;
}
