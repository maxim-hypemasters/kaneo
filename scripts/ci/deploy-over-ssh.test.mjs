import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const key = "-----BEGIN TEST KEY-----\nnot a real key\n-----END TEST KEY-----";

function deploy(sshStatus) {
  const dir = mkdtempSync(path.join(tmpdir(), "kaneo-ssh-test-"));
  try {
    const bin = path.join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(
      path.join(bin, "ssh"),
      `#!/bin/sh
printf '%s\\n' "$@" >"$DIR/ssh"
cp "$2" "$DIR/key"
ls -l "$2" | cut -c 1-10 >"$DIR/mode"
exit ${sshStatus}
`,
      { mode: 0o755 },
    );
    writeFileSync(
      path.join(bin, "curl"),
      `#!/bin/sh\nprintf '%s\\n' "$@" >"$DIR/curl"\n`,
      { mode: 0o755 },
    );
    const result = spawnSync(
      "bash",
      [path.join(import.meta.dirname, "deploy-over-ssh.sh"), "3.0.0"],
      {
        encoding: "utf8",
        env: {
          PATH: `${bin}:/usr/bin:/bin`,
          DIR: dir,
          DEPLOY_URL: "https://hub.example.com",
          DEPLOY_SSH_KEY: key,
          DEPLOY_KNOWN_HOSTS: "hub.example.com ssh-ed25519 test",
        },
      },
    );
    const read = (name) => {
      const file = path.join(dir, name);
      return existsSync(file) ? readFileSync(file, "utf8").trimEnd() : null;
    };
    const ssh = read("ssh").split("\n");
    return {
      ...result,
      ssh,
      curl: read("curl")?.split("\n"),
      key: read("key"),
      mode: read("mode"),
      keyStays: existsSync(ssh[1]),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a deploy only talks to the known server and checks the site afterwards", () => {
  const result = deploy(0);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.ssh.slice(-2), ["deploy@hub.example.com", "3.0.0"]);
  assert.ok(result.ssh.includes("StrictHostKeyChecking=yes"));
  assert.equal(result.curl.at(-1), "https://hub.example.com/api/health");
  assert.equal(result.key, key);
  assert.equal(result.mode, "-rw-------");
  assert.equal(result.keyStays, false);
  assert.doesNotMatch(result.stdout + result.stderr, /not a real key/);
});

test("a deploy that fails on the server fails here too", () => {
  const result = deploy(1);
  assert.equal(result.status, 1);
  assert.equal(result.curl, undefined);
  assert.equal(result.keyStays, false);
});
