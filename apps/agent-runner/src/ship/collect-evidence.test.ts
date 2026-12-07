import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { createRedactor } from "../redact";
import { tempDir } from "../test-support/fixtures";
import { collectEvidence } from "./collect-evidence";
import type { TestRound } from "./parse-test-results";

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("pixels"),
]);
const redact = createRedactor(["sk-or-secretsecret"]);

async function setup(files: Record<string, string | Buffer>) {
  const evidenceDir = await tempDir();
  const dir = path.join(evidenceDir, "tc1");
  await mkdir(dir);
  for (const [name, content] of Object.entries(files))
    await writeFile(path.join(dir, name), content);
  return evidenceDir;
}

const collect = (evidenceDir: string, rounds: TestRound[]) =>
  collectEvidence({
    evidenceDir,
    testCaseId: "tc1",
    owner: null,
    redact,
    rounds,
  });

const passed = (evidence: string[], summary = "Signed in"): TestRound => ({
  status: "passed",
  summary,
  evidence,
});

describe("collectEvidence", () => {
  it("sends screenshots by their bytes' type and logs as redacted text", async () => {
    const dir = await setup({
      "round-1-page.png": PNG,
      "round-1-test.log": "key sk-or-secretsecret\nok\n",
    });
    const [round] = await collect(dir, [
      passed(["round-1-page.png", "round-1-test.log"]),
    ]);
    expect(round).toEqual({
      status: "passed",
      summary: "Signed in",
      evidence: [
        {
          filename: "round-1-page.png",
          contentType: "image/png",
          data: PNG.toString("base64"),
        },
        {
          filename: "round-1-test.log",
          contentType: "text/plain",
          data: Buffer.from("key [redacted]\nok\n").toString("base64"),
        },
      ],
    });
  });

  it("names the files it leaves out in the round's summary", async () => {
    const dir = await setup({
      "fake.png": "not an image",
      "page.html": "<p>hi</p>",
      "binary.log": Buffer.from([0x61, 0x00, 0x62]),
    });
    const [round] = await collect(dir, [
      passed(["missing.png", "fake.png", "page.html", "binary.log"]),
    ]);
    expect(round?.evidence).toEqual([]);
    expect(round?.summary).toBe(
      "Signed in\n\nNot attached: `missing.png`, `fake.png`, `page.html`, `binary.log`.",
    );
  });

  it("keeps the end of a long log, from a whole line", async () => {
    const lines = Array.from({ length: 40_000 }, (_, index) => `line ${index}`);
    const dir = await setup({ "round-1.log": lines.join("\n") });
    const [round] = await collect(dir, [passed(["round-1.log"])]);
    const text = Buffer.from(
      round?.evidence[0]?.data ?? "",
      "base64",
    ).toString();
    expect(text.startsWith("[earlier output cut]\nline ")).toBe(true);
    expect(text.endsWith("line 39999")).toBe(true);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(256 * 1024 + 32);
  });

  it("sends at most eight files a report", async () => {
    const names = Array.from({ length: 10 }, (_, index) => `f${index}.txt`);
    const dir = await setup(
      Object.fromEntries(names.map((name) => [name, "ok"])),
    );
    const rounds = await collect(dir, [
      passed(names.slice(0, 4)),
      passed(names.slice(4, 8)),
      passed(names.slice(8)),
    ]);
    expect(rounds.map((round) => round.evidence.length)).toEqual([4, 4, 0]);
    expect(rounds[2]?.summary).toContain("Not attached: `f8.txt`, `f9.txt`.");
  });

  it("reads nothing through a symlinked test case directory", async () => {
    const evidenceDir = await tempDir();
    const elsewhere = await tempDir();
    await writeFile(path.join(elsewhere, "secret.txt"), "token");
    await symlink(elsewhere, path.join(evidenceDir, "tc1"));
    const [round] = await collect(evidenceDir, [passed(["secret.txt"])]);
    expect(round?.evidence).toEqual([]);
    expect(round?.summary).toContain("Not attached: `secret.txt`.");
  });
});
