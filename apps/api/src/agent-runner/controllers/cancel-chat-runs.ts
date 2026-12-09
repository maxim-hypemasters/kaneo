import { and, eq, lt, or, type SQL, sql } from "drizzle-orm";
import { settleTaskChat } from "../../agent/chat/settle-task-chat";
import { loadAgentTask } from "../../agent/controllers/load-agent-task";
import { publishAgentUpdate } from "../../agent/controllers/publish-agent-update";
import { restoreTaskToTodo } from "../../agent/controllers/restore-task-to-todo";
import db from "../../database";
import { agentRunTable } from "../../database/schema";

const utcNow = sql`(now() AT TIME ZONE 'utc')`;

/**
 * Cancels the matching asks and follow-up Ships, which only a runner that
 * can chat takes: those queued, and those whose runner is gone, which no
 * other runner resumes. Called when a runner that can't chat polls, so their
 * messages don't wait for good; they are dropped as runner_cannot_chat. A
 * follow-up that never started moves its task back to To Do. Usually
 * matches nothing.
 */
export async function cancelChatRuns(scope: SQL | undefined) {
  const cancelled = await db
    .update(agentRunTable)
    .set({
      status: "cancelled",
      errorCode: "runner_cannot_chat",
      phase: null,
      leaseExpiresAt: null,
      finishedAt: utcNow,
    })
    .where(
      and(
        or(
          eq(agentRunTable.status, "queued"),
          and(
            eq(agentRunTable.status, "running"),
            lt(agentRunTable.leaseExpiresAt, utcNow),
          ),
        ),
        or(eq(agentRunTable.kind, "ask"), eq(agentRunTable.followUp, true)),
        scope,
      ),
    )
    .returning({
      taskId: agentRunTable.taskId,
      movedTask: agentRunTable.movedTask,
      startedAt: agentRunTable.startedAt,
    });
  for (const run of cancelled) {
    const loaded = await loadAgentTask(run.taskId);
    if (!loaded) continue;
    const { projectId } = loaded.task;
    if (!run.startedAt)
      await restoreTaskToTodo({
        taskId: run.taskId,
        projectId,
        movedTask: run.movedTask,
      });
    await settleTaskChat(run.taskId);
    await publishAgentUpdate(run.taskId, projectId);
  }
  return cancelled;
}
