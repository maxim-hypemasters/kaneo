import { setTimeout as wait } from "node:timers/promises";
import { exchange, handleCall } from "../../web/public/hypehub-chat.mjs";
import { renew } from "./renewal.mjs";

// Refresh between jobs with time for a full turn to finish on the old token.
const RENEW_BEFORE_MS = 10 * 60_000;

export async function serve(
  record,
  runtime,
  signal,
  { sessionFetch, save, sleep = wait },
) {
  const send = (body) => exchange(record.url, record.token, body, signal);
  let backoff = 1000;
  while (!signal.aborted) {
    const renewing = record.expires - Date.now() <= RENEW_BEFORE_MS;
    try {
      if (renewing) {
        const next = await renew(record, sessionFetch, signal);
        if (signal.aborted) return;
        Object.assign(record, next);
        await save();
      }
      const job = await send({ action: "poll" });
      backoff = 1000;
      if (job.callId && typeof job.prompt === "string") {
        await handleCall(send, record.provider, job, signal, runtime);
      } else {
        await sleep(2000, undefined, { signal });
      }
    } catch (error) {
      // The laptop can sleep with a poll in flight and wake after expiry.
      if (!renewing && error.status === 401 && Date.now() >= record.expires)
        continue;
      if (signal.aborted || [400, 401, 403, 404, 409].includes(error.status))
        return;
      // Sleeping laptops and short outages should not invalidate a pairing.
      await sleep(backoff, undefined, { signal }).catch(() => {});
      backoff = Math.min(30_000, backoff * 2);
    }
  }
}
