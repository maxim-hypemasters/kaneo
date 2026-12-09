import { readFileSync } from "node:fs";
import { type GitHubAuth, loadGitHubAuth } from "./github/github-auth";
import type { HermesUser } from "./isolation/hermes-user";

export type RunnerConfig = {
  apiUrl: string;
  runnerToken: string;
  // GH_TOKEN or a GitHub App; null, and the runner only checks readiness.
  github: GitHubAuth | null;
  githubHost: string;
  // Where repositories are cloned from and pushed to: https://<githubHost>.
  gitRemoteBase: string;
  ghBin: string;
  gitAuthorName: string;
  gitAuthorEmail: string;
  hermesBin: string;
  hermesModel: string;
  hermesProvider: string;
  // The image's hermes user, from HERMES_UID. Each concurrency slot gets a
  // copy of the config whose hermesUser is that slot's own user (see
  // slotUser), which is the one Hermes runs as. Null without HERMES_UID, so
  // Hermes runs as the runner's own user and could read its tokens.
  hermesUser: HermesUser | null;
  assessToolsets: string[];
  shipToolsets: string[];
  askToolsets: string[];
  // The Chromium the image installed, named in Ship prompts for screenshots.
  chromiumPath: string | null;
  workDir: string;
  assessConcurrency: number;
  shipConcurrency: number;
  // Slots for asks, which answer people's chat messages. 0 turns chat off:
  // the runner then tells Kaneo it can't chat.
  askConcurrency: number;
  pollIntervalMs: number;
  assessTimeoutMs: number;
  shipTimeoutMs: number;
  askTimeoutMs: number;
  assessMaxTurns: number;
  shipMaxTurns: number;
  askMaxTurns: number;
  // How long a Ship that asked questions waits for a reply in the chat
  // before it ends with them; 0 ends it at once.
  shipReplyWaitMs: number;
};

type Env = Record<string, string | undefined>;

// Written by the image's build, next to the Chromium Hermes's browser uses.
const CHROMIUM_PATH_FILE = "/etc/hermes/chromium-executable-path";

function required(env: Env, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function integer(env: Env, key: string, fallback: number, min: number) {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min)
    throw new Error(`${key} must be an integer of at least ${min}`);
  return value;
}

function list(raw: string | undefined, fallback: string[]) {
  const items = (raw ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length ? items : fallback;
}

function readChromiumPath(file: string): string | null {
  try {
    return readFileSync(file, "utf8").trim() || null;
  } catch {
    return null;
  }
}

/** Kaneo serves its API under /api, whether bundled or hosted apart. */
export function normalizeApiUrl(raw: string): string {
  const base = raw.replace(/\/+$/, "");
  return base.endsWith("/api") ? base : `${base}/api`;
}

/**
 * Switching to another user takes root. The image sets HERMES_UID, so a
 * runner started there as another user refuses to start rather than run
 * Hermes where it can read the runner's tokens.
 */
function hermesUser(
  env: Env,
  currentUid: number | undefined,
): HermesUser | null {
  if (!env.HERMES_UID?.trim()) return null;
  if (currentUid !== 0)
    throw new Error(
      `HERMES_UID is set, but the runner runs as uid ${currentUid ?? "unknown"}, not root, so it can't run Hermes as another user. Start the container as root, without --user or runAsUser.`,
    );
  const uid = integer(env, "HERMES_UID", 0, 1);
  return { uid, gid: integer(env, "HERMES_GID", uid, 1) };
}

export function loadConfig(
  env: Env = process.env,
  currentUid: number | undefined = process.getuid?.(),
  chromiumPathFile = CHROMIUM_PATH_FILE,
): RunnerConfig {
  const workDir = env.WORK_DIR?.trim() || "/work";
  return {
    apiUrl: normalizeApiUrl(required(env, "KANEO_API_URL")),
    runnerToken: required(env, "KANEO_RUNNER_TOKEN"),
    github: loadGitHubAuth(env),
    githubHost: env.GITHUB_HOST?.trim() || "github.com",
    gitRemoteBase: `https://${env.GITHUB_HOST?.trim() || "github.com"}`,
    ghBin: env.GH_BIN?.trim() || "gh",
    gitAuthorName: env.GIT_AUTHOR_NAME?.trim() || "Hermes Agent",
    gitAuthorEmail:
      env.GIT_AUTHOR_EMAIL?.trim() || "hermes-agent@users.noreply.github.com",
    hermesBin: env.HERMES_BIN?.trim() || "hermes",
    hermesModel: env.HERMES_MODEL?.trim() || "anthropic/claude-sonnet-5.5",
    hermesProvider: env.HERMES_PROVIDER?.trim() || "openrouter",
    hermesUser: hermesUser(env, currentUid),
    assessToolsets: list(env.ASSESS_TOOLSETS, ["file"]),
    shipToolsets: list(env.SHIP_TOOLSETS, [
      "file",
      "terminal",
      "todo",
      "browser",
    ]),
    askToolsets: list(env.ASK_TOOLSETS, ["file"]),
    chromiumPath: readChromiumPath(chromiumPathFile),
    workDir,
    assessConcurrency: integer(env, "ASSESS_CONCURRENCY", 2, 0),
    shipConcurrency: integer(env, "SHIP_CONCURRENCY", 1, 0),
    askConcurrency: integer(env, "ASK_CONCURRENCY", 1, 0),
    pollIntervalMs: integer(env, "POLL_INTERVAL_MS", 5_000, 500),
    assessTimeoutMs: integer(env, "ASSESS_TIMEOUT_MS", 10 * 60_000, 10_000),
    shipTimeoutMs: integer(env, "SHIP_TIMEOUT_MS", 60 * 60_000, 60_000),
    askTimeoutMs: integer(env, "ASK_TIMEOUT_MS", 15 * 60_000, 60_000),
    assessMaxTurns: integer(env, "ASSESS_MAX_TURNS", 40, 1),
    shipMaxTurns: integer(env, "SHIP_MAX_TURNS", 200, 1),
    askMaxTurns: integer(env, "ASK_MAX_TURNS", 40, 1),
    shipReplyWaitMs: integer(env, "SHIP_REPLY_WAIT_MS", 10 * 60_000, 0),
  };
}
