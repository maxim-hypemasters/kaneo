import { and, eq, gt, isNotNull, isNull, lt } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  assistantCallTable as calls,
  assistantConnectionTable as connections,
} from "../../database/schema";
import { openSecret, sealSecret } from "../../utils/secret-box";
import {
  credentialHash,
  newCredential,
  WORKER_LIFETIME_SECONDS,
} from "./connection";
import type { HelperRequest } from "./schema";

function unauthorized(): never {
  throw new HTTPException(401, {
    message: "Invalid or expired chat helper credential",
  });
}

// Only the pairing request can redeem a code. The replacement token is held
// by the helper, cannot log in to HypeHub, and cannot renew itself.
export async function exchange(
  authorization: string | undefined,
  body: HelperRequest,
) {
  const token = /^Bearer (kac_[A-Za-z0-9_-]{43})$/.exec(
    authorization ?? "",
  )?.[1];
  if (!token) unauthorized();
  const now = new Date();
  const authenticated = and(
    eq(connections.tokenHash, credentialHash(token)),
    gt(connections.expiresAt, now),
  );
  if (body.action === "pair") {
    const next = newCredential();
    const [paired] = await db
      .update(connections)
      .set({
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + WORKER_LIFETIME_SECONDS * 1000),
        tokenHash: next.hash,
      })
      .where(
        and(
          authenticated,
          isNull(connections.lastSeenAt),
          eq(connections.provider, body.provider),
        ),
      )
      .returning({ id: connections.id });
    if (!paired) unauthorized();
    return {
      connectionId: paired.id,
      token: next.token,
      expiresIn: WORKER_LIFETIME_SECONDS,
    };
  }

  const [connection] = await db
    .select({ id: connections.id, lastSeenAt: connections.lastSeenAt })
    .from(connections)
    .where(authenticated)
    .limit(1);
  if (!connection?.lastSeenAt) unauthorized();
  // Frequent polls keep the UI responsive without a write for every poll.
  if (now.getTime() - connection.lastSeenAt.getTime() >= 8_000) {
    await db.update(connections).set({ lastSeenAt: now }).where(authenticated);
  }

  const owned = and(
    eq(calls.connectionId, connection.id),
    gt(calls.expiresAt, now),
  );
  if (body.action === "poll") {
    const pending = and(owned, isNotNull(calls.prompt));
    const [job] = await db
      .select({ id: calls.id, prompt: calls.prompt })
      .from(calls)
      .where(pending)
      .orderBy(calls.expiresAt)
      .limit(1);
    if (!job?.prompt) return { active: false };
    // Only the winner of a concurrent claim receives the prompt.
    const [claimed] = await db
      .update(calls)
      .set({ prompt: null })
      .where(and(pending, eq(calls.id, job.id)))
      .returning({ id: calls.id });
    if (!claimed) return { active: false };
    const prompt = openSecret(job.prompt, "assistant-prompt", job.id);
    if (prompt === null) unauthorized();
    return { callId: job.id, prompt };
  }
  const running = and(
    owned,
    eq(calls.id, body.callId),
    isNull(calls.prompt),
    isNull(calls.reply),
  );
  if (body.action === "finish") {
    const updated = await db
      .update(calls)
      .set({
        reply: sealSecret(
          JSON.stringify(body.reply),
          "assistant-reply",
          body.callId,
        ),
      })
      .where(running)
      .returning({ id: calls.id });
    return { active: updated.length > 0 };
  }
  const [active] = await db
    .select({ id: calls.id })
    .from(calls)
    .where(running)
    .limit(1);
  return { active: !!active };
}

// Calls are normally removed in finally. Also sweep after an API crash.
export async function clearExpiredCalls() {
  await db.delete(calls).where(lt(calls.expiresAt, new Date()));
}
