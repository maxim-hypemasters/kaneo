import { eq } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { expectError } from "./helpers/agent";
import {
  expectBlocked,
  hermesLine,
  PR_URL,
  QUESTIONS,
  setupChat,
  shipWithChat,
  systemLine,
  toolLine,
  waitingReply,
} from "./helpers/agent-chat";
import { resetTestDatabase } from "./helpers/database";

vi.mock("../../apps/api/src/events", async (original) => {
  const { awaitEventHandlers } = await import("./helpers/await-event-handlers");
  return awaitEventHandlers(original);
});

beforeEach(async () => {
  await resetTestDatabase();
});
afterEach(() => vi.unstubAllEnvs());

const pullRequestLinks = (taskId: string) =>
  db
    .select({ url: schema.externalLinkTable.url })
    .from(schema.externalLinkTable)
    .where(eq(schema.externalLinkTable.taskId, taskId));

describe("What a message to Hermes does", () => {
  it("answers before any Ship with an ask, which a second message joins", async () => {
    const ctx = await setupChat();
    const first = await ctx.sent(ctx.member, "Where is the login form?");
    expect(first).toMatchObject({
      mode: "answer",
      message: {
        body: "Where is the login form?",
        status: "queued",
        dropReason: null,
        author: { id: ctx.member.id, name: "Mo Member" },
        runId: first.runId,
      },
    });
    const second = await ctx.sent(ctx.admin, "And the logout button?");
    expect(second).toMatchObject({ mode: "queued", runId: first.runId });
    expect(await ctx.runs()).toMatchObject([
      {
        id: first.runId,
        kind: "ask",
        status: "queued",
        followUp: false,
        requestedByUserId: ctx.member.id,
      },
    ]);
    const waiting = await ctx.agent(ctx.viewer);
    expect(waiting.chat).toEqual({
      hasThread: true,
      answering: "queued",
      mode: "queued",
      blockers: [],
      branch: null,
    });
    expect(waiting.ship.activeRun).toBeNull();

    const claimed = (await ctx.claimAs(["ask"]))!;
    expect(claimed.run).toEqual({ id: first.runId, kind: "ask", attempt: 1 });
    expect(claimed.context.chat).toEqual({
      followUp: false,
      restarted: false,
      seed: [],
      previous: null,
    });
    expect((await ctx.agent()).chat).toMatchObject({
      answering: "running",
      mode: "interrupt",
    });

    expect(await ctx.inbox(claimed)).toEqual({
      queued: 2,
      cancelRequested: false,
    });
    expect(await ctx.take(claimed)).toEqual([
      {
        id: first.message.id,
        author: "Mo Member",
        body: "Where is the login form?",
      },
      {
        id: second.message.id,
        author: "Ada Admin",
        body: "And the logout button?",
      },
    ]);
    expect(await ctx.inbox(claimed)).toEqual({
      queued: 0,
      cancelRequested: false,
    });
    expect(await ctx.take(claimed)).toEqual([]);
    expect(
      await ctx.transcript(claimed, [
        hermesLine(0, "The form is in `src/login/form.tsx`."),
        toolLine(1, "read_file src/login/form.tsx"),
        { seq: 2, kind: "tool_failed", body: "terminal: pnpm test\nNo tests" },
        hermesLine(3, "Logout is in the header"),
        hermesLine(4, "menu.", true),
      ]),
    ).toEqual({ ok: true, capped: false });
    expect((await ctx.run(claimed).complete()).status).toBe(200);
    expect(await ctx.runRow(first.runId)).toMatchObject({
      status: "succeeded",
      chat: true,
      phase: null,
      errorCode: null,
    });

    const chat = await ctx.readChat(ctx.viewer);
    expect(chat).toMatchObject({ messages: [], hasMore: false, reset: false });
    expect(
      chat.entries.map((entry) => [
        entry.kind,
        entry.body,
        entry.author?.name ?? null,
        entry.clientId,
        entry.continued,
      ]),
    ).toEqual([
      ["system", "", null, null, false],
      [
        "person",
        "Where is the login form?",
        "Mo Member",
        first.message.clientId,
        false,
      ],
      [
        "person",
        "And the logout button?",
        "Ada Admin",
        second.message.clientId,
        false,
      ],
      ["hermes", "The form is in `src/login/form.tsx`.", null, null, false],
      ["tool", "read_file src/login/form.tsx", null, null, false],
      ["tool_failed", "terminal: pnpm test\nNo tests", null, null, false],
      ["hermes", "Logout is in the header", null, null, false],
      ["hermes", "menu.", null, null, true],
    ]);
    expect(chat.entries[0]!.system).toEqual({
      code: "run_started",
      kind: "ask",
      followUp: false,
    });
    expect(chat.entries.every((entry) => entry.runId === first.runId)).toBe(
      true,
    );
    // An answer changes nothing on the task, and a finished one needs no line.
    expect(await ctx.taskStatus()).toBe("to-do");
    expect(await ctx.agentComments()).toEqual([]);
    expect(
      (await ctx.messageRows()).map((row) => [row.status, row.attempt]),
    ).toEqual([
      ["delivered", 1],
      ["delivered", 1],
    ]);
    expect((await ctx.agent()).chat).toEqual({
      hasThread: true,
      answering: null,
      mode: "answer",
      blockers: [],
      branch: null,
    });
  });

  it("answers with an ask while a Start works and after it, since a Start is no Ship", async () => {
    const ctx = await setupChat();
    expect(await ctx.claimAs(["assess"], { canPush: true })).toBeNull();
    const started = await ctx.call(
      ctx.member,
      "POST",
      `/agent/task/${ctx.task.id}/start`,
    );
    expect(await started.json()).toMatchObject({ pullRequest: "queued" });
    expect((await ctx.agent()).chat).toMatchObject({
      mode: "answer",
      blockers: [],
    });

    const start = (await ctx.claimAs(["start"], { canPush: true }))!;
    expect(start.run.kind).toBe("start");
    expect(start.context.chat).toBeUndefined();
    await ctx.finish(start);
    const sent = await ctx.sent(ctx.member, "What does the draft hold?");
    expect(sent.mode).toBe("answer");
    expect(await ctx.runRow(sent.runId)).toMatchObject({
      kind: "ask",
      status: "queued",
    });
    expect((await ctx.agent()).chat.branch).toBeNull();
  });

  it("interrupts a running Ship, which reads the message, reports a test case and pushes", async () => {
    const ctx = await shipWithChat();
    const [testCase] = await db
      .insert(schema.testCaseTable)
      .values({
        projectId: ctx.project.id,
        title: "Sign in",
        bugId: ctx.task.id,
      })
      .returning();
    const [ship] = await ctx.runs("ship");
    const early = await ctx.sent(ctx.member, "Keep the old form working.");
    expect(early).toMatchObject({ mode: "queued", runId: ship!.id });

    const claimed = (await ctx.claimAs(["ship"]))!;
    expect(claimed.run).toEqual({ id: ship!.id, kind: "ship", attempt: 1 });
    expect(claimed.context.chat).toEqual({
      followUp: false,
      restarted: false,
      seed: [],
      previous: null,
    });
    const running = await ctx.agent();
    expect(running.ship.activeRun).toMatchObject({
      status: "running",
      followUp: false,
      phase: null,
    });
    expect(running.ship.events).toEqual([]);
    expect(running.chat).toMatchObject({ mode: "interrupt", blockers: [] });

    expect(await ctx.take(claimed)).toMatchObject([
      { author: "Mo Member", body: "Keep the old form working." },
    ]);
    await ctx.transcript(claimed, [
      systemLine(0, { code: "step" }, "Reading the form handler"),
      hermesLine(1, "Starting with the form handler."),
    ]);
    const interrupting = await ctx.sent(ctx.admin, "Use the shared helper.");
    expect(interrupting).toMatchObject({ mode: "interrupt", runId: ship!.id });
    expect(await ctx.inbox(claimed)).toEqual({
      queued: 1,
      cancelRequested: false,
    });
    await ctx.transcript(claimed, [
      systemLine(2, { code: "interrupted", messages: 1 }),
    ]);
    expect(await ctx.take(claimed)).toMatchObject([
      { author: "Ada Admin", body: "Use the shared helper." },
    ]);
    await ctx.transcript(claimed, [
      systemLine(3, { code: "resumed" }),
      hermesLine(4, "Switched to the helper."),
    ]);

    const report = await ctx
      .run(claimed)
      .post(`test-cases/${testCase!.id}/report`, {
        pullRequestUrl: PR_URL,
        branch: claimed.context.branchName,
        rounds: [{ status: "passed", summary: "Signed in.", evidence: [] }],
      });
    expect(report.status).toBe(200);

    // While Hermes pushes, a message waits for the run after this one.
    await ctx.transcript(claimed, [
      systemLine(5, { code: "finishing" }, "Pushing the work"),
    ]);
    const late = await ctx.sent(ctx.member, "Also update the docs.");
    expect(late).toMatchObject({ mode: "queued", runId: ship!.id });
    expect(await ctx.inbox(claimed)).toEqual({
      queued: 0,
      cancelRequested: false,
    });
    expect(await ctx.take(claimed)).toEqual([]);
    // Only a follow-up may finish without pushing.
    await expectError(
      await ctx.run(claimed).shipResult({
        branch: claimed.context.branchName,
        summary: "",
        pushed: false,
      }),
      400,
      "VALIDATION_ERROR",
    );
    await ctx.finish(claimed);

    expect(await ctx.thread()).toEqual([
      "run_started",
      "person: Keep the old form working.",
      "step",
      "hermes: Starting with the form handler.",
      "interrupted",
      "person: Use the shared helper.",
      "resumed",
      "hermes: Switched to the helper.",
      "finishing",
      "run_finished",
    ]);
    expect((await ctx.entryRows()).at(-1)).toMatchObject({
      runId: ship!.id,
      data: {
        code: "run_finished",
        kind: "ship",
        followUp: false,
        status: "succeeded",
        errorCode: null,
        prUrl: PR_URL,
        pushed: true,
        questions: 0,
      },
    });
    // The late message rolls over into follow-up work.
    const lateRow = (await ctx.messageRows()).find(
      (row) => row.id === late.message.id,
    )!;
    expect(lateRow).toMatchObject({ status: "queued", rolledOver: true });
    expect(await ctx.runRow(lateRow.runId!)).toMatchObject({
      kind: "ship",
      followUp: true,
      status: "queued",
      requestedByUserId: ctx.member.id,
    });
    expect(await ctx.agentComments()).toEqual([
      `Pushed to [Pull request #12](${PR_URL}) from \`${claimed.context.branchName}\`.\n\nFixed the form.`,
    ]);
    const [reported] = await db
      .select({ status: schema.testCaseTable.status })
      .from(schema.testCaseTable)
      .where(eq(schema.testCaseTable.id, testCase!.id));
    expect(reported!.status).toBe("passed");
  });

  it("takes a reply while a Ship waits on its questions, and follows up when none came", async () => {
    const ctx = await shipWithChat();
    const claimed = (await ctx.claimAs(["ship"]))!;
    await ctx.transcript(claimed, [
      hermesLine(0, "Two login forms exist."),
      systemLine(1, { code: "needs_input", questions: QUESTIONS }),
      waitingReply(2),
    ]);
    const waiting = await ctx.agent();
    expect(waiting.ship.activeRun).toMatchObject({ phase: "waiting_reply" });
    expect(waiting.chat.mode).toBe("reply");
    const reply = await ctx.sent(ctx.member, "Both, please.");
    expect(reply).toMatchObject({ mode: "reply", runId: claimed.run.id });
    expect(await ctx.take(claimed)).toMatchObject([{ body: "Both, please." }]);
    await ctx.transcript(claimed, [systemLine(3, { code: "resumed" })]);
    const resumed = await ctx.agent();
    expect(resumed.ship.activeRun).toMatchObject({ phase: null });
    expect(resumed.chat.mode).toBe("interrupt");

    // He asks again, and nobody answers in time: the run ends as before chat.
    await ctx.transcript(claimed, [
      systemLine(4, { code: "needs_input", questions: QUESTIONS }),
      waitingReply(5),
    ]);
    await ctx.transcript(claimed, [systemLine(6, { code: "no_reply" })]);
    expect(
      (
        await ctx.run(claimed).fail({
          code: "needs_input",
          message: "Which form?",
          questions: [{ ...QUESTIONS[0]!, blocking: true }],
        })
      ).status,
    ).toBe(200);
    expect((await ctx.entryRows()).at(-1)!.data).toEqual({
      code: "run_finished",
      kind: "ship",
      followUp: false,
      status: "failed",
      errorCode: "needs_input",
      prUrl: null,
      pushed: null,
      questions: 1,
    });
    expect(await ctx.taskStatus()).toBe("to-do");
    const asked = await ctx.agent();
    expect(asked.chat).toMatchObject({ mode: "follow_up", blockers: [] });

    // A reply in the chat now continues the work, which moves the task again.
    const followUp = await ctx.sent(ctx.member, "The page form only.");
    expect(followUp.mode).toBe("follow_up");
    expect(await ctx.runRow(followUp.runId)).toMatchObject({
      kind: "ship",
      followUp: true,
      status: "queued",
      movedTask: true,
      requestedByUserId: ctx.member.id,
    });
    expect(await ctx.taskStatus()).toBe("in-progress");
  });

  it("follows up after a Ship without the outdated check, and may push nothing", async () => {
    const ctx = await shipWithChat();
    const root = (await ctx.claimAs(["ship"]))!;
    const branch = root.context.branchName;
    await ctx.finish(root);
    // The task changed since its assessment, and went back to To Do.
    await ctx.editDescription("Also cover the modal form.");
    await ctx.setTaskStatus("to-do");
    expect((await ctx.agent()).chat).toEqual({
      hasThread: true,
      answering: null,
      mode: "follow_up",
      blockers: [],
      branch,
    });

    const sent = await ctx.sent(ctx.member, "Also add a test for the modal.");
    expect(sent.mode).toBe("follow_up");
    expect(await ctx.runRow(sent.runId)).toMatchObject({
      kind: "ship",
      followUp: true,
      status: "queued",
      movedTask: true,
      requestedByUserId: ctx.member.id,
    });
    expect(await ctx.taskStatus()).toBe("in-progress");
    const queued = await ctx.agent();
    expect(queued.ship.activeRun).toMatchObject({
      id: sent.runId,
      followUp: true,
      status: "queued",
    });
    expect(queued.chat.mode).toBe("queued");

    // A runner that can chat takes it, and the edit doesn't refuse it.
    const claimed = (await ctx.claimAs(["ship"]))!;
    expect(claimed.run.id).toBe(sent.runId);
    expect(claimed.context.branchName).toBe(branch);
    expect(claimed.context.chat).toEqual({
      followUp: true,
      restarted: false,
      seed: [
        { role: "system", author: null, text: "Hermes started a Ship run" },
        {
          role: "system",
          author: null,
          text: `Hermes's Ship run pushed to ${PR_URL}`,
        },
      ],
      previous: {
        status: "succeeded",
        errorCode: null,
        prUrl: PR_URL,
        summary: "Fixed the form.",
      },
    });
    expect(await ctx.take(claimed)).toMatchObject([
      { body: "Also add a test for the modal." },
    ]);
    await ctx.transcript(claimed, [hermesLine(0, "The modal has that test.")]);
    await ctx.finish(claimed, {
      pushed: false,
      summary: "Nothing needed changing.",
    });

    expect(await ctx.runRow(sent.runId)).toMatchObject({
      status: "succeeded",
      result: {
        prUrl: null,
        branch,
        summary: "Nothing needed changing.",
        pushed: false,
      },
    });
    // Work that pushed nothing gets no comment or link, and keeps the branch.
    expect(await ctx.agentComments()).toHaveLength(1);
    expect(await pullRequestLinks(ctx.task.id)).toEqual([{ url: PR_URL }]);
    const after = await ctx.agent();
    expect(after.ship.lastRun).toMatchObject({
      id: sent.runId,
      followUp: true,
      result: { prUrl: null, pushed: false, branch },
    });
    expect(after.ship.branchName).toBe(branch);
    expect(after.chat).toMatchObject({ mode: "follow_up", branch });
    expect((await ctx.entryRows()).at(-1)!.data).toEqual({
      code: "run_finished",
      kind: "ship",
      followUp: true,
      status: "succeeded",
      errorCode: null,
      prUrl: null,
      pushed: false,
      questions: 0,
    });
  });

  it("holds follow-up work while a Start is in progress", async () => {
    const ctx = await shipWithChat();
    const root = (await ctx.claimAs(["ship"], { canPush: true }))!;
    await ctx.finish(root);
    const started = await ctx.call(
      ctx.member,
      "POST",
      `/agent/task/${ctx.task.id}/start`,
    );
    expect(await started.json()).toMatchObject({ pullRequest: "queued" });
    expect((await ctx.agent()).chat).toMatchObject({
      mode: "follow_up",
      blockers: ["start_in_progress"],
    });
    await expectBlocked(await ctx.send(ctx.member, "Also add a test."), [
      "start_in_progress",
    ]);
    expect(await ctx.messageRows()).toEqual([]);

    const start = (await ctx.claimAs(["start"], { canPush: true }))!;
    await ctx.finish(start);
    expect((await ctx.sent(ctx.member, "Also add a test.")).mode).toBe(
      "follow_up",
    );
  });
});
