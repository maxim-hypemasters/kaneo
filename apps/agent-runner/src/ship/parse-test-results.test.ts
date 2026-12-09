import { describe, expect, it } from "vite-plus/test";
import {
  latestTestResults,
  parseTestResults,
  type TestResult,
} from "./parse-test-results";

const ids = new Set(["tc1", "tc2"]);
const block = (value: unknown) =>
  ["```kaneo-test-results", JSON.stringify(value), "```"].join("\n");
const round = (
  status: string,
  summary = "Checked",
  evidence: unknown = [],
) => ({
  status,
  summary,
  evidence,
});

describe("parseTestResults", () => {
  it("takes the results out of the reply and keeps the rest as the summary", () => {
    const text = [
      "Fixed the login form.",
      "",
      block({
        test_results: [
          {
            id: "tc1",
            rounds: [
              round("failed", "Submit did nothing; fixed the handler", [
                "round-1-vitest.log",
              ]),
              round("passed", "Signed in", ["round-2-page.png"]),
            ],
          },
        ],
      }),
    ].join("\n");
    expect(parseTestResults(text, ids)).toEqual({
      text: "Fixed the login form.",
      results: [
        {
          id: "tc1",
          rounds: [
            {
              status: "failed",
              summary: "Submit did nothing; fixed the handler",
              evidence: ["round-1-vitest.log"],
            },
            {
              status: "passed",
              summary: "Signed in",
              evidence: ["round-2-page.png"],
            },
          ],
        },
      ],
    });
  });

  it("keeps only test cases from the claim and rounds with a valid status", () => {
    const { results } = parseTestResults(
      block({
        test_results: [
          { id: "elsewhere", rounds: [round("passed")] },
          { id: "tc1", rounds: [round("skipped"), round("blocked", "No UI")] },
          { id: "tc2", rounds: [round("maybe")] },
          { id: "tc2" },
          "tc1",
        ],
      }),
      ids,
    );
    expect(results).toEqual([
      {
        id: "tc1",
        rounds: [{ status: "blocked", summary: "No UI", evidence: [] }],
      },
    ]);
  });

  it("keeps the last five rounds and cuts long summaries", () => {
    const rounds = ["failed", "failed", "failed", "failed", "failed", "passed"];
    const { results } = parseTestResults(
      block({
        test_results: [
          {
            id: "tc1",
            rounds: rounds.map((status, index) =>
              round(status, `${index}`.repeat(index === 5 ? 3000 : 1)),
            ),
          },
        ],
      }),
      ids,
    );
    const kept = results[0]?.rounds ?? [];
    expect(kept.map((item) => item.summary.slice(0, 1))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
    ]);
    expect(kept[4]?.summary).toHaveLength(2000);
  });

  it("keeps plain, distinct evidence names, at most four a round", () => {
    const { results } = parseTestResults(
      block({
        test_results: [
          {
            id: "tc1",
            rounds: [
              round("passed", "ok", [
                "../secret.txt",
                "nested/page.png",
                ".hidden",
                "a.png",
                "a.png",
                7,
                "b.png",
                "c.log",
                "d.txt",
                "e.txt",
              ]),
            ],
          },
        ],
      }),
      ids,
    );
    expect(results[0]?.rounds[0]?.evidence).toEqual([
      "a.png",
      "b.png",
      "c.log",
      "d.txt",
    ]);
  });

  it("keeps the last entry of a repeated test case", () => {
    const { results } = parseTestResults(
      [
        block({ test_results: [{ id: "tc1", rounds: [round("failed")] }] }),
        block({
          test_results: [
            { id: "tc2", rounds: [round("passed")] },
            { id: "tc1", rounds: [round("passed", "Fixed")] },
          ],
        }),
      ].join("\n\n"),
      ids,
    );
    expect(results.map((item) => [item.id, item.rounds[0]?.summary])).toEqual([
      ["tc2", "Checked"],
      ["tc1", "Fixed"],
    ]);
  });

  it("drops a broken block and leaves a needs_input block alone", () => {
    const needsInput =
      '```json\n{"needs_input": [{"text": "Which form?", "options": [], "blocking": true}]}\n```';
    const text = `Done\n\`\`\`kaneo-test-results\n{"test_results": [}\n\`\`\`\n${needsInput}`;
    expect(parseTestResults(text, ids)).toEqual({
      text: `Done\n\n${needsInput}`,
      results: [],
    });
  });

  it("drops a block the reply ends inside", () => {
    const cut = `Fixed the form.\n\n\`\`\`kaneo-test-results\n{"test_results": [{"id": "tc1", "rounds": [{"status": "passed", "summary": "Open /login and sign in`;
    expect(parseTestResults(cut, ids)).toEqual({
      text: "Fixed the form.",
      results: [],
    });
    expect(parseTestResults("Fixed it.\n```kaneo-test-results", ids).text).toBe(
      "Fixed it.",
    );
  });

  it("doesn't end the block at a fence inside a summary", () => {
    const { text, results } = parseTestResults(
      `Summary\n${block({
        test_results: [
          { id: "tc1", rounds: [round("passed", "Ran ```pnpm test```")] },
        ],
      })}`,
      ids,
    );
    expect(text).toBe("Summary");
    expect(results[0]?.rounds[0]?.summary).toBe("Ran ```pnpm test```");
  });
});

describe("latestTestResults", () => {
  const result = (id: string, summary: string): TestResult => ({
    id,
    rounds: [{ status: "passed", summary, evidence: [] }],
  });

  it("keeps the latest result of each test case across replies", () => {
    expect(
      latestTestResults([
        [result("tc1", "Failed first"), result("tc2", "Signed out")],
        [],
        [result("tc1", "Fixed")],
      ]),
    ).toEqual([result("tc2", "Signed out"), result("tc1", "Fixed")]);
  });
});
