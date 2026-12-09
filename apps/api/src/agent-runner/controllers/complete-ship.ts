import { and, eq } from "drizzle-orm";
import { type ShipResult, WORK_RUN_KINDS } from "../../agent/agent-types";
import { settleTaskChat } from "../../agent/chat/settle-task-chat";
import {
  loadEffectiveAgentSetting,
  loadGithubBinding,
} from "../../agent/controllers/load-project-agent-setting";
import { postAgentComment } from "../../agent/controllers/post-agent-comment";
import { publishAgentUpdate } from "../../agent/controllers/publish-agent-update";
import db from "../../database";
import { externalLinkTable } from "../../database/schema";
import { validationError } from "../../errors/validation-error";
import { publishEvent } from "../../events";
import { pullRequestTitle } from "../pull-request-title";
import { finishRun } from "./finish-run";
import { loadRunnerRun, type RunnerRunRef } from "./load-runner-run";

type Run = Awaited<ReturnType<typeof loadRunnerRun>>;

function resultComment(kind: string, result: ShipResult & { prUrl: string }) {
  const pullRequest = `[${pullRequestTitle(result.prUrl)}](${result.prUrl})`;
  if (kind === "start")
    return `Opened a draft ${pullRequest} from \`${result.branch}\`.`;
  return `Pushed to ${pullRequest} from \`${result.branch}\`.\n\n${result.summary}`.trim();
}

// When the project's GitHub integration watches the same repository it links
// the pull request itself, so no second link is added here.
async function linkPullRequest(run: Run, prUrl: string) {
  const [setting, github] = await Promise.all([
    loadEffectiveAgentSetting(run.projectId),
    loadGithubBinding(run.projectId),
  ]);
  if (github?.repository === setting.repository) return;
  const [existing] = await db
    .select({ id: externalLinkTable.id })
    .from(externalLinkTable)
    .where(
      and(
        eq(externalLinkTable.taskId, run.taskId),
        eq(externalLinkTable.url, prUrl),
      ),
    )
    .limit(1);
  if (existing) return;
  await db.insert(externalLinkTable).values({
    taskId: run.taskId,
    integrationId: null,
    resourceType: "url",
    externalId: prUrl,
    url: prUrl,
    title: pullRequestTitle(prUrl),
  });
  await publishEvent("task.updated", {
    taskId: run.taskId,
    projectId: run.projectId,
    userId: run.requestedByUserId ?? "",
    linksChanged: true,
  });
}

/**
 * Records the pull request a Ship pushed to or a Start opened as a draft.
 * Only a follow-up may finish without pushing, when it changed nothing; it
 * gets no link and no comment.
 */
export async function completeShip(ref: RunnerRunRef, result: ShipResult) {
  const run = await loadRunnerRun(ref, WORK_RUN_KINDS);
  const pushed = result.pushed !== false;
  if (!pushed && !run.followUp)
    throw validationError(
      [
        {
          path: ["pushed"],
          message: "Only a follow-up Ship may finish without pushing",
        },
      ],
      "json",
    );
  await db.transaction((tx) =>
    finishRun(tx, run, {
      status: "succeeded",
      result: pushed ? result : { ...result, prUrl: null },
    }),
  );
  const { prUrl } = result;
  if (pushed && prUrl !== null) {
    await linkPullRequest(run, prUrl);
    // A later Ship can push to the same pull request; keyed to the run, each
    // run's comment is kept.
    await postAgentComment({
      taskId: run.taskId,
      projectId: run.projectId,
      content: resultComment(run.kind, { ...result, prUrl }),
      externalUrl: `${prUrl}#kaneo-run-${run.id}`,
    });
  }
  await settleTaskChat(run.taskId);
  await publishAgentUpdate(run.taskId, run.projectId);
}
