#!/usr/bin/env node
import { execFileSync } from "node:child_process";
// Runs in semantic-release's verifyRelease step, which a dry run still executes.
import { appendFileSync } from "node:fs";

const version = process.argv[2] ?? "";
execFileSync(
  process.execPath,
  ["scripts/security/validate-release-version.mjs", version, "--new-version"],
  { stdio: "inherit" },
);
// Upstream Kaneo owns the versions below 3.0.0. semantic-release only gets there
// from upstream's v2.46.2 tag with a major bump: without the tag it starts at
// 1.0.0, and without the bump it reuses 2.47.0.
if (Number.parseInt(version, 10) < 3) {
  throw new Error(
    `HypeHub versions start at 3.0.0, but this release would be ${version}. For the first release, push upstream's v2.46.2 tag to this repository and choose the major bump.`,
  );
}
if (process.env.PLANNED_VERSION && process.env.PLANNED_VERSION !== version) {
  throw new Error(
    "Release version changed after image planning; refusing to create a mismatched release",
  );
}

console.log(`Next release version: ${version}`);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
}
