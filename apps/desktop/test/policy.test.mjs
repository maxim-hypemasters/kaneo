import assert from "node:assert/strict";
import test from "node:test";
import {
  chatEndpoint,
  identifier,
  profileKey,
  serverOrigin,
  settingsPath,
  trustedFrame,
} from "../src/policy.mjs";

const origin = "https://hub.example";

test("server addresses are HTTPS origins or local development instances", () => {
  assert.equal(serverOrigin(origin + "/"), origin);
  assert.equal(serverOrigin("http://localhost:5173"), "http://localhost:5173");
  assert.equal(serverOrigin("http://[::1]:5173"), "http://[::1]:5173");
  for (const bad of [
    "http://hub.example",
    "http://localhost.example",
    "file:///tmp",
    "javascript:alert(1)",
    origin + "/dashboard",
    origin + "?x=1",
    origin + "#id",
  ]) {
    assert.throws(() => serverOrigin(bad));
  }
  const api = "https://api.example/path/api/assistant-helper";
  assert.equal(chatEndpoint(api, origin), api);
  for (const bad of [
    api + "#secret",
    api + "?key=test",
    api + "/other",
    "http://localhost/api/assistant-helper",
  ])
    assert.throws(() => chatEndpoint(bad, origin));
  assert.throws(() => identifier("../../other"));
  assert.notEqual(profileKey(origin, "a", "bc"), profileKey(origin, "ab", "c"));
});

test("server addresses reject a username, a password, or both", () => {
  for (const [username, password] of [
    ["user", ""],
    ["", "example"],
    ["user", "example"],
  ]) {
    const url = new URL(origin);
    url.username = username;
    url.password = password;
    assert.throws(() => serverOrigin(url.href), /Unsafe URL/);
  }
});

test("only the settings page of the selected main window can connect accounts", () => {
  const frame = { url: origin + settingsPath };
  const contents = { mainFrame: frame };
  const event = { sender: contents, senderFrame: frame };
  assert.equal(trustedFrame(event, contents, origin), true);
  assert.equal(
    trustedFrame({ ...event, senderFrame: { ...frame } }, contents, origin),
    false,
  );
  assert.equal(trustedFrame(event, { ...contents }, origin), false);
  for (const url of [
    origin + ".fake" + settingsPath,
    origin + "/dashboard",
    "blob:" + origin + settingsPath,
    "file:///tmp",
  ]) {
    frame.url = url;
    assert.equal(trustedFrame(event, contents, origin), false);
  }
});
