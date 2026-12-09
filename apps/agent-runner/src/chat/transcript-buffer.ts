import type { TranscriptDraft, TranscriptEntry } from "../kaneo/client";
import { isRetryable } from "../kaneo/retryable";
import type { Redact } from "../redact";

const MAX_BATCH = 100;
// Kaneo's limits for an entry's body.
const MAX_MESSAGE = 8000;
const MAX_LINE = 2000;
// What arrives meanwhile goes in the same request.
const GATHER_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
// Failing this long is not a blip; a run's final requests can't wait forever.
const GIVE_UP_MS = 5 * 60_000;
// Lines that set where the run stands, which Kaneo reads past the run's
// thread limit too: they decide what a message sent now does.
const PHASE_CODES: ReadonlySet<string> = new Set([
  "waiting_reply",
  "finishing",
  "resumed",
]);

const isPhaseLine = (entry: TranscriptDraft) =>
  entry.kind === "system" && PHASE_CODES.has(entry.system.code);

// Why Kaneo will never take this attempt's entries; null when a retry may.
const refusal = (error: unknown) =>
  isRetryable(error) ? null : (error as Error).message;

// PostgreSQL can't store the NUL character, so Kaneo can't take an entry
// that holds one; a failed tool's binary output can.
function withoutNul(value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll("\u0000", "");
  if (Array.isArray(value)) return value.map(withoutNul);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, withoutNul(item)]),
    );
  return value;
}

/**
 * Numbers a run attempt's thread entries from 0 and posts them in order, in
 * batches. A failed post is retried with backoff, so entries are neither
 * lost nor reordered by a blip. It stops for good when Kaneo refuses them
 * (a 4xx but 408 and 429, as when the attempt is no longer the run's), after
 * 5 minutes of failures, or on stop(), as when the claim is lost. Once the
 * run reached its thread limit, it posts only the phase lines. Entries lose
 * any NUL character, and bodies are redacted and cut to Kaneo's limits, as
 * they are queued.
 */
export function createTranscriptBuffer(
  send: (entries: TranscriptEntry[]) => Promise<{ capped: boolean }>,
  options: {
    redact: Redact;
    log?: (message: string) => void;
    gatherMs?: number;
  },
) {
  const gatherMs = options.gatherMs ?? GATHER_MS;
  let queue: TranscriptEntry[] = [];
  let seq = 0;
  let stopped = false;
  let capped = false;
  let draining = false;
  let failures = 0;
  let failingSince: number | null = null;
  let wake: (() => void) | null = null;
  const waiters: Array<() => void> = [];

  const settle = () => {
    if (queue.length && !stopped) return;
    for (const resolve of waiters.splice(0)) resolve();
  };
  // A pause flush() and stop() cut short.
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        wake = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      wake = done;
    });

  const stop = (why?: string) => {
    if (stopped) return;
    stopped = true;
    queue = [];
    if (why) options.log?.(`Stopped writing the run's chat thread: ${why}`);
    wake?.();
    settle();
  };

  async function drain() {
    draining = true;
    try {
      while (queue.length && !stopped) {
        if (failures)
          await pause(Math.min(1000 * 2 ** (failures - 1), MAX_BACKOFF_MS));
        else if (!waiters.length) await pause(gatherMs);
        if (!queue.length || stopped) break;
        const batch = queue.slice(0, MAX_BATCH);
        try {
          const sent = await send(batch);
          queue.splice(0, batch.length);
          failures = 0;
          failingSince = null;
          if (sent.capped && !capped) {
            capped = true;
            queue = queue.filter(isPhaseLine);
            options.log?.(
              "The run reached its thread limit; only its phase lines are posted now",
            );
          }
        } catch (error) {
          const why = refusal(error);
          failures += 1;
          failingSince ??= Date.now();
          if (why) stop(why);
          else if (Date.now() - failingSince >= GIVE_UP_MS)
            stop(`posting failed for 5 minutes: ${(error as Error).message}`);
        }
      }
    } finally {
      draining = false;
      settle();
    }
  }

  return {
    /** Queues entries in order; ignored once the buffer stopped. */
    push(...drafts: TranscriptDraft[]) {
      if (stopped) return;
      for (const entry of drafts) {
        if (capped && !isPhaseLine(entry)) continue;
        // Before redaction, so a NUL can't split a secret out of its match.
        const draft = withoutNul(entry) as TranscriptDraft;
        const body = options
          .redact(draft.body ?? "")
          .slice(0, draft.kind === "hermes" ? MAX_MESSAGE : MAX_LINE);
        if (!body.trim() && draft.kind !== "system") continue;
        queue.push({ ...draft, body, seq: seq++ });
      }
      if (queue.length && !draining) void drain();
    },
    /**
     * Sends what is queued now; resolves once it is sent or the buffer
     * stopped, or after maxWaitMs when given, the entries still on their way.
     */
    flush(maxWaitMs?: number): Promise<void> {
      if (!queue.length || stopped) return Promise.resolve();
      const sent = new Promise<void>((resolve) => waiters.push(resolve));
      wake?.();
      if (maxWaitMs === undefined) return sent;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, maxWaitMs);
      });
      return Promise.race([sent, late]).finally(() => clearTimeout(timer));
    },
    stop: () => stop(),
    stopped: () => stopped,
  };
}

export type TranscriptBuffer = ReturnType<typeof createTranscriptBuffer>;
