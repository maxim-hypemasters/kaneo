import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { expectError, setupAgentWorkspace } from "./helpers/agent";
import {
  expectBlocked,
  type SentMessageView,
  setupChat,
  shipWithChat,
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

const BODIES = ["one", "two", "three", "four", "five"];

describe("Sending messages to Hermes", () => {
  it("creates one ask for messages sent at once", async () => {
    const ctx = await setupChat();
    const responses = await Promise.all(
      BODIES.map((body, index) =>
        ctx.send(index % 2 ? ctx.admin : ctx.member, body),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual(
      BODIES.map(() => 200),
    );
    const sent = (await Promise.all(
      responses.map((response) => response.json()),
    )) as SentMessageView[];
    expect(new Set(sent.map((each) => each.runId)).size).toBe(1);
    expect(sent.map((each) => each.mode).sort()).toEqual([
      "answer",
      "queued",
      "queued",
      "queued",
      "queued",
    ]);
    expect(await ctx.runs()).toMatchObject([
      { id: sent[0]!.runId, kind: "ask", status: "queued" },
    ]);
    const rows = await ctx.messageRows();
    expect(rows.map((row) => row.body).sort()).toEqual([...BODIES].sort());
    expect(rows.every((row) => row.runId === sent[0]!.runId)).toBe(true);
  });

  it("creates one follow-up for messages sent at once after a Ship", async () => {
    const ctx = await shipWithChat();
    await ctx.finish((await ctx.claimAs(["ship"]))!);
    await ctx.setTaskStatus("to-do");
    const responses = await Promise.all(
      BODIES.map((body) => ctx.send(ctx.member, body)),
    );
    const sent = (await Promise.all(
      responses.map((response) => response.json()),
    )) as SentMessageView[];
    expect(sent.map((each) => each.mode).sort()).toEqual([
      "follow_up",
      "queued",
      "queued",
      "queued",
      "queued",
    ]);
    const followUps = (await ctx.runs("ship")).filter((run) => run.followUp);
    expect(followUps).toMatchObject([
      { status: "queued", movedTask: true, requestedByUserId: ctx.member.id },
    ]);
    expect(sent.every((each) => each.runId === followUps[0]!.id)).toBe(true);
    expect(await ctx.taskStatus()).toBe("in-progress");
  });

  it("caps the messages waiting for Hermes at 10", async () => {
    const ctx = await setupChat();
    for (let index = 0; index < 10; index += 1)
      await ctx.sent(ctx.member, `Question ${index}`);
    await expectError(
      await ctx.send(ctx.admin, "One too many"),
      429,
      "AI_AGENT_CHAT_QUEUE_FULL",
    );
    expect(await ctx.messageRows()).toHaveLength(10);

    // Once Hermes reads them there is room again.
    const claimed = (await ctx.claimAs(["ask"]))!;
    expect(await ctx.take(claimed)).toHaveLength(10);
    expect((await ctx.sent(ctx.admin, "One more")).mode).toBe("interrupt");
  });

  it("returns the message already sent for a repeated clientId", async () => {
    const ctx = await setupChat();
    const clientId = "client-repeated-1";
    const first = await ctx.sent(ctx.member, "Where is login?", { clientId });
    const again = await ctx.sent(ctx.member, "Where is login? Edited", {
      clientId,
    });
    expect(again.message).toEqual(first.message);
    expect(again.runId).toBe(first.runId);
    // What a message sent now would do: wait for the queued ask.
    expect(again.mode).toBe("queued");
    expect(await ctx.messageRows()).toHaveLength(1);

    // The same clientId from someone else is another message.
    const other = await ctx.sent(ctx.admin, "Mine too", { clientId });
    expect(other.message.id).not.toBe(first.message.id);

    const claimed = (await ctx.claimAs(["ask"]))!;
    await ctx.take(claimed);
    const delivered = await ctx.sent(ctx.member, "Ignored", { clientId });
    expect(delivered.message).toMatchObject({
      id: first.message.id,
      body: "Where is login?",
      status: "delivered",
    });
    expect(await ctx.messageRows()).toHaveLength(2);
  });

  it("sends an undelivered message again, hiding the old one", async () => {
    const ctx = await setupChat();
    const lost = await ctx.sent(ctx.member, "Where is login?");
    await ctx.enable({ enabled: false });
    await ctx.enable();
    expect((await ctx.readChat()).messages).toMatchObject([
      {
        id: lost.message.id,
        status: "dropped",
        dropReason: "agent_disabled",
        runId: lost.runId,
      },
    ]);
    const queued = await ctx.sent(ctx.admin, "Where is logout?");

    // Only the author's own dropped message can be sent again.
    for (const retryOf of ["missing-message", queued.message.id])
      await expectError(
        await ctx.send(ctx.member, "Again", { retryOf }),
        404,
        "AI_AGENT_CHAT_MESSAGE_NOT_FOUND",
      );
    await expectError(
      await ctx.send(ctx.admin, "Again", { retryOf: lost.message.id }),
      404,
      "AI_AGENT_CHAT_MESSAGE_NOT_FOUND",
    );

    const retried = await ctx.sent(ctx.member, "Where is login?", {
      retryOf: lost.message.id,
    });
    expect(retried).toMatchObject({ mode: "queued", runId: queued.runId });
    expect(
      (await ctx.readChat()).messages.map((message) => message.id),
    ).toEqual([queued.message.id, retried.message.id]);
  });

  it("stores a message without NUL, which Postgres rejects", async () => {
    const ctx = await setupChat();
    const sent = await ctx.sent(ctx.member, "Where is\u0000 login?\u0000");
    expect(sent.message.body).toBe("Where is login?");
    expect(await ctx.messageRows()).toMatchObject([
      { body: "Where is login?" },
    ]);
    // NUL and spaces alone make an empty message, and no id holds a NUL.
    await expectError(
      await ctx.send(ctx.member, "\u0000 \u0000"),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await ctx.send(ctx.member, "Again", { retryOf: "lost\u0000message" }),
      400,
      "VALIDATION_ERROR",
    );
    expect(await ctx.messageRows()).toHaveLength(1);
  });

  it("answers in Triage, which holds follow-up work", async () => {
    const ctx = await setupChat();
    await ctx.setTaskStatus("triage");
    expect((await ctx.sent(ctx.member, "Is this a duplicate?")).mode).toBe(
      "answer",
    );
  });

  it("refuses a message the route can't take, saying why", async () => {
    const ctx = await shipWithChat();
    await ctx.finish((await ctx.claimAs(["ship"]))!);
    await ctx.enable({ repository: null });
    await ctx.setTaskStatus("triage");
    expect((await ctx.agent()).chat).toMatchObject({
      mode: "follow_up",
      blockers: ["in_triage", "no_repository"],
    });
    await expectBlocked(await ctx.send(ctx.member, "Also add a test."), [
      "in_triage",
      "no_repository",
    ]);

    await ctx.setTaskStatus("archived");
    expect(
      (
        await ctx.call(
          ctx.admin,
          "DELETE",
          `/agent/workspace/${ctx.workspace.id}/runner`,
        )
      ).status,
    ).toBe(200);
    await expectBlocked(await ctx.send(ctx.member, "Also add a test."), [
      "runner_missing",
      "archived",
      "no_repository",
    ]);
    expect(await ctx.messageRows()).toEqual([]);
    expect(await ctx.runs("ship")).toHaveLength(1);
  });

  it("lets readers read the thread but not write to it", async () => {
    const ctx = await setupChat();
    const sent = await ctx.sent(ctx.member, "Where is login?");
    expect(await ctx.readChat(ctx.viewer)).toEqual({
      entries: [],
      messages: [
        expect.objectContaining({ id: sent.message.id, status: "queued" }),
      ],
      hasMore: false,
      reset: false,
    });
    expect((await ctx.agent(ctx.viewer)).chat).toEqual(
      (await ctx.agent(ctx.member)).chat,
    );
    await expectError(await ctx.send(ctx.viewer, "Hello"), 403);
    expect(await ctx.messageRows()).toHaveLength(1);

    const [feature] = await db
      .insert(schema.taskTable)
      .values({
        projectId: ctx.project.id,
        title: "Sign-in",
        type: "feature",
        status: null,
        columnId: null,
        priority: null,
      })
      .returning();
    await expectError(
      await ctx.call(ctx.member, "GET", `/agent/task/${feature!.id}/chat`),
      400,
      "AI_AGENT_NOT_WORK_ITEM",
    );

    // Signs in only the other workspace's people from here on.
    const other = await setupAgentWorkspace();
    await expectError(
      await other.call(other.admin, "GET", `/agent/task/${ctx.task.id}/chat`),
      404,
    );
  });

  it("pages the thread: the latest page, earlier ones, polling and a reset", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "List every file.");
    const claimed = (await ctx.claimAs(["ask"]))!;
    await ctx.take(claimed);
    for (let first = 0; first < 350; first += 100)
      await ctx.transcript(
        claimed,
        Array.from({ length: Math.min(100, 350 - first) }, (_, index) =>
          toolLine(first + index, `line ${first + index}`),
        ),
      );
    // The start line, the message and 350 tool lines.
    const ids = (await ctx.entryRows()).map((entry) => entry.id);
    expect(ids).toHaveLength(352);
    const page = async (query = "") => {
      const chat = await ctx.readChat(ctx.member, query);
      return { ...chat, entries: chat.entries.map((entry) => entry.id) };
    };

    expect(await page()).toEqual({
      entries: ids.slice(-100),
      messages: [],
      hasMore: true,
      reset: false,
    });
    expect(await page(`?before=${ids.at(-100)}`)).toMatchObject({
      entries: ids.slice(-200, -100),
      hasMore: true,
    });
    expect(await page(`?before=${ids[52]}`)).toMatchObject({
      entries: ids.slice(0, 52),
      hasMore: false,
    });
    // Polling returns up to 300 entries after the cursor; past that, the
    // latest page replaces the thread.
    expect(await page(`?after=${ids[51]}`)).toMatchObject({
      entries: ids.slice(52),
      hasMore: true,
      reset: false,
    });
    expect(await page(`?after=${ids[50]}`)).toMatchObject({
      entries: ids.slice(-100),
      hasMore: true,
      reset: true,
    });
    expect(await page(`?after=${ids.at(-1)}`)).toMatchObject({
      entries: [],
      hasMore: true,
      reset: false,
    });

    // Messages Hermes hasn't read come with every page.
    const waiting = await ctx.sent(ctx.admin, "Stop listing.");
    expect((await page(`?after=${ids.at(-1)}`)).messages).toMatchObject([
      { id: waiting.message.id, status: "queued", runId: claimed.run.id },
    ]);

    for (const query of ["?after=1&before=5", "?after=0", "?before=first"])
      await expectError(
        await ctx.call(
          ctx.member,
          "GET",
          `/agent/task/${ctx.task.id}/chat${query}`,
        ),
        400,
      );
  });

  it("answers the chat routes with 404 when DISABLE_AI_AGENT=true", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const claimed = (await ctx.claimAs(["ask"]))!;
    vi.stubEnv("DISABLE_AI_AGENT", "true");
    const run = ctx.run(claimed);
    const responses = [
      await ctx.call(ctx.member, "GET", `/agent/task/${ctx.task.id}/chat`),
      await ctx.send(ctx.member, "Again?"),
      await run.inbox(),
      await run.take(),
      await run.transcript([toolLine(0, "read_file")]),
      await run.complete(),
    ];
    for (const response of responses)
      await expectError(response, 404, "AI_AGENT_DISABLED");

    vi.unstubAllEnvs();
    expect(await ctx.inbox(claimed)).toEqual({
      queued: 1,
      cancelRequested: false,
    });
    expect(await ctx.thread()).toEqual(["run_started"]);
  });
});
