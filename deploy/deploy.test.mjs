import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const gitEnv = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

// A server on 3.0.0 with a real repository, and a docker that only writes down
// what it is asked to do.
function onServer(run) {
  const dir = mkdtempSync(path.join(tmpdir(), "kaneo-deploy-test-"));
  try {
    const bin = path.join(dir, "bin");
    const origin = path.join(dir, "origin");
    const server = path.join(dir, "server");
    const calls = path.join(dir, "calls");
    mkdirSync(bin);
    writeFileSync(
      path.join(bin, "docker"),
      `#!/bin/sh
echo "$*" >>"$CALLS"
if [ -n "$FAIL" ]; then case "$*" in *"$FAIL"*) exit 1 ;; esac; fi
case "$*" in
  *pg_dump*) echo "a dump" ;;
  *pg_restore*) cat >/dev/null ;;
  *" logs "*) echo "private message of the app" ;;
esac
`,
      { mode: 0o755 },
    );
    writeFileSync(path.join(bin, "flock"), "#!/bin/sh\n", { mode: 0o755 });

    const env = { ...gitEnv, PATH: `${bin}:${process.env.PATH}` };
    const git = (cwd, ...args) =>
      execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
    mkdirSync(origin);
    git(origin, "init", "--quiet", "--initial-branch=main");
    mkdirSync(path.join(origin, "deploy"));
    for (const file of ["deploy.sh", "backup.sh"]) {
      cpSync(
        path.join(import.meta.dirname, file),
        path.join(origin, "deploy", file),
      );
    }
    writeFileSync(
      path.join(origin, ".gitignore"),
      ".env\nbackups\ndeploy.log\n",
    );
    const release = (version) => {
      writeFileSync(path.join(origin, "version"), version);
      git(origin, "add", "--all");
      git(origin, "commit", "--quiet", "--message", version);
      git(origin, "tag", `v${version}`);
      return git(origin, "rev-parse", "HEAD");
    };
    release("3.0.0");
    git(dir, "clone", "--quiet", origin, server);
    const next = release("3.1.0");
    git(origin, "switch", "--quiet", "--create", "unreviewed");
    const unreviewed = release("9.9.9");

    const envFile = path.join(server, ".env");
    writeFileSync(envFile, "KANEO_IMAGE_TAG=3.0.0\nAUTH_SECRET=a&b/c\n", {
      mode: 0o600,
    });
    run({
      git,
      origin,
      next,
      unreviewed,
      server,
      envFile,
      calls: () =>
        existsSync(calls)
          ? readFileSync(calls, "utf8").trimEnd().split("\n")
          : [],
      version: () => readFileSync(path.join(server, "version"), "utf8"),
      log: () => readFileSync(path.join(server, "deploy.log"), "utf8"),
      sh: (script, vars = {}) =>
        spawnSync("bash", ["-c", script], {
          cwd: server,
          env: { ...env, CALLS: calls, ...vars },
          encoding: "utf8",
        }),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a deploy saves the database before it starts the new version", () =>
  onServer(({ sh, calls, envFile, version, next, server }) => {
    for (const [asked, tag] of [
      ["3.1.0", "3.1.0"],
      [`main-${next}`, `main-${next}`],
    ]) {
      // The way GitHub asks for a version, through the key's fixed command.
      const result = sh("deploy/deploy.sh", { SSH_ORIGINAL_COMMAND: asked });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.equal(version(), "3.1.0");
      assert.equal(
        readFileSync(envFile, "utf8"),
        `KANEO_IMAGE_TAG=${tag}\nAUTH_SECRET=a&b/c\n`,
      );
      assert.equal(statSync(envFile).mode & 0o777, 0o600);
    }
    const steps = calls().slice(0, calls().length / 2);
    assert.deepEqual(
      steps.map(
        (call) =>
          call.match(
            /config|pull|stop kaneo|wait postgres|pg_dump|pg_restore|up .*orphans|reload|prune/,
          )?.[0],
      ),
      [
        "config",
        "pull",
        "stop kaneo",
        "wait postgres",
        "pg_dump",
        "pg_restore",
        "up --detach --wait --remove-orphans",
        "reload",
        "prune",
      ],
    );
    assert.equal(readdirSync(path.join(server, "backups")).length, 2);
  }));

test("only versions that are on main can be installed", () =>
  onServer(({ sh, calls, envFile, unreviewed, version }) => {
    for (const [asked, status] of [
      ["", 2],
      ["latest", 2],
      ["main", 2],
      ["main-1234567", 2],
      ["3.1.0; docker ps", 2],
      ["$(docker ps)", 2],
      ["3.1.0\ndocker ps", 2],
      ["--help", 2],
      ["7.7.7", 1],
      ["9.9.9", 1],
      [`main-${unreviewed}`, 1],
      [`main-${"0".repeat(40)}`, 1],
    ]) {
      const result = sh("deploy/deploy.sh", { SSH_ORIGINAL_COMMAND: asked });
      assert.equal(result.status, status, asked);
      assert.deepEqual(calls(), [], asked);
    }
    assert.match(readFileSync(envFile, "utf8"), /^KANEO_IMAGE_TAG=3\.0\.0\n/);
    assert.equal(version(), "3.0.0");
  }));

test("a release that was made again replaces the one the server knows", () =>
  onServer(({ git, origin, server, sh }) => {
    git(server, "fetch", "--quiet", "--tags");
    git(origin, "switch", "--quiet", "main");
    git(origin, "commit", "--quiet", "--allow-empty", "--message", "fix");
    git(origin, "tag", "--force", "v3.1.0");
    const result = sh("deploy/deploy.sh 3.1.0");
    assert.equal(result.status, 0, result.stdout);
    assert.equal(
      git(server, "rev-parse", "HEAD"),
      git(origin, "rev-parse", "main"),
    );
  }));

test("the old version goes on if the new one can't be downloaded or saved", () => {
  for (const FAIL of ["config", "pull", "wait postgres", "pg_dump"]) {
    onServer(({ sh, calls, envFile, version, server }) => {
      const result = sh("deploy/deploy.sh 3.1.0", { FAIL });
      assert.equal(result.status, 1, FAIL);
      assert.match(result.stdout, /3\.1\.0 was not installed/);
      assert.match(calls().at(-1), /start kaneo/);
      assert.match(readFileSync(envFile, "utf8"), /^KANEO_IMAGE_TAG=3\.0\.0\n/);
      assert.equal(version(), "3.0.0");
      if (FAIL === "pg_dump") {
        assert.deepEqual(readdirSync(path.join(server, "backups")), []);
      }
    });
  }
});

test("messages of a version that doesn't start stay on the server", () =>
  onServer(({ sh, log }) => {
    const result = sh("deploy/deploy.sh 3.1.0", { FAIL: "orphans" });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /3\.1\.0 didn't start\. See deploy\.log/);
    assert.doesNotMatch(result.stdout + result.stderr, /private message/);

    // Also after going back to the version before it.
    assert.equal(sh("deploy/deploy.sh 3.0.0").status, 0);
    assert.match(log(), /private message of the app/);
  }));

test("a deploy finishes when the connection to GitHub breaks", () =>
  onServer(({ sh, envFile, calls }) => {
    // head leaves after the first line, so everything after it has no reader.
    const result = sh("deploy/deploy.sh 3.1.0 | head -n 1");
    assert.equal(result.stdout, "Downloading 3.1.0\n");
    assert.match(readFileSync(envFile, "utf8"), /^KANEO_IMAGE_TAG=3\.1\.0\n/);
    assert.match(calls().at(-1), /prune/);
  }));

test("a backup keeps the newest 30 files", () =>
  onServer(({ sh, server }) => {
    const backups = path.join(server, "backups");
    mkdirSync(backups);
    for (let day = 10; day < 45; day++) {
      writeFileSync(path.join(backups, `202001${day}T000000Z-old.dump`), "");
    }
    const result = sh("deploy/backup.sh nightly");
    assert.equal(result.status, 0, result.stderr);
    const files = readdirSync(backups).sort();
    assert.equal(files.length, 30);
    assert.equal(files[0], "20200116T000000Z-old.dump");
    assert.match(files.at(-1), /^\d{8}T\d{6}Z-nightly\.dump$/);
    assert.equal(
      statSync(path.join(backups, files.at(-1))).mode & 0o777,
      0o600,
    );
  }));
