import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { agentRunTable } from "../../database/schema";
import { moveTaskToInProgress } from "../controllers/move-task-to-in-progress";

/**
 * Moves the task from To Do to In Progress as follow-up work is queued, like
 * Ship, and marks the run so a run that never starts moves it back. Unlike
 * Ship, a failed move keeps the run, since messages already wait for it: a
 * task someone moved or deleted meanwhile is left alone.
 */
export async function moveTaskForFollowUp(
  task: { id: string; projectId: string; status: string | null },
  userId: string,
  runId: string,
) {
  try {
    const { moved } = await moveTaskToInProgress({
      taskId: task.id,
      projectId: task.projectId,
      status: task.status,
      userId,
    });
    if (moved)
      await db
        .update(agentRunTable)
        .set({ movedTask: true })
        .where(eq(agentRunTable.id, runId));
  } catch (error) {
    if (
      error instanceof HTTPException &&
      (error.status === 404 || error.status === 409)
    )
      return;
    throw error;
  }
}
