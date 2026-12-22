import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loginFlag, Preferences } from "../src/preferences.mjs";

function profile(t, platform) {
  const dir = mkdtempSync(join(tmpdir(), "hypehub-startup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runtime = {
    platform,
    execPath: join(dir, "HypeHub Desktop", "HypeHub.exe"),
    argv: [],
  };
  const writes = [];
  const state = { approved: true, path: null };
  const app = {
    isPackaged: true,
    getPath: () => dir,
    getLoginItemSettings: (options) => {
      if (platform === "win32") {
        assert.deepEqual(options.args, [loginFlag]);
        return {
          openAtLogin: state.path === options.path,
          executableWillLaunchAtLogin:
            state.approved && state.path === options.path,
        };
      }
      assert.deepEqual(options, {});
      return {
        openAtLogin: !!state.path,
        wasOpenedAtLogin: state.login,
        status: !state.approved
          ? "requires-approval"
          : state.path
            ? "enabled"
            : "not-registered",
      };
    },
    setLoginItemSettings: (settings) => {
      writes.push(settings);
      state.path = settings.openAtLogin
        ? (settings.path ?? runtime.execPath)
        : null;
    },
  };
  return {
    app,
    runtime,
    writes,
    state,
    open: () => new Preferences(app, runtime),
  };
}

for (const platform of ["win32", "darwin"]) {
  test(
    platform +
      " registers once after setup and keeps both choices across launches",
    (t) => {
      const { open, writes, runtime, state } = profile(t, platform);
      const first = open();
      assert.equal(first.loginLaunch, false);
      assert.equal(first.background, true);
      assert.deepEqual(writes, []);
      first.configure();
      assert.deepEqual(writes, [
        platform === "win32"
          ? { openAtLogin: true, path: runtime.execPath, args: [loginFlag] }
          : { openAtLogin: true },
      ]);
      assert.equal(first.status().enabled, true);
      state.login = true;
      runtime.argv.push(loginFlag);
      const next = open();
      assert.equal(next.loginLaunch, true);
      next.configure();
      assert.equal(writes.length, 1);
      next.background = false;
      next.save();
      assert.equal(next.setLogin(false), true);
      const after = open();
      after.configure();
      assert.equal(after.status().enabled, false);
      assert.equal(after.background, false);
      assert.equal(writes.length, 2);
      assert.equal(after.setLogin(true), true);
      assert.equal(open().background, false);
    },
  );

  test(
    platform +
      " honors changes made in system settings and skips unbundled development runs",
    (t) => {
      const { open, writes, runtime, state, app } = profile(t, platform);
      app.isPackaged = false;
      open().configure();
      assert.equal(open().setLogin(true), false);
      assert.deepEqual(writes, []);
      app.isPackaged = true;
      open().configure();
      state.approved = false;
      assert.equal(open().status().enabled, false);
      open().configure();
      runtime.execPath += "-update";
      open().configure();
      assert.equal(writes.length, 1);
    },
  );
}

test("a Windows upgrade follows the portable app only while the old login entry is enabled", (t) => {
  const { open, writes, runtime, state } = profile(t, "win32");
  open().configure();
  runtime.execPath += "-updated";
  open().configure();
  assert.equal(state.path, runtime.execPath);
  assert.equal(writes.length, 2);
  state.path = null;
  runtime.execPath += "-again";
  open().configure();
  assert.equal(writes.length, 2);
});

test("macOS approval stays with the OS and is never silently granted again", (t) => {
  const { open, state, writes } = profile(t, "darwin");
  state.approved = false;
  open().configure();
  assert.deepEqual(writes, []);
  assert.equal(open().setLogin(true), false);
  assert.equal(open().status().enabled, false);
  open().configure();
  assert.equal(writes.length, 1);
});
