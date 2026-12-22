import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { runAsk } from "./ask/run-ask";
import type { RunnerConfig } from "./config";
import { createGitHubTokens } from "./github/github-tokens";
import { KaneoError, type TakenMessage } from "./kaneo/client";
import { createRedactor } from "./redact";
import { runShip } from "./ship/run-ship";
import { fakeHermes, turn } from "./test-support/fake-hermes";
import {
  chatClaimFor,
  claimFor,
  createRemote,
  fakeGh,
  fakeKaneo,
  type ThreadLine,
  tempDir,
  testConfig,
} from "./test-support/fixtures";

// The inbox is read every 100 ms, so messages reach Hermes within a test.
vi.mock("./chat/inbox-poller", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./chat/inbox-poller")>();
  return {
    startInboxPoller: (input: Parameters<typeof actual.startInboxPoller>[0]) =>
      actual.startInboxPoller({ pollMs: 100, gatherMs: 300, ...input }),
  };
});

const TIMEOUT = 30_000;

async function setup(
  turns: Record<number, string[]>,
  overrides: Partial<RunnerConfig> = {},
  hermesOptions: Parameters<typeof fakeHermes>[2] = {},
) {
  const root = await tempDir();
  const remote = await createRemote(root);
  const hermes = await fakeHermes(root, turns, hermesOptions);
  const config = testConfig(root, {
    hermesBin: hermes.bin,
    ghBin: await fakeGh(root),
    // A run takes messages only while it has 10 minutes, and a fifth of its
    // time, left.
    shipTimeoutMs: 60 * 60_000,
    askTimeoutMs: 60 * 60_000,
    ...overrides,
  });
  const kaneo = fakeKaneo();
  const deps = {
    config,
    kaneo: kaneo.client,
    redact: createRedactor([
      "ghp_testtokentesttokentesttoken",
      config.runnerToken,
    ]),
    github: createGitHubTokens(config.github, config.githubHost),
    shutdown: new AbortController().signal,
    log: () => {},
  };
  return { root, remote, config, kaneo, hermes, deps };
}

type Context = Awaited<ReturnType<typeof setup>>;

const called = (ctx: Context, name: string) =>
  ctx.kaneo.calls.filter(([call]) => call === name);

// Kaneo's calls in order, without the inbox polls.
const names = (ctx: Context) =>
  ctx.kaneo.calls.map(([name]) => name).filter((name) => name !== "inbox");

// The bodies of the messages each take handed out.
const takes = (ctx: Context) =>
  called(ctx, "takeMessages").map(([, , messages]) =>
    (messages as TakenMessage[]).map((message) => message.body),
  );

function describeLine(line: ThreadLine) {
  if (line.kind === "person") return `person ${line.author}: ${line.body}`;
  if (line.kind !== "system") return `${line.kind}: ${line.body}`;
  const count = "messages" in line.system ? ` ${line.system.messages}` : "";
  return `system ${line.system.code}${count}${line.body ? `: ${line.body}` : ""}`;
}

const lines = (ctx: Context) => ctx.kaneo.thread.map(describeLine);

// These lines of the thread, in this order.
const expectInOrder = (ctx: Context, expected: string[]) =>
  expect(lines(ctx).filter((line) => expected.includes(line))).toEqual(
    expected,
  );

// The whole thread reached Kaneo before the run's final call.
const expectThreadBefore = (ctx: Context, final: string) => {
  const calls = names(ctx);
  expect(calls).toContain("appendTranscript");
  expect(calls.lastIndexOf("appendTranscript")).toBeLessThan(
    calls.indexOf(final),
  );
};

const eventMessages = (ctx: Context) =>
  called(ctx, "events")
    .flatMap(([, , batch]) => batch as Array<{ message: string }>)
    .map((event) => event.message);

async function until(condition: () => boolean, what: string) {
  for (let waited = 0; !condition(); waited += 50) {
    if (waited > 10_000) throw new Error(`Never saw ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const PULL_REQUEST = "https://github.com/acme/app/pull/12";
const TEST_CASES = {
  source: "bug" as const,
  milestoneTitle: null,
  total: 1,
  cases: [
    {
      id: "tc1",
      title: "Sign in with email",
      preconditions: "",
      steps: "Open /login",
      expectedResult: "The board opens",
      status: "not_run" as const,
    },
  ],
};
const RESULTS = `\`\`\`kaneo-test-results
${JSON.stringify({
  test_results: [
    {
      id: "tc1",
      rounds: [{ status: "passed", summary: "Signed in", evidence: [] }],
    },
  ],
})}
\`\`\``;
const RUNS_TESTS = { command: "pnpm test" };
const QUESTION = `I need a decision.
\`\`\`json
{"needs_input": [{"text": "Email or username?", "options": ["Email", "Username"], "blocking": true}]}
\`\`\``;

describe("a chat Ship", () => {
  it(
    "interrupts Hermes for a message, resumes his session in the same home, then pushes",
    async () => {
      const ctx = await setup({
        1: [
          turn.say("Looking at the login form."),
          turn.interruptedIn("terminal", RUNS_TESTS),
        ],
        2: [
          turn.commit("login.txt", "Validate the email"),
          turn.answer("Validated the email as asked."),
        ],
      });
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await ctx.hermes.waiting(1);
      ctx.kaneo.send("Please validate the email too.");
      await run;

      expect(called(ctx, "fail")).toEqual([]);
      const [first, second] = await ctx.hermes.calls();
      expect(first).toMatchObject({ form: "new", session: "sess-1" });
      expect(second).toMatchObject({
        form: "full",
        session: "sess-1",
        home: first!.home,
        refused: null,
      });
      const prompt = await ctx.hermes.prompt(2);
      expect(prompt).toContain(
        "The runner interrupted you because people sent new messages.",
      );
      expect(prompt).toContain("Please validate the email too.");
      expectInOrder(ctx, [
        "hermes: Looking at the login form.",
        "tool: terminal: pnpm test",
        "system interrupted 1",
        "person Ada: Please validate the email too.",
        "hermes: Validated the email as asked.",
        "system finishing",
      ]);
      // The runner's own interrupt is no failed tool.
      expect(
        lines(ctx).filter((line) => line.startsWith("tool_failed")),
      ).toEqual([]);
      expect(called(ctx, "shipResult")).toEqual([
        [
          "shipResult",
          "run-ship",
          {
            prUrl: PULL_REQUEST,
            branch: "hub-7",
            summary: "Validated the email as asked.",
          },
        ],
      ]);
      expect(await ctx.remote.log("hub-7")).toEqual([
        "Validate the email",
        "init",
      ]);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "resumes only once the gateway it stopped is gone, though it takes 2 s to stop",
    async () => {
      const ctx = await setup(
        {
          1: [
            turn.say("Looking at the login form."),
            turn.interruptedIn("terminal", RUNS_TESTS),
          ],
          2: [
            turn.commit("login.txt", "Validate the email"),
            turn.answer("Validated the email."),
          ],
        },
        {},
        { gatewayStopSeconds: 2 },
      );
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await ctx.hermes.waiting(1);
      ctx.kaneo.send("Please validate the email too.");
      await run;

      expect(called(ctx, "fail")).toEqual([]);
      const [first, second] = await ctx.hermes.calls();
      expect(second).toMatchObject({
        form: "full",
        session: first!.session,
        home: first!.home,
        stoppingGateway: false,
      });
      expect(second!.gateway).not.toBe(first!.gateway);
      expect(called(ctx, "shipResult")).toHaveLength(1);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "reports the test results of all of Hermes's replies, and asks the last for the whole summary",
    async () => {
      const ctx = await setup({
        1: [
          turn.commit("login.txt", "Fix the login form"),
          turn.answer(`Fixed the login form; tests pass.\n\n${RESULTS}`),
        ],
        2: [turn.answer("Yes, sign-out works too.")],
      });
      // A message comes in right after the run's first take, so it waits
      // when the first turn ends.
      const take = ctx.kaneo.client.takeMessages;
      ctx.kaneo.client.takeMessages = async (run) => {
        const messages = await take(run);
        if (takes(ctx).length === 1) ctx.kaneo.send("Did you check sign-out?");
        return messages;
      };
      const claim = chatClaimFor("ship");
      claim.context.testCases = TEST_CASES;
      await runShip(ctx.deps, claim);

      expect(called(ctx, "fail")).toEqual([]);
      expect(await ctx.hermes.prompt(2)).toContain(
        "end your final reply as the steps at the start of this session say: the pull request summary of all your work on the task, not only of what the latest messages asked, then the kaneo-test-results block with your latest results for every test case you checked.",
      );
      // tc1's result came in the first reply only.
      expect(
        called(ctx, "testCaseReport").map(([, , testCaseId]) => testCaseId),
      ).toEqual(["tc1"]);
      const resultsLine =
        "Test cases: 1 passed. Each one's report is on the test case in HypeHub.";
      expect(called(ctx, "shipResult")[0]?.[2]).toMatchObject({
        summary: `Yes, sign-out works too.\n\n${resultsLine}`,
      });
      expect(
        await readFile(path.join(ctx.root, "gh-create-body.txt"), "utf8"),
      ).toContain(resultsLine);
      expect(lines(ctx).filter((line) => line.includes("Signed in"))).toEqual(
        [],
      );
    },
    TIMEOUT,
  );

  it(
    "takes the run's messages though HypeHub fails a take for a moment",
    async () => {
      const ctx = await setup({
        1: [
          turn.commit("login.txt", "Validate the email"),
          turn.answer("Validated the email."),
        ],
      });
      ctx.kaneo.send("Please validate the email.");
      const take = ctx.kaneo.client.takeMessages;
      let failures = 1;
      ctx.kaneo.client.takeMessages = async (run) => {
        if (failures-- > 0) throw new KaneoError(503, "Service unavailable");
        return take(run);
      };
      await runShip(ctx.deps, chatClaimFor("ship"));

      expect(called(ctx, "fail")).toEqual([]);
      expect(await ctx.hermes.prompt(1)).toContain(
        "Please validate the email.",
      );
      expect(called(ctx, "shipResult")).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "delivers messages sent in quick succession with one resume",
    async () => {
      const ctx = await setup({
        1: [turn.interruptedIn("terminal", RUNS_TESTS)],
        2: [
          turn.commit("login.txt", "Fix the label and placeholder"),
          turn.answer("Fixed both."),
        ],
      });
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await ctx.hermes.waiting(1);
      ctx.kaneo.send("Fix the label.");
      await new Promise((resolve) => setTimeout(resolve, 100));
      ctx.kaneo.send("And the placeholder.", "Mo");
      await run;

      expect(await ctx.hermes.calls()).toHaveLength(2);
      expect(takes(ctx)).toEqual([
        [],
        ["Fix the label.", "And the placeholder."],
      ]);
      expect(lines(ctx)).toContain("system interrupted 2");
      const prompt = await ctx.hermes.prompt(2);
      expect(prompt).toContain("2 messages from the people you work for");
      expect(prompt).toContain("And the placeholder.");
      expect(called(ctx, "shipResult")).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "leaves a message sent while it finishes for the next run",
    async () => {
      const ctx = await setup({
        1: [
          turn.commit("login.txt", "Fix the login form"),
          turn.answer("Fixed the login form."),
        ],
      });
      ctx.kaneo.onEntry((entry) => {
        if (entry.kind === "system" && entry.system.code === "finishing")
          ctx.kaneo.send("Also fix the footer.");
      });
      await runShip(ctx.deps, chatClaimFor("ship"));

      expect(called(ctx, "shipResult")).toHaveLength(1);
      expect(takes(ctx)).toEqual([[]]);
      expect(ctx.kaneo.queued()).toBe(1);
      expect(await ctx.hermes.calls()).toHaveLength(1);
      // Nothing read the inbox once the run was finishing.
      const finishing = ctx.kaneo.calls.findIndex(
        ([name, , entries]) =>
          name === "appendTranscript" &&
          (entries as ThreadLine[]).some(
            (entry) =>
              entry.kind === "system" && entry.system.code === "finishing",
          ),
      );
      expect(finishing).toBeGreaterThan(-1);
      expect(
        ctx.kaneo.calls
          .slice(finishing)
          .filter(([name]) => name === "inbox" || name === "takeMessages"),
      ).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "resumes Hermes with the reply to his questions, his work as he left it",
    async () => {
      const ctx = await setup(
        {
          1: [`echo draft > "$dir/login.txt"`, turn.answer(QUESTION)],
          2: [
            `cp "$dir/login.txt" "$root/seen-login.txt"`,
            turn.commit("login.txt", "Sign in with email"),
            turn.answer("Done: people sign in with their email."),
          ],
        },
        { shipReplyWaitMs: 60_000 },
      );
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await until(
        () => lines(ctx).includes("system waiting_reply"),
        "the wait for a reply",
      );
      ctx.kaneo.send("Email.");
      await run;

      expect(called(ctx, "fail")).toEqual([]);
      const [first, second] = await ctx.hermes.calls();
      // The same session, home and gateway: nothing ended while he waited.
      expect(second).toMatchObject({
        form: "full",
        session: first!.session,
        home: first!.home,
        gateway: first!.gateway,
      });
      expect(
        await readFile(path.join(ctx.root, "seen-login.txt"), "utf8"),
      ).toBe("draft\n");
      expect(await ctx.hermes.prompt(2)).toContain(
        "People replied to the questions you asked.",
      );
      expectInOrder(ctx, [
        "hermes: I need a decision.",
        "system needs_input",
        "system waiting_reply",
        "person Ada: Email.",
        "system resumed",
        "hermes: Done: people sign in with their email.",
        "system finishing",
      ]);
      expect(called(ctx, "shipResult")).toHaveLength(1);
      expect(await ctx.remote.log("hub-7")).toEqual([
        "Sign in with email",
        "init",
      ]);
    },
    TIMEOUT,
  );

  it(
    "fails with Hermes's questions when no reply comes in time",
    async () => {
      const ctx = await setup(
        { 1: [turn.answer(QUESTION)] },
        { shipReplyWaitMs: 300 },
      );
      await runShip(ctx.deps, chatClaimFor("ship"));

      expect(called(ctx, "fail")).toEqual([
        [
          "fail",
          "run-ship",
          {
            code: "needs_input",
            message: "I need a decision.",
            questions: [
              {
                text: "Email or username?",
                options: ["Email", "Username"],
                blocking: true,
              },
            ],
          },
        ],
      ]);
      expectInOrder(ctx, ["system needs_input", "system waiting_reply"]);
      expectThreadBefore(ctx, "fail");
      expect(await ctx.hermes.calls()).toHaveLength(1);
      expect(called(ctx, "shipResult")).toEqual([]);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "reports a cancel that came just before the reply was taken",
    async () => {
      const ctx = await setup(
        { 1: [turn.answer(QUESTION)] },
        { shipReplyWaitMs: 60_000 },
      );
      const take = ctx.kaneo.client.takeMessages;
      ctx.kaneo.client.takeMessages = async (run) => {
        if (takes(ctx).length === 1) ctx.kaneo.cancel();
        return take(run);
      };
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await until(
        () => lines(ctx).includes("system waiting_reply"),
        "the wait for a reply",
      );
      ctx.kaneo.send("Email.");
      await run;

      expect(called(ctx, "fail")).toEqual([
        [
          "fail",
          "run-ship",
          { code: "cancelled", message: "Cancelled from HypeHub" },
        ],
      ]);
      expect(await ctx.hermes.calls()).toHaveLength(1);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "reports a follow-up that changed nothing without pushing",
    async () => {
      const ctx = await setup({
        1: [turn.answer("Yes: an empty email shows an error.")],
      });
      await ctx.remote.pushBranch("hub-7", "Fix the login form");
      ctx.kaneo.send("Does an empty email show an error?");
      await runShip(
        ctx.deps,
        chatClaimFor("ship", {
          followUp: true,
          seed: [{ role: "hermes", author: null, text: "Fixed the form." }],
          previous: {
            status: "succeeded",
            errorCode: null,
            prUrl: PULL_REQUEST,
            summary: "Fixed the login form.",
          },
        }),
      );

      expect(called(ctx, "fail")).toEqual([]);
      expect(called(ctx, "shipResult")).toEqual([
        [
          "shipResult",
          "run-ship",
          {
            pushed: false,
            branch: "hub-7",
            summary: "Yes: an empty email shows an error.",
          },
        ],
      ]);
      const prompt = await ctx.hermes.prompt(1);
      expect(prompt).toContain("This is follow-up work");
      expect(prompt).toContain(
        `It succeeded, with pull request ${PULL_REQUEST}.`,
      );
      expect(prompt).toContain("Does an empty email show an error?");
      // No pull request was opened or edited.
      expect(existsSync(path.join(ctx.root, "gh.log"))).toBe(false);
      expect(await ctx.remote.log("hub-7")).toEqual([
        "Fix the login form",
        "init",
      ]);
    },
    TIMEOUT,
  );

  it(
    "still fails a first Ship that changed nothing",
    async () => {
      const ctx = await setup({
        1: [turn.answer("Nothing needed to change.")],
      });
      await runShip(ctx.deps, chatClaimFor("ship"));

      expect(called(ctx, "fail")).toEqual([
        [
          "fail",
          "run-ship",
          { code: "no_changes", message: "Nothing needed to change." },
        ],
      ]);
      expect(called(ctx, "shipResult")).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "opens the pull request for a follow-up's branch when the last Ship opened none",
    async () => {
      const ctx = await setup({ 1: [turn.answer("Email, as you said.")] });
      await ctx.remote.pushBranch("hub-7", "Fix the login form");
      ctx.kaneo.send("Email.");
      await runShip(
        ctx.deps,
        chatClaimFor("ship", {
          followUp: true,
          previous: {
            status: "failed",
            errorCode: "git_failed",
            prUrl: null,
            summary: "Fixed the login form.",
          },
        }),
      );

      expect(called(ctx, "fail")).toEqual([]);
      expect(called(ctx, "shipResult")).toEqual([
        [
          "shipResult",
          "run-ship",
          {
            prUrl: PULL_REQUEST,
            branch: "hub-7",
            summary: "Email, as you said.",
          },
        ],
      ]);
      expect(lines(ctx)).toContain("system step: hub-7 already has the work");
    },
    TIMEOUT,
  );

  it(
    "starts a new session in a fresh Hermes home and the same checkout when his can't be resumed",
    async () => {
      const ctx = await setup({
        1: [
          `echo draft > "$dir/login.txt"`,
          turn.breakStore,
          turn.interruptedIn("terminal", RUNS_TESTS),
        ],
        3: [
          `cp "$dir/login.txt" "$root/seen-login.txt"`,
          turn.commit("login.txt", "Validate the email"),
          turn.answer("Picked up the work and validated the email."),
        ],
      });
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await ctx.hermes.waiting(1);
      ctx.kaneo.send("Please validate the email too.");
      await run;

      const [first, second, third] = await ctx.hermes.calls();
      expect(second).toMatchObject({
        form: "full",
        home: first!.home,
        refused: "1",
      });
      expect(third).toMatchObject({
        form: "new",
        home: `${first!.home}-restart-1`,
        refused: null,
      });
      expect(
        await readFile(path.join(ctx.root, "seen-login.txt"), "utf8"),
      ).toBe("draft\n");
      const prompt = await ctx.hermes.prompt(3);
      expect(prompt.startsWith(await ctx.hermes.prompt(1))).toBe(true);
      expect(prompt).toContain("this is a new session in the same checkout");
      expect(prompt).toContain("Please validate the email too.");
      expectInOrder(ctx, [
        "system interrupted 1",
        "person Ada: Please validate the email too.",
        "system session_restarted",
        "hermes: Picked up the work and validated the email.",
        "system finishing",
      ]);
      expect(called(ctx, "shipResult")).toHaveLength(1);
      expect(await ctx.remote.log("hub-7")).toEqual([
        "Validate the email",
        "init",
      ]);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "discards the turn a lost client left paused, then resumes the session",
    async () => {
      const ctx = await setup({
        1: [turn.lostIn("terminal", RUNS_TESTS)],
        3: [
          turn.commit("login.txt", "Validate the email"),
          turn.answer("Validated the email."),
        ],
      });
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await ctx.hermes.waiting(1);
      ctx.kaneo.send("Please validate the email too.");
      await run;

      const [first, second, third] = await ctx.hermes.calls();
      expect(second).toMatchObject({
        form: "full",
        session: "sess-1",
        refused: "3",
      });
      expect(await ctx.hermes.discarded()).toEqual(["sess-1"]);
      expect(third).toMatchObject({
        form: "full",
        session: "sess-1",
        home: first!.home,
        refused: null,
      });
      expect(called(ctx, "shipResult")).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "stops Hermes when HypeHub asks to cancel through the inbox",
    async () => {
      const ctx = await setup({
        1: [
          turn.say("Looking at the login form."),
          turn.interruptedIn("terminal", RUNS_TESTS),
        ],
      });
      // What still ran when Kaneo heard of the cancel.
      let liveAtFail: string[] | null = null;
      const fail = ctx.kaneo.client.fail;
      ctx.kaneo.client.fail = async (run, failure) => {
        liveAtFail = await ctx.hermes.liveGateways();
        return fail(run, failure);
      };
      const run = runShip(ctx.deps, chatClaimFor("ship"));
      await ctx.hermes.waiting(1);
      // The fake's heartbeat never asks to cancel; only the inbox does.
      ctx.kaneo.cancel();
      await run;

      expect(called(ctx, "fail")).toEqual([
        [
          "fail",
          "run-ship",
          { code: "cancelled", message: "Cancelled from HypeHub" },
        ],
      ]);
      expect(lines(ctx)).toContain("hermes: Looking at the login form.");
      expectThreadBefore(ctx, "fail");
      expect(await ctx.hermes.calls()).toHaveLength(1);
      expect(called(ctx, "shipResult")).toEqual([]);
      expect(await ctx.remote.branches()).not.toContain("hub-7");
      // Hermes's gateway, which runs his tools, ended before the report.
      expect(liveAtFail).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "posts the thread before it fails a run whose Hermes didn't finish",
    async () => {
      const ctx = await setup({
        1: [
          turn.say("Trying the fix."),
          turn.tool("terminal", RUNS_TESTS),
          turn.finish("I ran out of turns.", 1),
        ],
      });
      await runShip(ctx.deps, chatClaimFor("ship"));

      const [failure] = called(ctx, "fail");
      expect(failure?.[2]).toMatchObject({ code: "agent_failed" });
      expectInOrder(ctx, [
        "hermes: Trying the fix.",
        "tool: terminal: pnpm test",
        "system no_reply",
      ]);
      expectThreadBefore(ctx, "fail");
    },
    TIMEOUT,
  );

  it(
    "keeps to the event log for an older HypeHub, which sends no chat",
    async () => {
      const ctx = await setup({
        1: [
          turn.tool("terminal", RUNS_TESTS),
          turn.commit("login.txt", "Fix the login form"),
          turn.answer("Fixed the login form."),
        ],
      });
      ctx.kaneo.send("Never read.");
      await runShip(ctx.deps, claimFor("ship"));

      expect(
        ctx.kaneo.calls.filter(([name]) =>
          ["inbox", "takeMessages", "appendTranscript"].includes(name),
        ),
      ).toEqual([]);
      expect(eventMessages(ctx)).toEqual(
        expect.arrayContaining([
          "Preparing acme/app from main",
          "terminal: pnpm test",
          "Pushing 1 commit to hub-7",
        ]),
      );
      expect(await ctx.hermes.prompt(1)).not.toContain(
        "How to work with the chat",
      );
      expect(await ctx.hermes.calls()).toEqual([
        expect.objectContaining({ form: "new" }),
      ]);
      expect(called(ctx, "shipResult")).toEqual([
        [
          "shipResult",
          "run-ship",
          {
            prUrl: PULL_REQUEST,
            branch: "hub-7",
            summary: "Fixed the login form.",
          },
        ],
      ]);
      expect(ctx.kaneo.queued()).toBe(1);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );
});

describe("an ask", () => {
  it(
    "answers on the base branch, read-only, then completes",
    async () => {
      const ctx = await setup({
        1: [
          `git -C "$dir" log -1 --format=%s > "$root/ask-head.txt"`,
          turn.answer("In src/login.ts."),
        ],
      });
      await ctx.remote.pushBranch("hub-7", "Fix the login form");
      ctx.kaneo.send("Where is the email validated?");
      await runAsk(ctx.deps, chatClaimFor("ask"));

      expect(called(ctx, "fail")).toEqual([]);
      expect(await ctx.hermes.calls()).toEqual([
        expect.objectContaining({
          form: "new",
          yolo: "no",
          toolsets: "file",
          writeRoot: path.join(
            ctx.config.workDir,
            "runs",
            "run-ask-1",
            "scratch",
          ),
        }),
      ]);
      expect(await readFile(path.join(ctx.root, "ask-head.txt"), "utf8")).toBe(
        "init\n",
      );
      expect(await ctx.hermes.prompt(1)).toContain(
        "Where is the email validated?",
      );
      expectInOrder(ctx, [
        "person Ada: Where is the email validated?",
        "hermes: In src/login.ts.",
      ]);
      expect(names(ctx).slice(-2)).toEqual(["appendTranscript", "completeAsk"]);
      expect(await ctx.hermes.liveGateways()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "completes without Hermes when no message waits",
    async () => {
      const ctx = await setup({ 1: [turn.answer("Unused.")] });
      await runAsk(ctx.deps, chatClaimFor("ask"));

      expect(names(ctx)).toEqual(["takeMessages", "completeAsk"]);
      expect(await ctx.hermes.calls()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "answers what the thread left open when a restarted ask has nothing to take",
    async () => {
      const ctx = await setup({ 1: [turn.answer("In src/login.ts.")] });
      await runAsk(
        ctx.deps,
        chatClaimFor("ask", {
          restarted: true,
          seed: [
            {
              role: "person",
              author: "Ada",
              text: "Where is the email validated?",
            },
          ],
        }),
      );

      expect(await ctx.hermes.calls()).toHaveLength(1);
      const prompt = await ctx.hermes.prompt(1);
      expect(prompt).toContain("Where is the email validated?");
      expect(prompt).toContain("An earlier attempt of this run stopped");
      expect(prompt).toContain("No new message came in");
      expect(called(ctx, "fail")).toEqual([]);
      expect(names(ctx).slice(-2)).toEqual(["appendTranscript", "completeAsk"]);
    },
    TIMEOUT,
  );
});
