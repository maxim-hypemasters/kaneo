import { and, asc, count, eq, type SQL } from "drizzle-orm";
import db from "../../database";
import { milestoneTable, testCaseTable } from "../../database/schema";
import { stripMentions } from "../strip-mentions";
import { testCaseTarget } from "../suggestions/missing-fields";

// The most a Ship's prompt lists; a milestone rarely has more.
export const SHIP_TEST_CASE_LIMIT = 50;
const FIELD_MAX_CHARS = 1500;

export type ShipTestCaseTask = {
  id: string;
  type: string;
  projectId: string;
  milestoneId: string | null;
};

/**
 * The test cases a Ship checks: those linked to the bug, or to the task's
 * milestone, in the task's project. Null for a task without a milestone.
 */
export function shipTestCaseFilter(task: ShipTestCaseTask): SQL | null {
  const target = testCaseTarget(task);
  if (target === "description") return null;
  return (
    and(
      eq(testCaseTable.projectId, task.projectId),
      target === "bug"
        ? eq(testCaseTable.bugId, task.id)
        : eq(testCaseTable.milestoneId, task.milestoneId ?? ""),
    ) ?? null
  );
}

// Data for the prompt: a mention keeps only its label, so nobody's id reaches
// the model.
const promptText = (text: string | null) =>
  stripMentions(text ?? "").slice(0, FIELD_MAX_CHARS);

/** The test cases a Ship checks, oldest first, or null when there are none. */
export async function loadShipTestCases(task: ShipTestCaseTask) {
  const where = shipTestCaseFilter(task);
  if (!where) return null;
  const [rows, totals, milestones] = await Promise.all([
    db
      .select({
        id: testCaseTable.id,
        title: testCaseTable.title,
        description: testCaseTable.description,
        steps: testCaseTable.steps,
        expectedResult: testCaseTable.expectedResult,
        status: testCaseTable.status,
      })
      .from(testCaseTable)
      .where(where)
      .orderBy(asc(testCaseTable.createdAt), asc(testCaseTable.id))
      .limit(SHIP_TEST_CASE_LIMIT),
    db.select({ count: count() }).from(testCaseTable).where(where),
    task.type !== "bug" && task.milestoneId
      ? db
          .select({ title: milestoneTable.title })
          .from(milestoneTable)
          .where(eq(milestoneTable.id, task.milestoneId))
          .limit(1)
      : [],
  ]);
  if (!rows.length) return null;
  return {
    source: task.type === "bug" ? ("bug" as const) : ("milestone" as const),
    milestoneTitle: milestones[0]?.title ?? null,
    total: Math.max(totals[0]?.count ?? 0, rows.length),
    cases: rows.map((row) => ({
      id: row.id,
      title: promptText(row.title),
      preconditions: promptText(row.description),
      steps: promptText(row.steps),
      expectedResult: promptText(row.expectedResult),
      status: row.status,
    })),
  };
}

export type ShipTestCases = NonNullable<
  Awaited<ReturnType<typeof loadShipTestCases>>
>;
