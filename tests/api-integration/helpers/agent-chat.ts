import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { expect } from "vite-plus/test";
import db, { schema } from "../../../apps/api/src/database";
import {
  agentChatEntryTable,
  agentChatMessageTable,
  agentRunTable,
} from "../../../apps/api/src/database/schema";
import { type Claim, readyToShip, setupAgentWorkspace } from "./agent";
import { readErrorBody } from "./error-body";

type AgentWorkspace = Awaited<ReturnType<typeof setupAgentWorkspace>>;
type User = AgentWorkspace["member"];

export type ChatClaim = Claim & {
  context: Claim["context"] & {
    chat?: {
      followUp: boolean;
      restarted: boolean;
      seed: Array<{ role: string; author: string | null; text: string }>;
      previous: null | {
        status: string;
        errorCode: string | null;
        prUrl: string | null;
        summary: string | null;
      };
    };
  };
};

export type ChatEntryView = {
  id: number;
  kind: string;
  body: string;
  continued: boolean;
  system: null | ({ code: string } & Record<string, unknown>);
  author: null | { id: string; name: string };
  clientId: string | null;
  runId: string | null;
};

export type ChatMessageView = {
  id: string;
  body: string;
  status: string;
  dropReason: string | null;
  author: null | { id: string; name: string };
  clientId: string;
  runId: string | null;
};

export type TaskChatView = {
  entries: ChatEntryView[];
  messages: ChatMessageView[];
  hasMore: boolean;
  reset: boolean;
};

export type SentMessageView = {
  message: ChatMessageView;
  mode: string;
  runId: string;
};

type RunView = {
  id: string;
  kind: string;
  status: string;
  followUp: boolean;
  phase: string | null;
  cancelRequested: boolean;
  result: null | Record<string, unknown>;
  errorCode: string | null;
};

export type ChatAgentView = {
  runner: { configured: boolean; online: boolean; canChat: boolean };
  ship: {
    branchName: string;
    activeRun: RunView | null;
    lastRun: RunView | null;
    events: Array<{ message: string }>;
  };
  chat: {
    hasThread: boolean;
    answering: string | null;
    mode: string;
    blockers: string[];
    branch: string | null;
  };
};

export const PR_URL = "https://github.com/acme/app/pull/12";

export const newClientId = () => `client-${randomUUID()}`;

export const hermesLine = (seq: number, body: string, continued?: boolean) => ({
  seq,
  kind: "hermes",
  body,
  ...(continued === undefined ? {} : { continued }),
});
export const toolLine = (seq: number, body: string) => ({
  seq,
  kind: "tool",
  body,
});
export const systemLine = (
  seq: number,
  system: { code: string } & Record<string, unknown>,
  body = "",
) => ({ seq, kind: "system", body, system });

export const QUESTIONS = [
  { text: "Fix the modal or the page form?", options: ["Both", "Page only"] },
];
export const waitingReply = (seq: number) =>
  systemLine(seq, {
    code: "waiting_reply",
    until: new Date(Date.now() + 600_000).toISOString(),
  });

export async function expectBlocked(response: Response, blockers: string[]) {
  expect(response.status).toBe(409);
  expect(await readErrorBody(response)).toMatchObject({
    code: "AI_AGENT_CHAT_BLOCKED",
    issues: blockers.map((blocker) => ({ path: "chat", message: blocker })),
  });
}

/**
 * Chat requests on an agent workspace: people send and read messages, and the
 * runner claims as one that can chat (or as an older one) and works a claimed
 * run through its chat routes as the attempt that claimed it.
 */
export function chatClient(ctx: AgentWorkspace, token: string) {
  const taskId = ctx.task.id;
  const taskPath = `/agent/task/${taskId}`;

  const claimAs = async (
    kinds: string[],
    runner: { canChat?: boolean; canPush?: boolean } = {},
  ): Promise<ChatClaim | null> => {
    const response = await ctx.runnerCall(token, "POST", "/claim", {
      kinds,
      canChat: runner.canChat ?? true,
      canPush: runner.canPush ?? false,
    });
    if (response.status === 204) return null;
    expect(response.status).toBe(200);
    return (await response.json()) as ChatClaim;
  };

  const send = (
    as: User,
    body: string,
    options: { clientId?: string; retryOf?: string } = {},
  ) =>
    ctx.call(as, "POST", `${taskPath}/chat/messages`, {
      body,
      clientId: options.clientId ?? newClientId(),
      ...(options.retryOf ? { retryOf: options.retryOf } : {}),
    });
  const sent = async (
    as: User,
    body: string,
    options?: { clientId?: string; retryOf?: string },
  ) => {
    const response = await send(as, body, options);
    expect(response.status).toBe(200);
    return (await response.json()) as SentMessageView;
  };
  const readChat = async (as: User = ctx.member, query = "") => {
    const response = await ctx.call(as, "GET", `${taskPath}/chat${query}`);
    expect(response.status).toBe(200);
    return (await response.json()) as TaskChatView;
  };
  const agent = async (as: User = ctx.member) => {
    const response = await ctx.call(as, "GET", taskPath);
    expect(response.status).toBe(200);
    return (await response.json()) as ChatAgentView;
  };

  // The runner's requests about one claimed run.
  const run = (claimed: { run: { id: string; attempt: number } }) => {
    const path = `/runs/${claimed.run.id}`;
    const { attempt } = claimed.run;
    const post = (action: string, body?: unknown) =>
      ctx.runnerCall(token, "POST", `${path}/${action}`, body, attempt);
    return {
      post,
      inbox: () =>
        ctx.runnerCall(token, "GET", `${path}/inbox`, undefined, attempt),
      take: () => post("messages/take"),
      transcript: (entries: unknown[]) => post("transcript", { entries }),
      complete: () => post("complete"),
      shipResult: (result: unknown) => post("ship-result", result),
      fail: (failure: unknown) => post("fail", failure),
    };
  };
  const inbox = async (claimed: ChatClaim) => {
    const response = await run(claimed).inbox();
    expect(response.status).toBe(200);
    return await response.json();
  };
  const take = async (claimed: ChatClaim) => {
    const response = await run(claimed).take();
    expect(response.status).toBe(200);
    return (
      (await response.json()) as {
        messages: Array<{ id: string; author: string; body: string }>;
      }
    ).messages;
  };
  const transcript = async (claimed: ChatClaim, entries: unknown[]) => {
    const response = await run(claimed).transcript(entries);
    expect(response.status).toBe(200);
    return (await response.json()) as { ok: true; capped: boolean };
  };
  const finish = async (
    claimed: ChatClaim,
    result: { summary?: string; pushed?: boolean } = {},
  ) => {
    const pushed = result.pushed !== false;
    const response = await run(claimed).shipResult({
      ...(pushed ? { prUrl: PR_URL } : { pushed: false }),
      branch: claimed.context.branchName,
      summary: result.summary ?? "Fixed the form.",
    });
    expect(response.status).toBe(200);
  };

  const runRow = async (id: string) =>
    (await db.select().from(agentRunTable).where(eq(agentRunTable.id, id)))[0]!;
  const runs = (kind?: (typeof agentRunTable.$inferSelect)["kind"]) =>
    db
      .select()
      .from(agentRunTable)
      .where(
        and(
          eq(agentRunTable.taskId, taskId),
          kind ? eq(agentRunTable.kind, kind) : undefined,
        ),
      )
      .orderBy(asc(agentRunTable.createdAt));
  const messageRows = () =>
    db
      .select()
      .from(agentChatMessageTable)
      .where(eq(agentChatMessageTable.taskId, taskId))
      .orderBy(asc(agentChatMessageTable.createdAt));
  const entryRows = () =>
    db
      .select()
      .from(agentChatEntryTable)
      .where(eq(agentChatEntryTable.taskId, taskId))
      .orderBy(asc(agentChatEntryTable.id));
  // The thread as "code" for system lines and "kind: body" for the others.
  const thread = async () =>
    (await entryRows()).map((entry) =>
      entry.kind === "system" ? entry.code! : `${entry.kind}: ${entry.body}`,
    );
  const expireLease = (runId: string) =>
    db
      .update(agentRunTable)
      .set({ leaseExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(agentRunTable.id, runId));
  const agentComments = async () =>
    (
      await db
        .select({ content: schema.activityTable.content })
        .from(schema.activityTable)
        .where(
          and(
            eq(schema.activityTable.taskId, taskId),
            eq(schema.activityTable.externalSource, "hermes"),
          ),
        )
    ).map((comment) => comment.content);
  const editDescription = async (description: string) => {
    const response = await ctx.call(
      ctx.member,
      "PUT",
      `/task/description/${taskId}`,
      { description },
    );
    expect(response.status).toBe(200);
  };

  return {
    claimAs,
    send,
    sent,
    readChat,
    agent,
    run,
    inbox,
    take,
    transcript,
    finish,
    runRow,
    runs,
    messageRows,
    entryRows,
    thread,
    expireLease,
    agentComments,
    editDescription,
  };
}

/**
 * A bug in a project with the agent on, and a runner that said it can chat,
 * so people can message Hermes before any Ship.
 */
export async function setupChat() {
  const ctx = await setupAgentWorkspace();
  await ctx.enable();
  const token = await ctx.createRunnerToken();
  const chat = chatClient(ctx, token);
  expect(await chat.claimAs(["assess"])).toBeNull();
  return { ...ctx, token, ...chat };
}

/** A bug judged ready with its Ship queued, and a runner that can chat. */
export async function shipWithChat() {
  const ctx = await readyToShip();
  const chat = chatClient(ctx, ctx.token);
  expect(await chat.claimAs(["assess"])).toBeNull();
  return { ...ctx, ...chat };
}
