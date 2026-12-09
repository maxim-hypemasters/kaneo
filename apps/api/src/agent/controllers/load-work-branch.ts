import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import db from "../../database";
import { agentRunTable } from "../../database/schema";
import { WORK_RUN_KINDS } from "../agent-types";

/**
 * The branch the task's latest succeeded Start or Ship reported, if any. A
 * follow-up that changed nothing still names the branch it worked on.
 */
export async function loadWorkBranch(taskId: string): Promise<string | null> {
  const [row] = await db
    .select({ result: agentRunTable.result })
    .from(agentRunTable)
    .where(
      and(
        eq(agentRunTable.taskId, taskId),
        inArray(agentRunTable.kind, [...WORK_RUN_KINDS]),
        eq(agentRunTable.status, "succeeded"),
        isNotNull(agentRunTable.result),
      ),
    )
    .orderBy(desc(agentRunTable.createdAt))
    .limit(1);
  return row?.result?.branch ?? null;
}
