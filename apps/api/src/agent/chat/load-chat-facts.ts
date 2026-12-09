import { eq } from "drizzle-orm";
import { workspaceAgentRunnerTable } from "../../database/schema";
import type { DbOrTx } from "../../project-access/db-or-tx";
import { TRIAGE_STATUS } from "../../triage/triage-status";
import type { ChatRouteFacts } from "./compute-chat-route";
import { loadChatRuns } from "./load-chat-runs";

export type ChatTask = {
  id: string;
  workspaceId: string;
  archived: boolean;
  status: string | null;
};

/**
 * What routing the task's messages depends on: its runs and the workspace's
 * runner, read with the executor (inside the chat lock when sending or
 * settling), and the task and repository the caller already loaded.
 */
export async function loadChatFacts(
  executor: DbOrTx,
  task: ChatTask,
  repository: string | null,
): Promise<ChatRouteFacts> {
  const runs = await loadChatRuns(executor, task.id);
  const [runner] = await executor
    .select({ canChat: workspaceAgentRunnerTable.canChat })
    .from(workspaceAgentRunnerTable)
    .where(eq(workspaceAgentRunnerTable.workspaceId, task.workspaceId))
    .limit(1);
  return {
    ...runs,
    archived: task.archived,
    inTriage: task.status === TRIAGE_STATUS,
    repository,
    runner: runner ?? null,
  };
}
