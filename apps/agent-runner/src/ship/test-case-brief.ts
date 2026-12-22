import type { RunContext } from "../kaneo/client";

export type ShipTestCases = NonNullable<RunContext["testCases"]>;

// Each check of a test case is a round, with a fix between two of them.
export const MAX_TEST_ROUNDS = 5;

const fence = (text: string) => `<<<\n${text.trim() || "(empty)"}\n>>>`;

function scopeSentence(testCases: ShipTestCases) {
  if (testCases.source === "bug")
    return "These test cases are linked to this bug. Check every one of them.";
  const milestone = testCases.milestoneTitle
    ? `the task's milestone "${testCases.milestoneTitle}"`
    : "the task's milestone";
  return `These test cases belong to ${milestone}, which holds other work too. Check only those your change affects, and leave the rest out of your results.`;
}

function caseText(item: ShipTestCases["cases"][number]) {
  return [
    `Test case ${item.id}: ${item.title}`,
    `Result before your work: ${item.status}`,
    "Preconditions:",
    fence(item.preconditions),
    "Steps:",
    fence(item.steps),
    "Expected result:",
    fence(item.expectedResult),
  ].join("\n");
}

/**
 * The Kaneo test cases a Ship checks once the work is done, and how to
 * report them: evidence goes to a directory outside the repository, and the
 * results to a block the runner takes out of the final reply.
 */
export function testCaseBrief(
  testCases: ShipTestCases,
  options: { evidenceDir: string; chromiumPath: string | null },
): string {
  const unlisted = testCases.total - testCases.cases.length;
  const browser = options.chromiumPath
    ? ` A headless Chromium is at ${options.chromiumPath}; for a screenshot of a page: "${options.chromiumPath}" --headless --no-sandbox --window-size=1280,800 --screenshot=<file> <url>.`
    : "";
  return `HypeHub test cases to check once the work is done. ${scopeSentence(testCases)}

${testCases.cases.map(caseText).join("\n\n")}${unlisted > 0 ? `\n\n(${unlisted} more test cases aren't listed.)` : ""}

How to check them:
- Follow a test case's steps for real when the app can run here: start it and use the browser, and take screenshots of what the steps check.${browser} When the app can't run here, reproduce the steps with a focused automated test, and say so.
- When a test case fails, fix the work and check it again, until it passes, for at most ${MAX_TEST_ROUNDS} rounds. Each check is one round.
- A round is "blocked" only when neither the browser nor an automated test can check it here; say why.
- Save each round's evidence in ${options.evidenceDir}/<test case id>/ as round-<n>-<what>.<ext>: screenshots as .png, .jpg or .webp, and test or command output as .txt or .log. Never put evidence in the repository.
- Keep test case text out of your pull request summary: the runner reports the results.

End your reply with the results in a block fenced as kaneo-test-results, one entry per test case you checked, with its rounds oldest first:
\`\`\`kaneo-test-results
{"test_results": [{"id": "<test case id>", "rounds": [{"status": "failed", "summary": "What you did and saw, and what you fixed", "evidence": ["round-1-vitest.log"]}, {"status": "passed", "summary": "What you did and saw", "evidence": ["round-2-page.png", "round-2-vitest.log"]}]}]}
\`\`\`
Each status is passed, failed or blocked. A summary is Markdown of at most 15 lines, and evidence lists at most 4 file names from that round.`;
}
