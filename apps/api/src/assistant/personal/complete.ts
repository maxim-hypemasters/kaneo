import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { and, eq, gt } from "drizzle-orm";
import db from "../../database";
import {
  assistantCallTable as calls,
  assistantConnectionTable as connections,
} from "../../database/schema";
import { openSecret, sealSecret } from "../../utils/secret-box";
import { TURN_WALL_CLOCK_MS } from "../constants";
import type {
  ChatMessage,
  ToolDefinition,
  CompletionResult,
} from "../openrouter/types";
import { ONLINE_MS } from "./connection";
import { clearExpiredCalls } from "./exchange";
import { personalReply } from "./schema";

export class PersonalProviderError extends Error {}

export function decodeReply(reply: string): CompletionResult {
  const parsed = personalReply.safeParse(JSON.parse(reply));
  if (!parsed.success) throw new PersonalProviderError();
  const { content, calls } = parsed.data;
  return {
    content,
    toolCalls: calls.map((call) => ({ ...call, id: randomUUID() })),
    reasoningDetails: null,
    finishReason: calls.length ? "tool_calls" : "stop",
    usage: null,
  };
}

// A helper receives only the current model input, never a session token.
// The helper has no local tools. Its structured reply goes back through
// the same server-side tool lookup and proposal checks as OpenRouter.
export async function completePersonal(
  connectionId: string,
  messages: ChatMessage[],
  tools: ToolDefinition[],
  signal: AbortSignal,
): Promise<CompletionResult> {
  const id = randomUUID();
  const prompt = JSON.stringify({ messages, tools });
  await clearExpiredCalls();
  signal.throwIfAborted();
  await db
    .insert(calls)
    .values({
      id,
      connectionId,
      expiresAt: new Date(Date.now() + TURN_WALL_CLOCK_MS),
      prompt: sealSecret(prompt, "assistant-prompt", id),
    })
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        (error.cause as { code?: string })?.code === "23503"
      )
        throw new PersonalProviderError();
      throw error;
    });
  try {
    while (!signal.aborted) {
      const now = new Date();
      const [row] = await db
        .select({ reply: calls.reply })
        .from(calls)
        .innerJoin(connections, eq(calls.connectionId, connections.id))
        .where(
          and(
            eq(calls.id, id),
            gt(calls.expiresAt, now),
            gt(connections.expiresAt, now),
            gt(connections.lastSeenAt, new Date(now.getTime() - ONLINE_MS)),
          ),
        );
      if (!row) throw new PersonalProviderError();
      if (row.reply) {
        const reply = openSecret(row.reply, "assistant-reply", id);
        if (!reply) throw new PersonalProviderError();
        return decodeReply(reply);
      }
      await delay(400, undefined, { signal });
    }
    throw signal.reason;
  } finally {
    await db.delete(calls).where(eq(calls.id, id));
  }
}
