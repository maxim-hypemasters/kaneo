import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { loadConfig, normalizeApiUrl } from "./config";

const env = { KANEO_API_URL: "http://kaneo:5173", KANEO_RUNNER_TOKEN: "kar_x" };

describe("loadConfig", () => {
  it("requires the API URL and runner token", () => {
    expect(() => loadConfig({})).toThrow("KANEO_API_URL is required");
    expect(() => loadConfig({ KANEO_API_URL: "http://x" })).toThrow(
      "KANEO_RUNNER_TOKEN is required",
    );
  });

  it("applies defaults", () => {
    expect(loadConfig(env)).toMatchObject({
      apiUrl: "http://kaneo:5173/api",
      github: null,
      assessConcurrency: 2,
      shipConcurrency: 1,
      hermesModel: "anthropic/claude-sonnet-5.5",
    });
  });

  it("applies the chat defaults", () => {
    expect(loadConfig(env)).toMatchObject({
      askConcurrency: 1,
      askTimeoutMs: 15 * 60_000,
      askMaxTurns: 40,
      askToolsets: ["file"],
      shipReplyWaitMs: 600_000,
    });
  });

  it("reads the chat settings, where 0 turns asks and the reply wait off", () => {
    expect(
      loadConfig({
        ...env,
        ASK_CONCURRENCY: "0",
        ASK_TIMEOUT_MS: "120000",
        ASK_MAX_TURNS: "12",
        ASK_TOOLSETS: "file, web",
        SHIP_REPLY_WAIT_MS: "0",
      }),
    ).toMatchObject({
      askConcurrency: 0,
      askTimeoutMs: 120_000,
      askMaxTurns: 12,
      askToolsets: ["file", "web"],
      shipReplyWaitMs: 0,
    });
  });

  it("reads the GitHub token from either variable", () => {
    expect(loadConfig({ ...env, GITHUB_TOKEN: "ghp_a" }).github).toEqual({
      kind: "token",
      token: "ghp_a",
    });
    expect(
      loadConfig({ ...env, GH_TOKEN: "ghp_b", GITHUB_TOKEN: "ghp_a" }).github,
    ).toEqual({ kind: "token", token: "ghp_b" });
  });

  it("treats empty values, as Compose passes unset ones, as defaults", () => {
    const config = loadConfig({
      ...env,
      GH_TOKEN: "",
      GITHUB_APP_ID: "",
      GITHUB_PRIVATE_KEY_BASE64: "",
      HERMES_PROVIDER: "",
      HERMES_MODEL: "",
      GITHUB_HOST: "",
      SHIP_CONCURRENCY: "",
      SHIP_TIMEOUT_MS: "",
      SHIP_TOOLSETS: "",
      GIT_AUTHOR_NAME: "",
      ASK_CONCURRENCY: "",
      ASK_TIMEOUT_MS: "",
      ASK_MAX_TURNS: "",
      ASK_TOOLSETS: "",
      SHIP_REPLY_WAIT_MS: "",
    });
    expect(config).toMatchObject({
      github: null,
      hermesProvider: "openrouter",
      hermesModel: "anthropic/claude-sonnet-5.5",
      githubHost: "github.com",
      gitRemoteBase: "https://github.com",
      shipConcurrency: 1,
      shipTimeoutMs: 60 * 60_000,
      shipToolsets: ["file", "terminal", "todo", "browser"],
      gitAuthorName: "Hermes Agent",
      askConcurrency: 1,
      askTimeoutMs: 15 * 60_000,
      askMaxTurns: 40,
      askToolsets: ["file"],
      shipReplyWaitMs: 600_000,
    });
  });

  it("reads the HERMES_UID user, which takes a root runner", () => {
    const ids = { ...env, HERMES_UID: "10000", HERMES_GID: "10001" };
    expect(loadConfig(ids, 0).hermesUser).toEqual({ uid: 10000, gid: 10001 });
    expect(loadConfig({ ...env, HERMES_UID: "10000" }, 0).hermesUser).toEqual({
      uid: 10000,
      gid: 10000,
    });
    expect(() => loadConfig(ids, 10000)).toThrow("not root");
    expect(loadConfig(env, 1000).hermesUser).toBeNull();
    expect(loadConfig(env, 0).hermesUser).toBeNull();
    expect(() => loadConfig({ ...env, HERMES_UID: "0" }, 0)).toThrow(
      "HERMES_UID",
    );
  });

  it("reads the image's Chromium path when the file is there", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "runner-config-"));
    try {
      const file = path.join(dir, "chromium-executable-path");
      await writeFile(file, "/opt/hermes/tools/chrome\n");
      expect(loadConfig(env, undefined, file).chromiumPath).toBe(
        "/opt/hermes/tools/chrome",
      );
      await writeFile(file, " \n");
      expect(loadConfig(env, undefined, file).chromiumPath).toBeNull();
      expect(
        loadConfig(env, undefined, path.join(dir, "missing")).chromiumPath,
      ).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects bad numbers", () => {
    expect(() => loadConfig({ ...env, SHIP_CONCURRENCY: "-1" })).toThrow(
      "SHIP_CONCURRENCY",
    );
    for (const [key, value] of [
      ["ASK_CONCURRENCY", "-1"],
      ["ASK_CONCURRENCY", "1.5"],
      ["ASK_TIMEOUT_MS", "59999"],
      ["ASK_MAX_TURNS", "0"],
      ["SHIP_REPLY_WAIT_MS", "-1"],
      ["SHIP_REPLY_WAIT_MS", "ten minutes"],
    ] as const)
      expect(() => loadConfig({ ...env, [key]: value })).toThrow(
        `${key} must be an integer`,
      );
  });
});

describe("normalizeApiUrl", () => {
  it("appends /api once", () => {
    expect(normalizeApiUrl("https://k.example.com/")).toBe(
      "https://k.example.com/api",
    );
    expect(normalizeApiUrl("https://k.example.com/api/")).toBe(
      "https://k.example.com/api",
    );
  });
});
