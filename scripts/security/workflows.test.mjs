import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "../..");
function runBlock(file, step) {
  const source = readFileSync(
    path.join(root, ".github/workflows", file),
    "utf8",
  );
  const lines = source.slice(source.indexOf(`- name: ${step}`)).split("\n");
  const start = lines.findIndex((line) => line.trim() === "run: |");
  assert.ok(start >= 0);
  const result = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !line.startsWith("          ")) break;
    result.push(line.slice(10));
  }
  return result.join("\n");
}

const mergeScript = runBlock(
  "auto-merge.yml",
  "Merge eligible npm updates after required checks pass",
);

const ghMock = `#!/bin/sh
set -eu
case "$1 $2" in
   'api --paginate')
    case "$3" in
      */events) printf '%s' "$MOCK_EVENTS" ;;
      *) printf '%s' "$MOCK_FILES" ;;
    esac ;;
  'pr checks')
    case "$*" in
      *--watch*) exit "$MOCK_WATCH_STATUS" ;;
      *) printf '%s' "$MOCK_CHECKS" ;;
    esac ;;
  'pr view') printf '{"headRefOid":"%s"}' "$MOCK_HEAD" ;;
  'pr merge') printf '%s' "$*" > "$MOCK_MERGED" ;;
  *) exit 99 ;;
esac
`;
const success = [{ name: "unit", bucket: "pass" }];
const manifest = [
  { filename: "packages/mcp/package.json", status: "modified" },
];
for (const [name, overrides, allowed] of [
  ["passing required checks permit the verified head", {}, true],
  [
    "a previously closed PR rejects even after a bot update",
    { events: [{ event: "closed" }, { event: "reopened" }] },
    false,
  ],
  ["missing required checks reject", { checks: [] }, false],
  ["failing checks reject", { checks: [{ bucket: "fail" }] }, false],
  ["pending checks reject", { checks: [{ bucket: "pending" }] }, false],
  ["skipped checks reject", { checks: [{ bucket: "skipping" }] }, false],
  ["cancelled checks reject", { checks: [{ bucket: "cancel" }] }, false],
  ["watch failure rejects", { watch: 1 }, false],
  ["updated PR head rejects", { head: "different-head" }, false],
  [
    "workflow edits reject",
    { files: [{ filename: ".github/workflows/ci.yml", status: "modified" }] },
    false,
  ],
  [
    "arbitrary source edits reject",
    { files: [{ filename: "apps/api/src/auth.ts", status: "modified" }] },
    false,
  ],
  [
    "renamed manifests reject",
    { files: [{ filename: "package.json", status: "renamed" }] },
    false,
  ],
  ["empty files reject", { files: [] }, false],
  ["malformed checks reject", { checks: null }, false],
]) {
  test(`Dependabot: ${name}`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "kaneo-merge-test-"));
    try {
      const marker = path.join(dir, "merged");
      writeFileSync(path.join(dir, "gh"), ghMock, { mode: 0o700 });
      const result = spawnSync("bash", ["-c", mergeScript], {
        env: {
          PATH: `${dir}:/usr/bin:/bin:/opt/homebrew/bin`,
          GITHUB_REPOSITORY: "test/repo",
          PR_URL: "https://example.invalid/pull/1",
          PR_NUMBER: "1",
          EXPECTED_HEAD: "reviewed-head",
          MOCK_FILES: JSON.stringify(overrides.files ?? manifest),
          MOCK_EVENTS: JSON.stringify(overrides.events ?? []),
          MOCK_CHECKS: JSON.stringify(
            "checks" in overrides ? overrides.checks : success,
          ),
          MOCK_WATCH_STATUS: String(overrides.watch ?? 0),
          MOCK_HEAD: overrides.head ?? "reviewed-head",
          MOCK_MERGED: marker,
        },
        encoding: "utf8",
      });
      if (allowed) {
        assert.equal(result.status, 0, result.stderr);
        assert.match(
          readFileSync(marker, "utf8"),
          /--match-head-commit reviewed-head/,
        );
      } else {
        assert.notEqual(result.status, 0, result.stdout);
        assert.throws(() => readFileSync(marker), { code: "ENOENT" });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const version of ["1.2.3", "0.0.1-rc.1", "2.3.4+build.1"]) {
  test(`release version accepts ${version}`, () => {
    const result = spawnSync(
      process.execPath,
      [
        "scripts/security/validate-release-version.mjs",
        version,
        "--new-version",
      ],
      { cwd: root },
    );
    assert.equal(result.status, 0, String(result.stderr));
  });
}
for (const version of [
  "",
  "1.2",
  "01.2.3",
  "1.2.3-01",
  "1.2.3\nX=bad",
  "$(touch /tmp/kaneo-injection)1.2.3",
  '1.2.3"; exit 0; #',
  "--help",
]) {
  test(`release version rejects ${JSON.stringify(version)}`, () => {
    const result = spawnSync(
      process.execPath,
      [
        "scripts/security/validate-release-version.mjs",
        version,
        "--new-version",
      ],
      { cwd: root },
    );
    assert.notEqual(result.status, 0);
  });
}
test("image and chart version must match checked-out source", () => {
  const version = JSON.parse(
    readFileSync(path.join(root, "package.json")),
  ).version;
  for (const [input, allowed] of [
    [version, true],
    ["9999.0.0", false],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["scripts/security/validate-release-version.mjs", input],
      { cwd: root },
    );
    assert.equal(result.status === 0, allowed);
  }
});

test("the check main requires waits for every other CI job", () => {
  const source = readFileSync(
    path.join(root, ".github/workflows/ci.yml"),
    "utf8",
  );
  const jobs = source
    .slice(source.indexOf("\njobs:\n"))
    .matchAll(/^ {2}([\w-]+):$/gm);
  const gate = source.slice(source.indexOf("\n  passed:\n"));
  const needs = gate
    .slice(gate.indexOf("needs:"), gate.indexOf("runs-on:"))
    .matchAll(/- ([\w-]+)/g);
  assert.deepEqual(
    [...needs].map(([, job]) => job),
    [...jobs].map(([, job]) => job).filter((job) => job !== "passed"),
  );
  // A skipped required check counts as passed, so the gate must always run.
  assert.match(gate, /if: \$\{\{ always\(\) \}\}/);

  const script = runBlock("ci.yml", "Require every job to succeed");
  for (const [results, passes] of [
    ["success success", true],
    ["success skipped", true],
    ["success failure", false],
    ["cancelled success", false],
  ]) {
    const result = spawnSync("bash", ["-c", script], {
      env: { PATH: "/usr/bin:/bin", RESULTS: results },
    });
    assert.equal(result.status === 0, passes, results);
  }
});

test("Dependabot automation excludes human reopens and ready events", () => {
  const source = readFileSync(
    path.join(root, ".github/workflows/auto-merge.yml"),
    "utf8",
  );
  assert.match(source, /types: \[opened, synchronize\]/);
  assert.match(source, /github\.event\.sender\.login == 'dependabot\[bot\]'/);
  assert.match(
    source,
    /github\.event\.pull_request\.user\.login == 'dependabot\[bot\]'/,
  );
});

test("workflows can start here and pin every action to a commit", () => {
  const workflows = path.join(root, ".github/workflows");
  for (const file of readdirSync(workflows)) {
    const source = readFileSync(path.join(workflows, file), "utf8");
    // Upstream's workflows ask for Blacksmith runners. This repository has none,
    // so such a job waits until GitHub cancels it a day later.
    assert.doesNotMatch(source, /blacksmith/i, file);
    // GitHub blocks this trigger on public repositories by default.
    assert.doesNotMatch(source, /^\s*pull_request_target:/m, file);
    for (const [, action, ref] of source.matchAll(
      /uses: ([^@\s]+)@([^\s]+)/g,
    )) {
      assert.match(ref, /^[a-f0-9]{40}$/, `${file}: ${action}`);
    }
  }
  assert.doesNotMatch(
    readFileSync(path.join(root, "zizmor.yml"), "utf8"),
    /ref-pin/,
  );
});
