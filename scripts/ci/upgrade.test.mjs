import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");

function runUpgrade(gh) {
  const bin = mkdtempSync(join(tmpdir(), "kaneo-upgrade-test-"));
  try {
    writeFileSync(join(bin, "gh"), `#!/bin/sh\n${gh}\n`, { mode: 0o700 });
    // Stop at the pull: the test only covers which release is chosen.
    writeFileSync(
      join(bin, "docker"),
      '#!/bin/sh\necho "docker $*"\nexit 7\n',
      {
        mode: 0o700,
      },
    );
    return spawnSync("bash", ["scripts/ci/upgrade.sh"], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        GITHUB_REPOSITORY: "Test-Owner/kaneo",
        GITHUB_REPOSITORY_OWNER: "Test-Owner",
      },
      encoding: "utf8",
    });
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

test("the upgrade test is skipped only while nothing has been released", () => {
  const result = runUpgrade(
    `printf '{"message":"Not Found"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1`,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /::notice title=Upgrade test skipped::/);
  assert.doesNotMatch(result.stdout, /docker/);
});

test("an upgrade baseline that cannot be looked up fails the check", () => {
  for (const error of ["gh: Forbidden (HTTP 403)", "error connecting"]) {
    const result = runUpgrade(`echo '${error}' >&2; exit 1`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /HTTP 403|error connecting/);
  }
});

test("the upgrade starts from this repository's own released image", () => {
  const result = runUpgrade("echo v3.0.0");
  assert.equal(result.stdout, "docker pull ghcr.io/test-owner/kaneo:3.0.0\n");
  assert.equal(result.status, 7);
});
