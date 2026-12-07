import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { agentError } from "../../agent/agent-error";
import { AGENT_COMMENT_SOURCE } from "../../agent/controllers/post-agent-comment";
import { shipTestCaseFilter } from "../../agent/test-cases/ship-test-cases";
import db from "../../database";
import {
  assetTable,
  taskTable,
  testCaseCommentTable,
  testCaseTable,
} from "../../database/schema";
import { lockAuthorizedProject } from "../../milestone/access-scope";
import { queueStorageCleanup } from "../../storage/cleanup-queue";
import { isStorageConfigured, putTaskAssetObject } from "../../storage/s3";
import { publishTestCaseCommentChange } from "../../test-case/comments/publish-test-case-comment-change";
import { publishTestCaseChange } from "../../test-case/publish-test-case-change";
import { retryTransaction } from "../../utils/retry-transaction";
import { evidenceMatchesType } from "../evidence-matches-type";
import { EVIDENCE_MAX_BYTES, type TestCaseReportInput } from "../schema";
import {
  type ReportNote,
  type ReportRound,
  testCaseReportMarkdown,
} from "../test-case-report-markdown";
import { loadRunnerRun, type RunnerRunRef } from "./load-runner-run";

type Evidence = {
  round: number;
  filename: string;
  contentType: string;
  bytes: Buffer;
};
type StoredEvidence = Omit<Evidence, "bytes"> & {
  size: number;
  objectKey: string;
};
type UploadScope = {
  workspaceId: string;
  projectId: string;
  testCaseId: string;
  surface: "comment";
};

function decodeEvidence(report: TestCaseReportInput): Evidence[] {
  return report.rounds.flatMap((round, index) =>
    round.evidence.map(({ filename, contentType, data }) => {
      const bytes = Buffer.from(data, "base64");
      if (
        !bytes.length ||
        bytes.length > EVIDENCE_MAX_BYTES ||
        !evidenceMatchesType(bytes, contentType)
      )
        throw new HTTPException(400, {
          message: `${filename} is not a ${contentType} file of at most 5 MiB`,
        });
      return { round: index, filename, contentType, bytes };
    }),
  );
}

// Stored before the report's transaction, which storage can't take part in.
// A report still goes up without its files when the instance has no storage
// or storing fails, with a note saying so.
async function storeEvidence(
  scope: UploadScope,
  files: Evidence[],
): Promise<{ stored: StoredEvidence[]; note: ReportNote }> {
  if (!files.length) return { stored: [], note: null };
  if (!isStorageConfigured()) return { stored: [], note: "no_storage" };
  const stored: StoredEvidence[] = [];
  try {
    for (const { bytes, ...file } of files)
      stored.push({
        ...file,
        size: bytes.length,
        objectKey: await putTaskAssetObject(
          { ...scope, filename: file.filename, contentType: file.contentType },
          bytes,
        ),
      });
    return { stored, note: null };
  } catch (error) {
    console.error("Failed to store test case report evidence:", error);
    await queueStorageCleanup(
      db,
      stored.map((file) => file.objectKey),
    );
    return { stored: [], note: "storage_failed" };
  }
}

/**
 * Posts Hermes Agent's report on a test case a Ship checked and sets the
 * test case's result to the last round's. The test case must be linked to the
 * run's bug or to its task's milestone, read fresh here, so a report can't be
 * steered at any other test case.
 */
export async function reportTestCase(
  ref: RunnerRunRef,
  testCaseId: string,
  report: TestCaseReportInput,
  apiUrl: string,
) {
  const run = await loadRunnerRun(ref, ["ship"]);
  const [task] = await db
    .select({ type: taskTable.type, milestoneId: taskTable.milestoneId })
    .from(taskTable)
    .where(eq(taskTable.id, run.taskId))
    .limit(1);
  const filter =
    task &&
    shipTestCaseFilter({
      id: run.taskId,
      type: task.type,
      projectId: run.projectId,
      milestoneId: task.milestoneId,
    });
  if (!filter) throw agentError("AI_AGENT_TEST_CASE_NOT_FOUND");
  const reportable = and(eq(testCaseTable.id, testCaseId), filter);
  const [found] = await db
    .select({ id: testCaseTable.id })
    .from(testCaseTable)
    .where(reportable)
    .limit(1);
  if (!found) throw agentError("AI_AGENT_TEST_CASE_NOT_FOUND");

  const files = decodeEvidence(report);
  const { stored, note } = await storeEvidence(
    {
      workspaceId: run.workspaceId,
      projectId: run.projectId,
      testCaseId,
      surface: "comment",
    },
    files,
  );
  const status = report.rounds[report.rounds.length - 1]?.status ?? "blocked";

  let commentId: string;
  try {
    commentId = await retryTransaction(() =>
      db.transaction(async (tx) => {
        await lockAuthorizedProject(tx, run.projectId, run.workspaceId);
        // Locked, so the test case can't be deleted or unlinked under it.
        const [testCase] = await tx
          .select({ id: testCaseTable.id })
          .from(testCaseTable)
          .where(reportable)
          .for("update");
        if (!testCase) throw agentError("AI_AGENT_TEST_CASE_NOT_FOUND");

        const assets = stored.length
          ? await tx
              .insert(assetTable)
              .values(
                stored.map((file) => ({
                  workspaceId: run.workspaceId,
                  projectId: run.projectId,
                  testCaseId,
                  objectKey: file.objectKey,
                  filename: file.filename,
                  mimeType: file.contentType,
                  size: file.size,
                  kind: file.contentType.startsWith("image/")
                    ? "image"
                    : "attachment",
                  surface: "comment",
                  createdBy: null,
                })),
              )
              .returning({
                id: assetTable.id,
                objectKey: assetTable.objectKey,
              })
          : [];
        const assetIds = new Map(
          assets.map((asset) => [asset.objectKey, asset.id]),
        );
        const rounds: ReportRound[] = report.rounds.map((round, index) => ({
          status: round.status,
          summary: round.summary,
          files: stored
            .filter((file) => file.round === index)
            .map((file) => ({
              filename: file.filename,
              contentType: file.contentType,
              size: file.size,
              // The asset route's own URL, which the comment's reference
              // check finds, so the file lives as long as the report.
              url: `${apiUrl}/asset/${assetIds.get(file.objectKey)}`,
            })),
        }));

        const [comment] = await tx
          .insert(testCaseCommentTable)
          .values({
            testCaseId,
            userId: null,
            externalSource: AGENT_COMMENT_SOURCE,
            content: testCaseReportMarkdown({
              pullRequestUrl: report.pullRequestUrl,
              branch: report.branch,
              rounds,
              note,
            }),
          })
          .returning({ id: testCaseCommentTable.id });
        if (!comment) throw new Error("Failed to save the report");
        await tx
          .update(testCaseTable)
          .set({ status })
          .where(eq(testCaseTable.id, testCaseId));
        return comment.id;
      }),
    );
  } catch (error) {
    await queueStorageCleanup(
      db,
      stored.map((file) => file.objectKey),
    );
    throw error;
  }

  const scope = {
    projectId: run.projectId,
    workspaceId: run.workspaceId,
    userId: run.requestedByUserId ?? "",
  };
  await publishTestCaseChange(scope, testCaseId);
  await publishTestCaseCommentChange(scope, testCaseId);
  return { commentId, attached: stored.length };
}
