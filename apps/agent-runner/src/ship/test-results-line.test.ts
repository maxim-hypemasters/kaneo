import { describe, expect, it } from "vite-plus/test";
import type { TestResult, TestRoundStatus } from "./parse-test-results";
import { testResultsLine } from "./test-results-line";

const result = (id: string, ...statuses: TestRoundStatus[]): TestResult => ({
  id,
  rounds: statuses.map((status) => ({ status, summary: "", evidence: [] })),
});

describe("testResultsLine", () => {
  it("is null without results", () => {
    expect(testResultsLine([])).toBeNull();
  });

  it("counts the last round of each test case", () => {
    expect(
      testResultsLine([
        result("a", "passed"),
        result("b", "failed", "passed"),
        result("c", "passed", "failed"),
        result("d", "blocked"),
      ]),
    ).toBe(
      "Test cases: 2 passed (1 after a fix), 1 failed, 1 blocked. Each one's report is on the test case in HypeHub.",
    );
  });

  it("leaves out what didn't happen", () => {
    expect(testResultsLine([result("a", "passed")])).toBe(
      "Test cases: 1 passed. Each one's report is on the test case in HypeHub.",
    );
    expect(testResultsLine([result("a", "failed", "failed")])).toBe(
      "Test cases: 1 failed. Each one's report is on the test case in HypeHub.",
    );
  });
});
