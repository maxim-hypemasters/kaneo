import { eq } from "drizzle-orm";
import db from "../../database";
import {
  agentChatEntryTable,
  agentChatMessageTable,
} from "../../database/schema";
import type { TaskChatState } from "./chat-response";
import { computeChatRoute } from "./compute-chat-route";
import { loadChatRuns } from "./load-chat-runs";

/**
 * What the composer under the task's chat shows: whether a thread exists,
 * whether an ask is answering, what a message sent now would do and what
 * blocks it. The same for every viewer. Takes what the task view already
 * loaded.
 */
export async function loadTaskChatState(input: {
  taskId: string;
  archived: boolean;
  inTriage: boolean;
  repository: string | null;
  runner: { canChat: boolean } | null;
  // The branch Ship pushes to, which follow-up work continues.
  branchName: string;
}): Promise<TaskChatState> {
  const [runs, entries, messages] = await Promise.all([
    loadChatRuns(db, input.taskId),
    db
      .select({ id: agentChatEntryTable.id })
      .from(agentChatEntryTable)
      .where(eq(agentChatEntryTable.taskId, input.taskId))
      .limit(1),
    db
      .select({ id: agentChatMessageTable.id })
      .from(agentChatMessageTable)
      .where(eq(agentChatMessageTable.taskId, input.taskId))
      .limit(1),
  ]);
  const route = computeChatRoute({
    ...runs,
    archived: input.archived,
    inTriage: input.inTriage,
    repository: input.repository,
    runner: input.runner,
  });
  return {
    // A message Hermes has not read yet already starts the thread.
    hasThread: entries.length > 0 || messages.length > 0,
    answering: runs.ask?.status ?? null,
    mode: route.mode,
    blockers: route.blockers,
    branch: runs.hasShipped ? input.branchName : null,
  };
}
