import { MAX_TEST_ROUNDS } from "./test-case-brief";

// The closing fence must start its own line: a summary in the JSON may hold
// ``` itself, but a JSON string never holds a raw line break.
const BLOCK =
  /^```kaneo-test-results[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*$/gm;
// The opening line of a block the text ends inside, as a turn cut off while
// writing it leaves one.
const OPEN_BLOCK = /^```kaneo-test-results[ \t]*\r?$/m;
const STATUSES = new Set(["passed", "failed", "blocked"]);
// A plain name inside the test case's evidence directory.
export const EVIDENCE_NAME = /^[\w-][\w.-]{0,99}$/;
const SUMMARY_MAX_CHARS = 2000;
const EVIDENCE_PER_ROUND = 4;

export type TestRoundStatus = "passed" | "failed" | "blocked";
export type TestRound = {
  status: TestRoundStatus;
  summary: string;
  evidence: string[];
};
export type TestResult = { id: string; rounds: TestRound[] };

function toRound(value: unknown): TestRound | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  if (typeof item.status !== "string" || !STATUSES.has(item.status))
    return null;
  const names = Array.isArray(item.evidence)
    ? item.evidence.filter(
        (name): name is string =>
          typeof name === "string" && EVIDENCE_NAME.test(name),
      )
    : [];
  return {
    status: item.status as TestRoundStatus,
    summary:
      typeof item.summary === "string"
        ? item.summary.trim().slice(0, SUMMARY_MAX_CHARS)
        : "",
    evidence: [...new Set(names)].slice(0, EVIDENCE_PER_ROUND),
  };
}

/**
 * Takes the test case results out of Hermes's final reply: only test cases
 * the claim listed, each with its last rounds, and the last entry when one is
 * repeated. The rest of the reply, without a block cut off at its end, is
 * the pull request summary.
 */
export function parseTestResults(
  text: string,
  testCaseIds: ReadonlySet<string>,
): { text: string; results: TestResult[] } {
  const results = new Map<string, TestResult>();
  const rest = text.replace(BLOCK, (_match, json: string) => {
    try {
      const parsed = JSON.parse(json) as { test_results?: unknown };
      if (!Array.isArray(parsed.test_results)) return "";
      for (const entry of parsed.test_results) {
        if (typeof entry !== "object" || entry === null) continue;
        const { id, rounds } = entry as Record<string, unknown>;
        if (typeof id !== "string" || !testCaseIds.has(id)) continue;
        if (!Array.isArray(rounds)) continue;
        const valid = rounds
          .map(toRound)
          .filter((round): round is TestRound => round !== null)
          .slice(-MAX_TEST_ROUNDS);
        if (!valid.length) continue;
        results.delete(id);
        results.set(id, { id, rounds: valid });
      }
    } catch {}
    return "";
  });
  const open = OPEN_BLOCK.exec(rest);
  return {
    text: (open ? rest.slice(0, open.index) : rest).trim(),
    results: [...results.values()],
  };
}

/** The results of several replies, oldest first: the latest per test case. */
export function latestTestResults(replies: TestResult[][]): TestResult[] {
  const latest = new Map<string, TestResult>();
  for (const result of replies.flat()) {
    latest.delete(result.id);
    latest.set(result.id, result);
  }
  return [...latest.values()];
}
