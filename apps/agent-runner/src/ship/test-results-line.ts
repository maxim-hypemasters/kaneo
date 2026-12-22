import type { TestResult } from "./parse-test-results";

/**
 * One line for the pull request and the task: how the checked test cases
 * ended, in counts only. Pull requests leave Kaneo, and not every reader of
 * the task may read its test cases.
 */
export function testResultsLine(results: TestResult[]): string | null {
  const counts = { passed: 0, failed: 0, blocked: 0 };
  let fixed = 0;
  for (const { rounds } of results) {
    const last = rounds[rounds.length - 1];
    if (!last) continue;
    counts[last.status] += 1;
    if (last.status === "passed" && rounds.length > 1) fixed += 1;
  }
  const parts = [
    counts.passed
      ? `${counts.passed} passed${fixed ? ` (${fixed} after a fix)` : ""}`
      : null,
    counts.failed ? `${counts.failed} failed` : null,
    counts.blocked ? `${counts.blocked} blocked` : null,
  ].filter((part) => part !== null);
  if (!parts.length) return null;
  return `Test cases: ${parts.join(", ")}. Each one's report is on the test case in HypeHub.`;
}
