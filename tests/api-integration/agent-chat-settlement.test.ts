import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { expectError } from "./helpers/agent";
import {
  expectBlocked,
  hermesLine,
  PR_URL,
  setupChat,
  shipWithChat,
  systemLine,
  toolLine,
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

describe("Settling messages when a run ends", () => {
  it("rolls a message over once when an ask fails, then drops it as not delivered", async () => {
    const ctx = await setupChat();
    const sent = await ctx.sent(ctx.member, "Where is login?");
    const first = (await ctx.claimAs(["ask"]))!;
    expect(
      (
        await ctx.run(first).fail({
          code: "agent_failed",
          message: "The model refused",
        })
      ).status,
    ).toBe(200);
    const [rolled] = await ctx.messageRows();
    expect(rolled).toMatchObject({
      id: sent.message.id,
      status: "queued",
      rolledOver: true,
    });
    expect(rolled!.runId).not.toBe(first.run.id);
    expect(await ctx.runRow(rolled!.runId!)).toMatchObject({
      kind: "ask",
      status: "queued",
      requestedByUserId: ctx.member.id,
    });
    expect(await ctx.thread()).toEqual(["run_started", "run_finished"]);
    expect((await ctx.entryRows())[1]).toMatchObject({
      runId: first.run.id,
      data: {
        code: "run_finished",
        kind: "ask",
        followUp: false,
        status: "failed",
        errorCode: "agent_failed",
        prUrl: null,
        pushed: null,
        questions: 0,
      },
    });
    expect(await ctx.agentComments()).toEqual([]);

    const second = (await ctx.claimAs(["ask"]))!;
    expect(second.run.id).toBe(rolled!.runId);
    expect(second.context.chat!.seed).toEqual([
      { role: "system", author: null, text: "Hermes started answering" },
      {
        role: "system",
        author: null,
        text: "Hermes's answer failed: agent_failed",
      },
    ]);
    // It ends without taking the message, which is then dropped.
    expect((await ctx.run(second).complete()).status).toBe(200);
    expect(await ctx.messageRows()).toMatchObject([
      { status: "dropped", dropReason: "not_delivered", runId: second.run.id },
    ]);
    expect((await ctx.readChat()).messages).toMatchObject([
      { id: sent.message.id, status: "dropped", dropReason: "not_delivered" },
    ]);
    // A finished ask gets no line, and settling again adds nothing.
    expect(await ctx.claimAs(["ask"])).toBeNull();
    expect(await ctx.thread()).toEqual([
      "run_started",
      "run_finished",
      "run_started",
    ]);
    expect(await ctx.runs("ask")).toHaveLength(2);
  });

  it("starts a new ask for a message that came after an ask's last take", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const claimed = (await ctx.claimAs(["ask"]))!;
    await ctx.take(claimed);
    await ctx.transcript(claimed, [hermesLine(0, "In src/login.")]);
    const late = await ctx.sent(ctx.admin, "And logout?");
    expect(late).toMatchObject({ mode: "interrupt", runId: claimed.run.id });
    expect((await ctx.run(claimed).complete()).status).toBe(200);

    const row = (await ctx.messageRows()).find(
      (message) => message.id === late.message.id,
    )!;
    expect(row).toMatchObject({ status: "queued", rolledOver: true });
    expect(await ctx.runRow(row.runId!)).toMatchObject({
      kind: "ask",
      status: "queued",
      requestedByUserId: ctx.admin.id,
    });
    expect((await ctx.agent()).chat).toMatchObject({
      answering: "queued",
      mode: "queued",
    });
    const next = (await ctx.claimAs(["ask"]))!;
    expect(next.context.chat!.seed).toEqual([
      { role: "system", author: null, text: "Hermes started answering" },
      { role: "person", author: "Mo Member", text: "Where is login?" },
      { role: "hermes", author: null, text: "In src/login." },
    ]);
    expect(await ctx.take(next)).toMatchObject([{ body: "And logout?" }]);
  });

  it("routes the messages of a Ship refused as outdated to an ask, keeping their roll-over", async () => {
    const ctx = await shipWithChat();
    const [ship] = await ctx.runs("ship");
    const sent = await ctx.sent(ctx.member, "Please also fix the modal.");
    expect(sent).toMatchObject({ mode: "queued", runId: ship!.id });
    await ctx.editDescription("Also migrate auth to OAuth.");

    expect(await ctx.claimAs(["ship"])).toBeNull();
    expect(await ctx.runRow(ship!.id)).toMatchObject({
      status: "failed",
      errorCode: "assessment_outdated",
      chat: false,
    });
    // It never ran: no lines, and the message moves on as if it hadn't waited.
    expect(await ctx.entryRows()).toEqual([]);
    const [message] = await ctx.messageRows();
    expect(message).toMatchObject({ status: "queued", rolledOver: false });
    expect(await ctx.runRow(message!.runId!)).toMatchObject({
      kind: "ask",
      status: "queued",
    });
    expect(await ctx.taskStatus()).toBe("to-do");
    expect((await ctx.agent()).chat).toEqual({
      hasThread: true,
      answering: "queued",
      mode: "queued",
      blockers: [],
      branch: null,
    });
    const ask = (await ctx.claimAs(["ask"]))!;
    expect(await ctx.take(ask)).toMatchObject([
      { body: "Please also fix the modal." },
    ]);
  });

  it("ends a reclaimed Ship refused as outdated in its thread, saying it stopped", async () => {
    const ctx = await shipWithChat();
    const first = (await ctx.claimAs(["ship"]))!;
    await ctx.sent(ctx.member, "Use the shared helper.");
    expect(await ctx.take(first)).toHaveLength(1);
    await ctx.transcript(first, [hermesLine(0, "Switching to the helper.")]);
    // The task changes while Hermes works, then his runner is gone.
    await ctx.editDescription("Also cover the modal form.");
    const late = await ctx.sent(ctx.admin, "And keep the old API.");
    expect(late.mode).toBe("interrupt");
    await ctx.expireLease(first.run.id);

    // The reclaim still refuses text nobody assessed...
    expect(await ctx.claimAs(["ship"])).toBeNull();
    expect(await ctx.runRow(first.run.id)).toMatchObject({
      status: "failed",
      errorCode: "assessment_outdated",
      attempts: 2,
      chat: true,
    });
    // ...but the run did work, so its thread says it ended, and so does
    // its comment.
    expect(await ctx.thread()).toEqual([
      "run_started",
      "person: Use the shared helper.",
      "hermes: Switching to the helper.",
      "run_finished",
    ]);
    expect((await ctx.entryRows()).at(-1)!.data).toMatchObject({
      kind: "ship",
      followUp: false,
      status: "failed",
      errorCode: "assessment_outdated",
    });
    expect(await ctx.agentComments()).toEqual([
      "I stopped: the task changed while I was working, and my run had to start over. Check readiness again, then Ship.",
    ]);
    expect(await ctx.taskStatus()).toBe("to-do");
    // It pushed nothing, so a message it might have read moves on to an
    // ask, using its roll-over, and there is no branch to follow up on.
    const [, moved] = await ctx.messageRows();
    expect(moved).toMatchObject({
      id: late.message.id,
      status: "queued",
      rolledOver: true,
    });
    expect(await ctx.runRow(moved!.runId!)).toMatchObject({
      kind: "ask",
      status: "queued",
    });
    expect((await ctx.agent()).chat).toMatchObject({
      answering: "queued",
      branch: null,
    });
  });

  it("drops the messages of a queued Ship that is cancelled", async () => {
    const ctx = await shipWithChat();
    const sent = await ctx.sent(ctx.member, "Use the shared helper.");
    expect(sent.mode).toBe("queued");
    expect(
      (await ctx.call(ctx.member, "POST", `/agent/task/${ctx.task.id}/cancel`))
        .status,
    ).toBe(200);
    expect(await ctx.messageRows()).toMatchObject([
      { status: "dropped", dropReason: "cancelled" },
    ]);
    expect((await ctx.readChat()).messages).toMatchObject([
      { id: sent.message.id, status: "dropped", dropReason: "cancelled" },
    ]);
    // A Ship that never ran writes no lines, and no run takes over.
    expect(await ctx.entryRows()).toEqual([]);
    expect(await ctx.runs("ask")).toEqual([]);
    expect(await ctx.taskStatus()).toBe("to-do");
  });

  it("drops a stopped Ship's messages once its runner is gone", async () => {
    const ctx = await shipWithChat();
    const claimed = (await ctx.claimAs(["ship"]))!;
    expect((await ctx.sent(ctx.member, "Wait, use the helper.")).mode).toBe(
      "interrupt",
    );
    expect(
      (await ctx.call(ctx.member, "POST", `/agent/task/${ctx.task.id}/cancel`))
        .status,
    ).toBe(200);
    const stopping = await ctx.agent();
    expect(stopping.ship.activeRun).toMatchObject({ cancelRequested: true });
    expect(stopping.chat).toMatchObject({ blockers: ["stopping"] });
    await expectBlocked(await ctx.send(ctx.member, "Hello?"), ["stopping"]);
    // A run that stops reads no more messages.
    expect(await ctx.inbox(claimed)).toEqual({
      queued: 0,
      cancelRequested: true,
    });
    expect(await ctx.take(claimed)).toEqual([]);

    await ctx.expireLease(claimed.run.id);
    expect(await ctx.claimAs(["ship"])).toBeNull();
    expect(await ctx.runRow(claimed.run.id)).toMatchObject({
      status: "cancelled",
      errorCode: "cancelled",
    });
    expect(await ctx.messageRows()).toMatchObject([
      { status: "dropped", dropReason: "cancelled" },
    ]);
    expect(await ctx.thread()).toEqual(["run_started", "run_finished"]);
    expect((await ctx.entryRows())[1]!.data).toMatchObject({
      kind: "ship",
      followUp: false,
      status: "cancelled",
      errorCode: "cancelled",
    });
    expect(await ctx.agentComments()).toEqual([
      "Stopped working on this task.",
    ]);
  });

  it("moves messages on when a run's lease runs out for good", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const first = (await ctx.claimAs(["ask"]))!;
    await ctx.expireLease(first.run.id);
    const second = (await ctx.claimAs(["ask"]))!;
    expect(second.run).toEqual({ id: first.run.id, kind: "ask", attempt: 2 });
    await ctx.expireLease(first.run.id);

    // Any poll fails it; this one asks for other work.
    expect(await ctx.claimAs(["assess"])).toBeNull();
    expect(await ctx.runRow(first.run.id)).toMatchObject({
      status: "failed",
      errorCode: "lease_expired",
      phase: null,
    });
    const [message] = await ctx.messageRows();
    expect(message).toMatchObject({ status: "queued", rolledOver: true });
    expect(await ctx.runRow(message!.runId!)).toMatchObject({
      kind: "ask",
      status: "queued",
    });
    expect(await ctx.thread()).toEqual([
      "run_started",
      "run_restarted",
      "run_finished",
    ]);
    expect((await ctx.entryRows())[2]!.data).toMatchObject({
      kind: "ask",
      status: "failed",
      errorCode: "lease_expired",
    });
  });

  it("drops a queued ask's messages when the agent is turned off", async () => {
    const ctx = await setupChat();
    const sent = await ctx.sent(ctx.member, "Where is login?");
    await ctx.enable({ enabled: false });
    expect(await ctx.runRow(sent.runId)).toMatchObject({
      status: "cancelled",
      errorCode: "disabled",
    });
    expect(await ctx.messageRows()).toMatchObject([
      { status: "dropped", dropReason: "agent_disabled" },
    ]);
    // The thread stays readable, but takes no messages.
    expect((await ctx.readChat()).messages).toMatchObject([
      { id: sent.message.id, dropReason: "agent_disabled" },
    ]);
    await expectError(
      await ctx.send(ctx.member, "Hello?"),
      409,
      "AI_AGENT_NOT_ENABLED",
    );
    expect(await ctx.entryRows()).toEqual([]);
  });

  it("drops a running Ship's messages when it stops after the agent was turned off", async () => {
    const ctx = await shipWithChat();
    const claimed = (await ctx.claimAs(["ship"]))!;
    await ctx.sent(ctx.member, "Use the shared helper.");
    await ctx.enable({ enabled: false });
    // The run is asked to stop; its messages wait for it to end.
    expect(await ctx.runRow(claimed.run.id)).toMatchObject({
      status: "running",
    });
    expect(await ctx.messageRows()).toMatchObject([{ status: "queued" }]);
    expect(await ctx.inbox(claimed)).toEqual({
      queued: 0,
      cancelRequested: true,
    });
    expect(
      (await ctx.run(claimed).fail({ code: "cancelled", message: "Stopped" }))
        .status,
    ).toBe(200);
    expect(await ctx.messageRows()).toMatchObject([
      { status: "dropped", dropReason: "agent_disabled" },
    ]);
    expect(await ctx.thread()).toEqual(["run_started", "run_finished"]);
    expect((await ctx.entryRows())[1]!.data).toMatchObject({
      status: "cancelled",
      errorCode: "cancelled",
    });
  });

  it("restarts a run after a lost lease, seeded with what its first attempt took", async () => {
    const ctx = await shipWithChat();
    const first = (await ctx.claimAs(["ship"]))!;
    await ctx.sent(ctx.member, "Use the shared helper.");
    await ctx.take(first);
    await ctx.transcript(first, [
      hermesLine(0, "Switching to the helper."),
      toolLine(1, "edit src/form.ts"),
      systemLine(2, { code: "finishing" }),
    ]);
    const late = await ctx.sent(ctx.admin, "And keep the old API.");
    expect(late.mode).toBe("queued");
    await ctx.expireLease(first.run.id);

    const second = (await ctx.claimAs(["ship"]))!;
    expect(second.run).toEqual({ id: first.run.id, kind: "ship", attempt: 2 });
    expect(second.context.chat).toEqual({
      followUp: false,
      restarted: true,
      seed: [
        { role: "system", author: null, text: "Hermes started a Ship run" },
        { role: "person", author: "Mo Member", text: "Use the shared helper." },
        { role: "hermes", author: null, text: "Switching to the helper." },
        {
          role: "system",
          author: null,
          text: "Hermes started pushing his work",
        },
      ],
      previous: null,
    });
    // A new attempt starts over, so it reads messages again.
    expect((await ctx.runRow(first.run.id)).phase).toBeNull();
    expect((await ctx.entryRows()).at(-1)).toMatchObject({
      code: "run_restarted",
      attempt: 2,
      data: { code: "run_restarted", attempt: 2 },
    });

    const stale = ctx.run(first);
    const refused = [
      await stale.inbox(),
      await stale.take(),
      await stale.transcript([toolLine(3, "edit src/api.ts")]),
      await stale.shipResult({
        prUrl: PR_URL,
        branch: first.context.branchName,
        summary: "Stale.",
      }),
      await stale.fail({ code: "agent_failed", message: "Stale." }),
    ];
    for (const response of refused)
      await expectError(response, 409, "AI_AGENT_RUN_NOT_RUNNING");

    expect(await ctx.take(second)).toMatchObject([
      { author: "Ada Admin", body: "And keep the old API." },
    ]);
    // Its lines are numbered anew.
    await ctx.transcript(second, [hermesLine(0, "Kept the old API.")]);
    await ctx.finish(second);
    expect(await ctx.thread()).toEqual([
      "run_started",
      "person: Use the shared helper.",
      "hermes: Switching to the helper.",
      "tool: edit src/form.ts",
      "finishing",
      "run_restarted",
      "person: And keep the old API.",
      "hermes: Kept the old API.",
      "run_finished",
    ]);
    expect(
      (await ctx.messageRows()).map((row) => [row.status, row.attempt]),
    ).toEqual([
      ["delivered", 1],
      ["delivered", 2],
    ]);
  });
});
