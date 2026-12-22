import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import type { AssistantStatus } from "../response";
import type { RenewalRequest } from "./schema";
import {
  assistantConnectionTable as connections,
  workspaceUserTable as members,
} from "../../database/schema";

type Provider = typeof connections.$inferSelect.provider;
export const ONLINE_MS = 20_000;
export const WORKER_LIFETIME_SECONDS = 24 * 60 * 60;

export function newCredential() {
  const token = "kac_" + randomBytes(32).toString("base64url");
  return { token, hash: credentialHash(token) };
}

export function credentialHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function owner(workspaceId: string, userId: string) {
  return and(eq(members.workspaceId, workspaceId), eq(members.userId, userId));
}

// A signed-in member can rotate only their existing paired device. Never
// insert here: a late renewal must not undo a disconnect or a new pairing.
export async function renewConnection(
  workspaceId: string,
  userId: string,
  request: RenewalRequest,
) {
  const member = db
    .select({ id: members.id })
    .from(members)
    .where(owner(workspaceId, userId))
    .limit(1);
  const device =
    "connectionId" in request
      ? eq(connections.id, request.connectionId)
      : eq(connections.tokenHash, credentialHash(request.previousToken));
  const next = newCredential();
  const now = new Date();
  const [renewed] = await db
    .update(connections)
    .set({
      tokenHash: next.hash,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + WORKER_LIFETIME_SECONDS * 1000),
    })
    .where(
      and(
        eq(connections.memberId, member),
        eq(connections.provider, request.provider),
        isNotNull(connections.lastSeenAt),
        device,
      ),
    )
    .returning({ id: connections.id });
  if (!renewed)
    throw new HTTPException(409, {
      message: "Chat device is no longer paired",
    });
  return {
    connectionId: renewed.id,
    token: next.token,
    expiresIn: WORKER_LIFETIME_SECONDS,
  };
}

export async function getConnection(workspaceId: string, userId: string) {
  const [row] = await db
    .select({
      id: connections.id,
      provider: connections.provider,
      expiresAt: connections.expiresAt,
      lastSeenAt: connections.lastSeenAt,
    })
    .from(connections)
    .innerJoin(members, eq(members.id, connections.memberId))
    .where(owner(workspaceId, userId))
    .limit(1);
  if (!row) return null;
  const now = Date.now();
  const state: NonNullable<AssistantStatus["personal"]>["state"] =
    row.expiresAt.getTime() <= now
      ? "expired"
      : !row.lastSeenAt
        ? "pairing"
        : row.lastSeenAt.getTime() + ONLINE_MS > now
          ? "online"
          : "offline";
  return { id: row.id, status: { provider: row.provider, state } };
}

// Lock the membership so a concurrent re-pair cannot leave an old worker
// attached or move an outstanding call to the replacement computer.
export async function changeConnection(
  workspaceId: string,
  userId: string,
  provider?: Provider,
) {
  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: members.id })
      .from(members)
      .where(owner(workspaceId, userId))
      .limit(1)
      .for("update");
    if (!member)
      throw new HTTPException(403, {
        message: "Workspace membership required",
      });
    await tx.delete(connections).where(eq(connections.memberId, member.id));
    if (!provider) return null;
    const { token, hash } = newCredential();
    await tx.insert(connections).values({
      id: randomUUID(),
      memberId: member.id,
      provider,
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    return { code: token };
  });
}
