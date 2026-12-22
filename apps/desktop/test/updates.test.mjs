import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { Updates } from "../src/updates.mjs";

function fixture(mac = false) {
  const client = new EventEmitter();
  const native = mac ? new EventEmitter() : undefined;
  const installs = [];
  const results = [];
  const states = [];
  client.quitAndInstall = (...args) => installs.push(args);
  client.checkForUpdates = async () => {
    client.emit("update-available");
    return { downloadPromise: Promise.resolve() };
  };
  const updates = new Updates(client, native);
  updates.on("change", () => states.push(updates.state));
  updates.on("result", (result) => results.push(result));
  return { client, native, updates, results, installs, states };
}

test("background checks start once, retry quietly, and stop at shutdown", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { updates, client, states, results } = fixture();
  let checks = 0;
  client.checkForUpdates = async () => {
    checks++;
    client.emit(checks === 1 ? "error" : "update-not-available");
    return { downloadPromise: null };
  };
  updates.start();
  updates.start();
  assert.equal(checks, 1);
  t.mock.timers.tick(6 * 60 * 60_000);
  assert.equal(checks, 2);
  assert.deepEqual(states, ["checking", "idle", "checking", "idle"]);
  assert.deepEqual(results, []);
  updates.stop();
  t.mock.timers.tick(6 * 60 * 60_000);
  assert.equal(checks, 2);
});

test("Windows downloads once and waits for quit or an explicit restart", async () => {
  const { client, updates, states, results, installs } = fixture();
  assert.equal(client.autoDownload, true);
  assert.equal(client.autoInstallOnAppQuit, true);
  assert.equal(client.allowPrerelease, false);
  assert.equal(client.allowDowngrade, false);
  assert.equal(client.disableWebInstaller, true);
  await updates.check();
  updates.restart();
  await updates.check(true);
  client.emit("update-downloaded");
  await updates.check();
  assert.deepEqual(states, ["checking", "downloading", "ready"]);
  assert.deepEqual(results, []);
  assert.deepEqual(installs, []);
  updates.restart();
  updates.restart();
  assert.deepEqual(installs, [[true, true]]);
});

test("macOS waits until Squirrel stages the update before offering a restart", async () => {
  const { client, native, updates, results, installs } = fixture(true);
  await updates.check(true);
  client.emit("update-downloaded");
  updates.restart();
  assert.equal(updates.state, "downloading");
  assert.deepEqual(installs, []);
  native.emit("update-downloaded");
  assert.deepEqual(results, ["ready"]);
  assert.equal(updates.state, "ready");
  assert.deepEqual(installs, []);
});

test("manual checks report failure once and permit retries after a failed download", async () => {
  const { updates, client, results } = fixture();
  client.checkForUpdates = async () => {
    client.emit("error", new Error("private server detail"));
    throw new Error("Check failed");
  };
  await updates.check(true);
  client.checkForUpdates = async () => {
    client.emit("update-available");
    return { downloadPromise: Promise.reject(new Error("Download failed")) };
  };
  await updates.check(true);
  client.checkForUpdates = async () => {
    client.emit("update-not-available");
    return { downloadPromise: null };
  };
  await updates.check(true);
  assert.equal(updates.state, "idle");
  assert.deepEqual(results, ["failed", "failed", "current"]);
});
