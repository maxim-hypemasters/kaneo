import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { KaneoError } from "../kaneo/client";
import { createRedactor } from "../redact";
import { fakeKaneo, tempDir } from "../test-support/fixtures";
import type { TestResult } from "./parse-test-results";
import { reportTestCases } from "./report-test-cases";

const run = { id: "run-ship", attempt: 1 };
const pullRequest = {
  url: "https://github.com/acme/app/pull/12",
  branch: "bugfix/hub-7",
};
const passed = (id: string, evidence: string[] = []): TestResult => ({
  id,
  rounds: [{ status: "passed", summary: `Checked ${id}`, evidence }],
});

async function setup(failures: Record<string, Error> = {}) {
  const kaneo = fakeKaneo();
  const report = kaneo.client.testCaseReport;
  kaneo.client.testCaseReport = async (ref, testCaseId, body) => {
    const failure = failures[testCaseId];
    if (failure) {
      kaneo.calls.push(["refused", testCaseId]);
      throw failure;
    }
    return report(ref, testCaseId, body);
  };
  const logs: string[] = [];
  const deps = {
    kaneo: kaneo.client,
    redact: createRedactor(["kar_secretsecret"]),
    log: (message: string) => void logs.push(message),
  };
  return { kaneo, logs, deps, evidenceDir: await tempDir() };
}

describe("reportTestCases", () => {
  it("sends one report per test case, with its evidence and the pull request", async () => {
    const { kaneo, deps, evidenceDir } = await setup();
    await mkdir(path.join(evidenceDir, "tc1"));
    await writeFile(path.join(evidenceDir, "tc1", "round-1.log"), "ok\n");
    await reportTestCases(deps, run, {
      results: [passed("tc1", ["round-1.log"]), passed("tc2")],
      pullRequest,
      evidenceDir,
      owner: null,
      stopped: () => false,
    });
    expect(kaneo.calls).toEqual([
      [
        "testCaseReport",
        "run-ship",
        "tc1",
        {
          pullRequestUrl: pullRequest.url,
          branch: pullRequest.branch,
          rounds: [
            {
              status: "passed",
              summary: "Checked tc1",
              evidence: [
                {
                  filename: "round-1.log",
                  contentType: "text/plain",
                  data: Buffer.from("ok\n").toString("base64"),
                },
              ],
            },
          ],
        },
      ],
      [
        "testCaseReport",
        "run-ship",
        "tc2",
        {
          pullRequestUrl: pullRequest.url,
          branch: pullRequest.branch,
          rounds: [{ status: "passed", summary: "Checked tc2", evidence: [] }],
        },
      ],
    ]);
  });

  it("skips a test case HypeHub refuses and goes on", async () => {
    const { kaneo, logs, deps, evidenceDir } = await setup({
      tc1: new KaneoError(404, "AI_AGENT_TEST_CASE_NOT_FOUND"),
      tc2: new Error("socket hang up kar_secretsecret"),
    });
    await reportTestCases(deps, run, {
      results: [passed("tc1"), passed("tc2"), passed("tc3")],
      pullRequest,
      evidenceDir,
      owner: null,
      stopped: () => false,
    });
    expect(
      kaneo.calls.map(([name, ...args]) =>
        name === "refused" ? [name, ...args] : [name, args[1]],
      ),
    ).toEqual([
      ["refused", "tc1"],
      ["refused", "tc2"],
      ["testCaseReport", "tc3"],
    ]);
    expect(logs).toEqual([
      "Ship run-ship couldn't report test case tc1: HypeHub answered 404: AI_AGENT_TEST_CASE_NOT_FOUND",
      "Ship run-ship couldn't report test case tc2: socket hang up [redacted]",
    ]);
  });

  it("sends a report again without its files when it is too large to send", async () => {
    const { kaneo, deps, evidenceDir } = await setup();
    await mkdir(path.join(evidenceDir, "tc1"));
    await writeFile(path.join(evidenceDir, "tc1", "round-1.log"), "ok\n");
    const report = kaneo.client.testCaseReport;
    let refused = false;
    deps.kaneo = {
      ...kaneo.client,
      testCaseReport: async (ref, testCaseId, body) => {
        if (!refused && body.rounds[0]?.evidence.length) {
          refused = true;
          throw new KaneoError(413, "Request Entity Too Large");
        }
        return report(ref, testCaseId, body);
      },
    };
    await reportTestCases(deps, run, {
      results: [passed("tc1", ["round-1.log"])],
      pullRequest,
      evidenceDir,
      owner: null,
      stopped: () => false,
    });
    expect(kaneo.calls).toEqual([
      [
        "testCaseReport",
        "run-ship",
        "tc1",
        {
          pullRequestUrl: pullRequest.url,
          branch: pullRequest.branch,
          rounds: [
            {
              status: "passed",
              summary:
                "Checked tc1\n\nNot attached, too large to send: `round-1.log`.",
              evidence: [],
            },
          ],
        },
      ],
    ]);
  });

  it("stops once the run is no longer this runner's", async () => {
    for (const status of [401, 409]) {
      const { kaneo, deps, evidenceDir } = await setup({
        tc1: new KaneoError(status, "refused"),
      });
      await reportTestCases(deps, run, {
        results: [passed("tc1"), passed("tc2")],
        pullRequest,
        evidenceDir,
        owner: null,
        stopped: () => false,
      });
      expect(kaneo.calls).toEqual([["refused", "tc1"]]);
    }
  });

  it("sends nothing more once the run stopped", async () => {
    const { kaneo, deps, evidenceDir } = await setup();
    let stopped = false;
    const report = kaneo.client.testCaseReport;
    deps.kaneo = {
      ...kaneo.client,
      testCaseReport: async (...args) => {
        stopped = true;
        return report(...args);
      },
    };
    await reportTestCases(deps, run, {
      results: [passed("tc1"), passed("tc2")],
      pullRequest,
      evidenceDir,
      owner: null,
      stopped: () => stopped,
    });
    expect(kaneo.calls.map((call) => call[2])).toEqual(["tc1"]);
  });
});
