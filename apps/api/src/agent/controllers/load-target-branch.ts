import { and, eq } from "drizzle-orm";
import db from "../../database";
import { releaseTable } from "../../database/schema";
import {
  isProgressTimeZone,
  progressDay,
} from "../../release/progress/progress-day";
import { frozenReleaseBranch } from "../frozen-release-branch";
import type { AgentTask } from "./load-agent-task";

/**
 * The branch a Start or Ship branches from and opens its pull request
 * against: the release branch while the task's release is frozen, otherwise
 * the project's base branch.
 */
export async function loadTargetBranch(
  task: Pick<AgentTask["task"], "projectId" | "releaseId" | "planningTimeZone">,
  baseBranch: string,
  now = new Date(),
): Promise<string> {
  if (!task.releaseId) return baseBranch;
  const [release] = await db
    .select({
      name: releaseTable.name,
      codeFreezeDate: releaseTable.codeFreezeDate,
      submissionDate: releaseTable.submissionDate,
    })
    .from(releaseTable)
    .where(
      and(
        eq(releaseTable.id, task.releaseId),
        eq(releaseTable.projectId, task.projectId),
      ),
    )
    .limit(1);
  const timeZone =
    task.planningTimeZone && isProgressTimeZone(task.planningTimeZone)
      ? task.planningTimeZone
      : "UTC";
  return (
    frozenReleaseBranch(release ?? null, progressDay(now, timeZone)) ??
    baseBranch
  );
}
