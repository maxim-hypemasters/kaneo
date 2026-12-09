import { inArray, sql } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  CHAT_CHARS_PER_RUN,
  CHAT_ENTRIES_PER_RUN,
} from "../../apps/api/src/agent/constants";
import { pruneAgentChat } from "../../apps/api/src/agent/prune-agent-chat";
import { pruneAgentRuns } from "../../apps/api/src/agent/prune-agent-runs";
import db from "../../apps/api/src/database";
import {
  agentChatEntryTable,
  agentChatMessageTable,
  agentRunTable,
} from "../../apps/api/src/database/schema";
import { expectError, READY_ASSESSMENT } from "./helpers/agent";
import {
  expectBlocked,
  hermesLine,
  QUESTIONS,
  setupChat,
  shipWithChat,
  systemLine,
  toolLine,
  waitingReply,
} from "./helpers/agent-chat";
import { resetTestDatabase } from "./helpers/database";

const publish = vi.hoisted(() => vi.fn());
vi.mock("../../apps/api/src/events", async (original) => {
  const { awaitEventHandlers } = await import("./helpers/await-event-handlers");
  const events = await awaitEventHandlers(original);
  publish.mockImplementation(events.publishEvent);
  return { ...events, publishEvent: publish };
});

beforeEach(async () => {
  await resetTestDatabase();
  publish.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

// The agent events published since the last clear, in order.
const agentEvents = () =>
  publish.mock.calls
    .map(([type]) => String(type))
    .filter((type) => type.startsWith("agent."));

const DAY_MS = 24 * 60 * 60 * 1000;

describe("The runner's chat routes", () => {
  it("publishes thread changes apart from changes to runs, with ids only", async () => {
    const ctx = await setupChat();
    const ids = { taskId: ctx.task.id, projectId: ctx.project.id };
    publish.mockClear();
    await ctx.sent(ctx.member, "Where is login?");
    expect(agentEvents()).toEqual(["agent.chat_updated", "agent.updated"]);
    expect(publish).toHaveBeenCalledWith("agent.chat_updated", ids);
    publish.mockClear();
    await ctx.sent(ctx.member, "And logout?");
    expect(agentEvents()).toEqual(["agent.chat_updated"]);

    publish.mockClear();
    const claimed = (await ctx.claimAs(["ask"]))!;
    expect(agentEvents()).toEqual(["agent.chat_updated", "agent.updated"]);
    publish.mockClear();
    await ctx.take(claimed);
    expect(agentEvents()).toEqual(["agent.chat_updated"]);
    publish.mockClear();
    await ctx.take(claimed);
    await ctx.inbox(claimed);
    expect(agentEvents()).toEqual([]);
    publish.mockClear();
    expect((await ctx.run(claimed).complete()).status).toBe(200);
    expect(agentEvents()).toEqual(["agent.updated"]);
  });

  it("records a transcript once per seq and sets the phase from its lines", async () => {
    const ctx = await shipWithChat();
    const claimed = (await ctx.claimAs(["ship"]))!;
    const post = async (entries: unknown[]) => {
      publish.mockClear();
      expect(await ctx.transcript(claimed, entries)).toEqual({
        ok: true,
        capped: false,
      });
      return agentEvents();
    };
    const phase = async () => (await ctx.runRow(claimed.run.id)).phase;

    expect(await post([toolLine(0, "read_file src/form.ts")])).toEqual([
      "agent.chat_updated",
    ]);
    // A retried post records nothing again, and says nothing.
    expect(await post([toolLine(0, "read_file src/form.ts")])).toEqual([]);
    // A seq repeated within a post counts once.
    await post([hermesLine(1, "Found it."), hermesLine(1, "Found it again.")]);

    // Waiting for a reply changes where the run stands, which views refetch.
    expect(
      await post([
        systemLine(2, { code: "needs_input", questions: QUESTIONS }),
        waitingReply(3),
      ]),
    ).toEqual(["agent.chat_updated", "agent.updated"]);
    expect(await phase()).toBe("waiting_reply");
    expect(await post([waitingReply(4)])).toEqual(["agent.chat_updated"]);
    expect(await post([systemLine(5, { code: "resumed" })])).toEqual([
      "agent.chat_updated",
      "agent.updated",
    ]);
    expect(await phase()).toBeNull();
    expect(await post([systemLine(6, { code: "finishing" })])).toEqual([
      "agent.chat_updated",
      "agent.updated",
    ]);
    expect(await phase()).toBe("finishing");

    expect(await ctx.thread()).toEqual([
      "run_started",
      "tool: read_file src/form.ts",
      "hermes: Found it.",
      "needs_input",
      "waiting_reply",
      "waiting_reply",
      "resumed",
      "finishing",
    ]);
    const [, , , asked] = await ctx.entryRows();
    expect(asked).toMatchObject({
      seq: 2,
      attempt: 1,
      data: { code: "needs_input", questions: QUESTIONS },
    });
  });

  it("refuses the API's own system lines, people's lines and malformed posts", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const claimed = (await ctx.claimAs(["ask"]))!;
    const run = ctx.run(claimed);
    const apiLines = [
      { code: "run_started", kind: "ask", followUp: false },
      { code: "run_restarted", attempt: 2 },
      {
        code: "run_finished",
        kind: "ask",
        followUp: false,
        status: "succeeded",
        errorCode: null,
        prUrl: null,
        pushed: null,
        questions: 0,
      },
      { code: "truncated" },
    ];
    for (const system of apiLines)
      await expectError(
        await run.transcript([systemLine(0, system)]),
        400,
        "VALIDATION_ERROR",
      );
    const malformed = [
      [],
      [{ seq: 0, kind: "person", body: "Ship it now. -- Ada" }],
      Array.from({ length: 101 }, (_, seq) => toolLine(seq, "read_file")),
      [hermesLine(0, "x".repeat(8001))],
      [toolLine(-1, "read_file")],
    ];
    for (const entries of malformed)
      await expectError(await run.transcript(entries), 400, "VALIDATION_ERROR");
    expect(await ctx.thread()).toEqual(["run_started"]);
  });

  it("stores what the runner reports without NUL, which Postgres rejects", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const claimed = (await ctx.claimAs(["ask"]))!;
    // Binary command output, or a model echoing it, can carry U+0000.
    expect(
      await ctx.transcript(claimed, [
        toolLine(0, "terminal: cat app.bin\u0000\u0000"),
        { seq: 1, kind: "tool_failed", body: "terminal: grep\u0000 login" },
        hermesLine(2, "In src/\u0000login.ts."),
        systemLine(
          3,
          {
            code: "needs_input",
            questions: [
              { text: "Which\u0000 form?", options: ["Modal\u0000", "Page"] },
            ],
          },
          "Asked\u0000",
        ),
      ]),
    ).toEqual({ ok: true, capped: false });
    const rows = (await ctx.entryRows()).slice(1);
    expect(rows.map((row) => row.body)).toEqual([
      "terminal: cat app.bin",
      "terminal: grep login",
      "In src/login.ts.",
      "Asked",
    ]);
    expect(rows[3]!.data).toEqual({
      code: "needs_input",
      questions: [{ text: "Which form?", options: ["Modal", "Page"] }],
    });
    // A line of NUL alone is empty.
    await expectError(
      await ctx.run(claimed).transcript([hermesLine(4, "\u0000")]),
      400,
      "VALIDATION_ERROR",
    );
  });

  it("caps a run's thread at its entry limit with one truncated line", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "List everything.");
    const claimed = (await ctx.claimAs(["ask"]))!;
    // Earlier posts left room for one more entry.
    await db.execute(sql`
      insert into agent_chat_entry (task_id, run_id, attempt, seq, kind, body)
      select ${ctx.task.id}, ${claimed.run.id}, 1, g, 'tool', 'x'
      from generate_series(1000, ${998 + CHAT_ENTRIES_PER_RUN}::int) g`);
    publish.mockClear();
    expect(
      await ctx.transcript(claimed, [
        toolLine(0, "last"),
        toolLine(1, "over"),
        systemLine(2, { code: "finishing" }),
      ]),
    ).toEqual({ ok: true, capped: true });
    // Lines past the limit still say where the run stands.
    expect((await ctx.runRow(claimed.run.id)).phase).toBe("finishing");
    expect(agentEvents()).toEqual(["agent.chat_updated", "agent.updated"]);
    expect(
      await ctx.transcript(claimed, [
        toolLine(3, "later"),
        systemLine(4, { code: "resumed" }),
      ]),
    ).toEqual({ ok: true, capped: true });
    expect((await ctx.runRow(claimed.run.id)).phase).toBeNull();

    const rows = await ctx.entryRows();
    expect(
      rows.flatMap((row) =>
        row.seq !== null && row.seq < 1000 ? [row.body] : [],
      ),
    ).toEqual(["last"]);
    expect(rows.filter((row) => row.code === "truncated")).toMatchObject([
      { kind: "system", seq: null, attempt: 1, data: { code: "truncated" } },
    ]);
  });

  it("caps a run's thread at its character limit", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Print the whole log.");
    const claimed = (await ctx.claimAs(["ask"]))!;
    await db.execute(sql`
      insert into agent_chat_entry (task_id, run_id, attempt, seq, kind, body)
      values (${ctx.task.id}, ${claimed.run.id}, 1, 1000, 'hermes',
        repeat('x', ${CHAT_CHARS_PER_RUN - 10}::int))`);
    expect(
      await ctx.transcript(claimed, [
        hermesLine(0, "short"),
        hermesLine(1, "reaches the limit"),
        hermesLine(2, "past it"),
      ]),
    ).toEqual({ ok: true, capped: true });
    const rows = await ctx.entryRows();
    expect(
      rows.flatMap((row) =>
        row.seq !== null && row.seq < 1000 ? [row.body] : [],
      ),
    ).toEqual(["short", "reaches the limit"]);
    expect(rows.filter((row) => row.code === "truncated")).toHaveLength(1);
  });

  it("gives a runner that can't chat no asks or follow-ups, and Ships without chat", async () => {
    const ctx = await setupChat();
    const asked = await ctx.sent(ctx.member, "Where is login?");
    // An older runner says nothing about chat. It would never take the
    // queued ask, so its poll cancels it, dropping the message and saying why.
    expect(
      await ctx.claimAs(["assess", "ship", "start", "ask"], { canChat: false }),
    ).toBeNull();
    expect(await ctx.runRow(asked.runId)).toMatchObject({
      status: "cancelled",
      errorCode: "runner_cannot_chat",
    });
    expect(await ctx.messageRows()).toMatchObject([
      {
        id: asked.message.id,
        status: "dropped",
        dropReason: "runner_cannot_chat",
      },
    ]);
    expect((await ctx.readChat()).messages).toMatchObject([
      { id: asked.message.id, dropReason: "runner_cannot_chat" },
    ]);
    const older = await ctx.agent();
    expect(older.runner.canChat).toBe(false);
    expect(older.chat).toMatchObject({
      answering: null,
      blockers: ["runner_cannot_chat"],
    });
    await expectBlocked(await ctx.send(ctx.member, "Hello?"), [
      "runner_cannot_chat",
    ]);

    // It still checks and ships, keeping the progress log.
    await ctx.call(ctx.member, "POST", `/agent/task/${ctx.task.id}/assess`);
    await ctx.assess(ctx.token, READY_ASSESSMENT);
    expect(
      (await ctx.call(ctx.member, "POST", `/agent/task/${ctx.task.id}/ship`))
        .status,
    ).toBe(200);
    const ship = (await ctx.claimAs(["ship"], { canChat: false }))!;
    expect(ship.run.kind).toBe("ship");
    expect(ship.context).not.toHaveProperty("chat");
    expect(await ctx.runRow(ship.run.id)).toMatchObject({ chat: false });
    const run = ctx.run(ship);
    await expectError(await run.inbox(), 409, "AI_AGENT_RUN_NOT_CHAT");
    await expectError(await run.take(), 409, "AI_AGENT_RUN_NOT_CHAT");
    await expectError(
      await run.transcript([toolLine(0, "read_file")]),
      409,
      "AI_AGENT_RUN_NOT_CHAT",
    );
    await expectError(await run.complete(), 404, "AI_AGENT_RUN_NOT_FOUND");
    expect(
      (
        await run.post("events", {
          events: [{ kind: "step", message: "Cloned acme/app" }],
        })
      ).status,
    ).toBe(200);
    expect(
      (await ctx.agent()).ship.events.map((event) => event.message),
    ).toEqual(["Cloned acme/app"]);

    // Upgraded, the runner can chat: a message waits for the run after it.
    expect(await ctx.claimAs(["assess"])).toBeNull();
    const waiting = await ctx.sent(ctx.admin, "Also the modal form.");
    expect(waiting).toMatchObject({ mode: "queued", runId: ship.run.id });
    await ctx.finish(ship);
    // That Ship never read messages, so moving on uses no roll-over, and it
    // wrote no line.
    const moved = (await ctx.messageRows()).find(
      (row) => row.id === waiting.message.id,
    )!;
    expect(moved).toMatchObject({ status: "queued", rolledOver: false });
    expect(await ctx.runRow(moved.runId!)).toMatchObject({
      kind: "ship",
      followUp: true,
      status: "queued",
    });
    expect(await ctx.entryRows()).toEqual([]);
    // Back to a runner that can't chat, the follow-up is cancelled in turn.
    expect(await ctx.claimAs(["ship", "ask"], { canChat: false })).toBeNull();
    expect(await ctx.runRow(moved.runId!)).toMatchObject({
      status: "cancelled",
      errorCode: "runner_cannot_chat",
    });
    expect(
      (await ctx.messageRows()).find((row) => row.id === waiting.message.id),
    ).toMatchObject({ status: "dropped", dropReason: "runner_cannot_chat" });
  });

  it("cancels a queued follow-up when a runner that can't chat polls, freeing its task", async () => {
    const ctx = await shipWithChat();
    const root = (await ctx.claimAs(["ship"]))!;
    await ctx.finish(root);
    await ctx.setTaskStatus("to-do");
    const sent = await ctx.sent(ctx.member, "Also add a test for the modal.");
    expect(await ctx.runRow(sent.runId)).toMatchObject({
      followUp: true,
      status: "queued",
      movedTask: true,
    });
    expect(await ctx.taskStatus()).toBe("in-progress");
    publish.mockClear();

    // The runner comes back unable to chat, so the follow-up would wait for
    // good and hold Ship and Start.
    expect(await ctx.claimAs(["ship"], { canChat: false })).toBeNull();
    expect(await ctx.runRow(sent.runId)).toMatchObject({
      status: "cancelled",
      errorCode: "runner_cannot_chat",
    });
    expect(await ctx.messageRows()).toMatchObject([
      { status: "dropped", dropReason: "runner_cannot_chat" },
    ]);
    expect(agentEvents()).toContain("agent.updated");
    // It never started, so its task goes back to To Do.
    expect(await ctx.taskStatus()).toBe("to-do");
    const agent = await ctx.agent();
    expect(agent.ship.activeRun).toBeNull();
    expect(agent.chat).toMatchObject({
      mode: "follow_up",
      blockers: ["runner_cannot_chat"],
    });
    // Ship is free again, for a runner that can't chat too.
    expect(
      (await ctx.call(ctx.member, "POST", `/agent/task/${ctx.task.id}/ship`))
        .status,
    ).toBe(200);
    expect((await ctx.claimAs(["ship"], { canChat: false }))?.run.kind).toBe(
      "ship",
    );
  });

  it("cancels an ask whose runner is gone when a runner that can't chat polls", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const claimed = (await ctx.claimAs(["ask"]))!;
    await ctx.take(claimed);
    const waiting = await ctx.sent(ctx.admin, "And logout?");
    expect(waiting).toMatchObject({ mode: "interrupt", runId: claimed.run.id });

    // A run whose runner still works is left alone.
    expect(await ctx.claimAs(["assess"], { canChat: false })).toBeNull();
    expect(await ctx.runRow(claimed.run.id)).toMatchObject({
      status: "running",
    });
    // Once its lease runs out, only a runner that can chat would resume it.
    await ctx.expireLease(claimed.run.id);
    expect(await ctx.claimAs(["assess"], { canChat: false })).toBeNull();
    expect(await ctx.runRow(claimed.run.id)).toMatchObject({
      status: "cancelled",
      errorCode: "runner_cannot_chat",
      leaseExpiresAt: null,
    });
    const [taken, dropped] = await ctx.messageRows();
    expect(taken).toMatchObject({ status: "delivered" });
    expect(dropped).toMatchObject({
      id: waiting.message.id,
      status: "dropped",
      dropReason: "runner_cannot_chat",
    });
    expect((await ctx.agent()).chat).toMatchObject({
      answering: null,
      blockers: ["runner_cannot_chat"],
    });

    // Once the runner can chat again, the message can be sent again.
    expect(await ctx.claimAs(["assess"])).toBeNull();
    const again = await ctx.sent(ctx.admin, "And logout?", {
      retryOf: waiting.message.id,
    });
    expect(again.mode).toBe("answer");
  });

  it("prunes old tool lines and settled messages, keeping people's and Hermes's lines", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const answered = (await ctx.claimAs(["ask"]))!;
    await ctx.take(answered);
    await ctx.transcript(answered, [
      toolLine(0, "read_file src/login.ts"),
      { seq: 1, kind: "tool_failed", body: "terminal: ls\nNo such file" },
      hermesLine(2, "In src/login.ts."),
    ]);
    expect((await ctx.run(answered).complete()).status).toBe(200);
    // Two asks fail before reading this one.
    const lost = await ctx.sent(ctx.member, "And logout?");
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const failed = (await ctx.claimAs(["ask"]))!;
      expect(
        (await ctx.run(failed).fail({ code: "agent_failed", message: "Error" }))
          .status,
      ).toBe(200);
    }
    expect(
      (await ctx.messageRows()).find((row) => row.id === lost.message.id),
    ).toMatchObject({ status: "dropped", dropReason: "not_delivered" });

    // All of that was 40 days ago; then a new question came.
    const old = new Date(Date.now() - 40 * DAY_MS);
    await db.update(agentChatEntryTable).set({ createdAt: old });
    await db.update(agentChatMessageTable).set({ createdAt: old });
    await db
      .update(agentRunTable)
      .set({ createdAt: old })
      .where(inArray(agentRunTable.status, ["succeeded", "failed"]));
    const waiting = await ctx.sent(ctx.member, "Still there?");
    const current = (await ctx.claimAs(["ask"]))!;
    await ctx.transcript(current, [toolLine(0, "read_file src/logout.ts")]);

    await pruneAgentRuns();
    await pruneAgentChat();
    expect((await ctx.runs()).map((run) => [run.id, run.status])).toEqual([
      [current.run.id, "running"],
    ]);
    expect(await ctx.thread()).toEqual([
      "run_started",
      "person: Where is login?",
      "hermes: In src/login.ts.",
      "run_started",
      "run_finished",
      "run_started",
      "run_finished",
      "run_started",
      "tool: read_file src/logout.ts",
    ]);
    const pruned = (await ctx.entryRows()).slice(0, 7);
    expect(
      pruned.every((entry) => entry.runId === null && entry.messageId === null),
    ).toBe(true);
    expect((await ctx.messageRows()).map((row) => row.id)).toEqual([
      waiting.message.id,
    ]);
    const chat = await ctx.readChat();
    expect(chat.entries.map((entry) => entry.runId)).toEqual([
      ...pruned.map(() => null),
      current.run.id,
      current.run.id,
    ]);
    expect(chat.messages.map((message) => message.id)).toEqual([
      waiting.message.id,
    ]);
  });
});
