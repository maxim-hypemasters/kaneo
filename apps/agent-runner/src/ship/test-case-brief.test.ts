import { describe, expect, it } from "vite-plus/test";
import { type ShipTestCases, testCaseBrief } from "./test-case-brief";

const cases: ShipTestCases["cases"] = [
  {
    id: "tc1",
    title: "Sign in with email",
    preconditions: "A member account",
    steps: "1. Open /login\n2. Submit the form",
    expectedResult: "The board opens",
    status: "failed",
  },
];
const options = { evidenceDir: "/work/runs/r1-1/evidence", chromiumPath: null };

describe("testCaseBrief", () => {
  it("has every test case of a bug checked, as fenced data", () => {
    const brief = testCaseBrief(
      { source: "bug", milestoneTitle: null, total: 1, cases },
      options,
    );
    for (const part of [
      "These test cases are linked to this bug. Check every one of them.",
      "Test case tc1: Sign in with email",
      "Result before your work: failed",
      "Preconditions:\n<<<\nA member account\n>>>",
      "Steps:\n<<<\n1. Open /login\n2. Submit the form\n>>>",
      "Expected result:\n<<<\nThe board opens\n>>>",
      "for at most 5 rounds",
      "/work/runs/r1-1/evidence/<test case id>/ as round-<n>-<what>.<ext>",
      "Never put evidence in the repository.",
      "Keep test case text out of your pull request summary",
      "```kaneo-test-results\n",
    ])
      expect(brief).toContain(part);
    expect(brief).not.toContain("more test cases");
    expect(brief).not.toContain("Chromium");
  });

  it("has only the affected test cases of a milestone checked", () => {
    const brief = testCaseBrief(
      { source: "milestone", milestoneTitle: "Beta", total: 3, cases },
      options,
    );
    expect(brief).toContain(
      `These test cases belong to the task's milestone "Beta", which holds other work too. Check only those your change affects, and leave the rest out of your results.`,
    );
    expect(brief).toContain("(2 more test cases aren't listed.)");
  });

  it("names the image's Chromium for screenshots", () => {
    const brief = testCaseBrief(
      { source: "bug", milestoneTitle: null, total: 1, cases },
      { ...options, chromiumPath: "/opt/hermes/tools/chrome" },
    );
    expect(brief).toContain(
      `"/opt/hermes/tools/chrome" --headless --no-sandbox --window-size=1280,800 --screenshot=<file> <url>`,
    );
  });
});
