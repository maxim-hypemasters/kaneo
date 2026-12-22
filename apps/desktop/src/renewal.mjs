import { identifier } from "./policy.mjs";

export const isToken = (value) =>
  typeof value === "string" && /^kac_[\w-]{43}$/.test(value);

export function credential({ token, connectionId, expiresIn = 86_400 }) {
  if (!isToken(token) || !Number.isSafeInteger(expiresIn) || expiresIn <= 0)
    throw new Error("Invalid chat credential");
  if (connectionId !== undefined) identifier(connectionId);
  return { token, connectionId, expires: Date.now() + expiresIn * 1000 };
}

// Only the selected server's signed-in Electron session may renew. The
// subscription clients and the worker's ordinary requests never see cookies.
export async function renew(record, sessionFetch, signal) {
  const url = new URL(
    "assistant/" + identifier(record.workspace) + "/personal/renew",
    record.url,
  );
  const device = record.connectionId
    ? { connectionId: record.connectionId }
    : { previousToken: record.token };
  const response = await sessionFetch(url.href, {
    method: "POST",
    redirect: "error",
    credentials: "include",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider: record.provider, ...device }),
  });
  if (!response.ok)
    throw Object.assign(new Error("Could not renew chat connection"), {
      status: response.status,
    });
  const next = credential(await response.json());
  if (
    !next.connectionId ||
    (record.connectionId && next.connectionId !== record.connectionId)
  )
    throw new Error("Chat device changed");
  return next;
}
