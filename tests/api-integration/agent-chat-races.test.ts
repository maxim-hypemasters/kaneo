import { sql } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { lockTaskChat } from "../../apps/api/src/agent/chat/lock-task-chat";
import db from "../../apps/api/src/database";
import { agentChatMessageTable } from "../../apps/api/src/database/schema";
import { expectError } from "./helpers/agent";
import {
  type ChatClaim,
  hermesLine,
  newClientId,
  setupChat,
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

// Waits until a request queues on a task's chat lock the test holds.
const waitForChatLockWaiter = () =>
  vi.waitFor(
    async () => {
      const waiting = await db.execute<{ total: string }>(
        sql`select count(*) as total from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())`,
      );
      expect(Number(waiting.rows[0]?.total)).toBeGreaterThanOrEqual(1);
    },
    { timeout: 5000 },
  );

describe("Chat writes racing a run's end", () => {
  it("settles a message a send binds to an ask while the ask completes", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const claimed = (await ctx.claimAs(["ask"]))!;
    await ctx.take(claimed);
    await ctx.transcript(claimed, [hermesLine(0, "In src/login.")]);

    // A send binds its message to the running ask under the chat lock, as
    // sendChatMessage does, and commits only once the ask has ended.
    let completed: Promise<Response> | undefined;
    const lateId = await db.transaction(async (tx) => {
      await lockTaskChat(tx, ctx.task.id);
      const [late] = await tx
        .insert(agentChatMessageTable)
        .values({
          taskId: ctx.task.id,
          authorUserId: ctx.admin.id,
          clientId: newClientId(),
          body: "And logout?",
          runId: claimed.run.id,
        })
        .returning({ id: agentChatMessageTable.id });
      completed = Promise.resolve(ctx.run(claimed).complete());
      // Settling the ended ask waits for the send to commit.
      await waitForChatLockWaiter();
      return late!.id;
    });
    expect((await completed!).status).toBe(200);
    expect((await ctx.runRow(claimed.run.id)).status).toBe("succeeded");

    // The message moves on to a new ask at once, not at the next poll.
    const late = (await ctx.messageRows()).find((row) => row.id === lateId)!;
    expect(late).toMatchObject({ status: "queued", rolledOver: true });
    expect(late.runId).not.toBe(claimed.run.id);
    expect(await ctx.runRow(late.runId!)).toMatchObject({
      kind: "ask",
      status: "queued",
    });
  });

  it("refuses a transcript post from an attempt replaced while it waited for the lock", async () => {
    const ctx = await setupChat();
    await ctx.sent(ctx.member, "Where is login?");
    const first = (await ctx.claimAs(["ask"]))!;
    await ctx.take(first);

    let stale: Promise<Response> | undefined;
    let reclaimed: Promise<ChatClaim | null> | undefined;
    await db.transaction(async (tx) => {
      await lockTaskChat(tx, ctx.task.id);
      // The post passes its attempt check, then queues on the lock...
      stale = Promise.resolve(
        ctx.run(first).transcript([hermesLine(0, "Stale reply.")]),
      );
      await waitForChatLockWaiter();
      // ...while its lease runs out and a claim takes the run over.
      await ctx.expireLease(first.run.id);
      reclaimed = ctx.claimAs(["ask"]);
      await vi.waitFor(
        async () => expect((await ctx.runRow(first.run.id)).attempts).toBe(2),
        { timeout: 5000 },
      );
    });

    await expectError(await stale!, 409, "AI_AGENT_RUN_NOT_RUNNING");
    expect((await reclaimed!)?.run).toEqual({
      id: first.run.id,
      kind: "ask",
      attempt: 2,
    });
    expect(await ctx.thread()).toEqual([
      "run_started",
      "person: Where is login?",
      "run_restarted",
    ]);
  });
});
