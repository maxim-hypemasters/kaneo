import { describe, expect, it } from "vite-plus/test";
import {
  type ReportRound,
  testCaseReportMarkdown,
} from "./test-case-report-markdown";

const pullRequestUrl = "https://github.com/acme/app/pull/12";
const screenshot = {
  filename: "round-2-page.png",
  url: "https://kaneo.example.com/api/asset/a1",
  contentType: "image/png",
  size: 2048,
};
const log = {
  filename: "round-1-vitest.log",
  url: "https://kaneo.example.com/api/asset/a2",
  contentType: "text/plain",
  size: 512,
};

const report = (rounds: ReportRound[], note: "no_storage" | null = null) =>
  testCaseReportMarkdown({
    pullRequestUrl,
    branch: "bugfix/hub-7",
    rounds,
    note,
  });

describe("testCaseReportMarkdown", () => {
  it("states a single round's result and evidence without round headings", () => {
    expect(
      report([
        { status: "passed", summary: "Signed in.", files: [screenshot] },
      ]),
    ).toBe(
      [
        "**Passed**, checked against [Pull request #12](https://github.com/acme/app/pull/12) from `bugfix/hub-7`.",
        "Signed in.",
        "![round-2-page.png](https://kaneo.example.com/api/asset/a1)",
      ].join("\n\n"),
    );
  });

  it("shows every round, with logs as attachments", () => {
    expect(
      report([
        { status: "failed", summary: "Submit did nothing.", files: [log] },
        { status: "passed", summary: "Signed in.", files: [screenshot] },
      ]),
    ).toBe(
      [
        "**Passed** after 2 rounds, checked against [Pull request #12](https://github.com/acme/app/pull/12) from `bugfix/hub-7`.",
        "**Round 1: Failed**",
        "Submit did nothing.",
        '<kaneo-attachment url="https://kaneo.example.com/api/asset/a2" filename="round-1-vitest.log" mime-type="text/plain" size="512" />',
        "**Round 2: Passed**",
        "Signed in.",
        "![round-2-page.png](https://kaneo.example.com/api/asset/a1)",
      ].join("\n\n"),
    );
  });

  it("keeps no images, attachments or mentions of Hermes's own", () => {
    const markdown = report([
      {
        status: "blocked",
        summary: [
          "No browser here ![tracker](https://evil.example/pixel.png)",
          '<img src="https://evil.example/a.png">',
          '<kaneo-attachment url="https://evil.example/x.zip" filename="x.zip" />',
          'Ask <kaneo-mention id="u1" label="Ada"></kaneo-mention>',
        ].join("\n"),
        files: [],
      },
    ]);
    expect(markdown).not.toContain("evil.example");
    expect(markdown).not.toContain("kaneo-mention");
    expect(markdown).toContain("No browser here tracker");
    expect(markdown).toContain("Ask Ada");
  });

  it("says why the evidence is missing", () => {
    expect(
      report([{ status: "passed", summary: "", files: [] }], "no_storage"),
    ).toBe(
      [
        "**Passed**, checked against [Pull request #12](https://github.com/acme/app/pull/12) from `bugfix/hub-7`.",
        "_The evidence files weren't attached: this HypeHub instance has no file storage._",
      ].join("\n\n"),
    );
  });

  it("escapes file names and URLs in the markup", () => {
    const markdown = report([
      {
        status: "passed",
        summary: "",
        files: [
          { ...screenshot, filename: "a]b.png", url: "https://k/asset/(1)" },
          { ...log, filename: 'x" onclick="y.log' },
        ],
      },
    ]);
    expect(markdown).toContain("![a\\]b.png](https://k/asset/%281%29)");
    expect(markdown).toContain('filename="x&quot; onclick=&quot;y.log"');
  });
});
