import { createTranscriptBuffer } from "../chat/transcript-buffer";
import { KaneoError, type KaneoClient, type RunRef } from "../kaneo/client";
import type { Redact } from "../redact";
import { createEventBuffer } from "./event-buffer";
import { reportStop } from "./report-stop";

const FIRST_HEARTBEAT_MS = 2_000;
const HEARTBEAT_MS = 30_000;
// Kaneo lets another runner claim a run 120 s after its last heartbeat.
// Stopping at 90 s leaves time to kill Hermes before that.
const LEASE_MS = 90_000;
const LEASE_CHECK_MS = 5_000;
const EVENT_INTERVAL_MS = 3_000;
// The longest a run's final request waits for the thread before it, so a
// thread Kaneo can't take never holds up the run's end.
const FINAL_FLUSH_MS = 30_000;

export type StopReason = "cancelled" | "timeout" | "lost";

function lostReason(error: unknown): string | null {
  if (!(error instanceof KaneoError)) return null;
  if (error.status === 401)
    return "HypeHub refused the runner token (replaced or revoked)";
  if (error.status === 404 || error.status === 409)
    return "the run is no longer this runner's";
  return null;
}

/**
 * Keeps a claimed run alive: heartbeats, batched progress, the chat thread
 * of a run that writes one, and one abort signal for cancellation from
 * Kaneo, the timeout, or a lost claim. A claim is lost when Kaneo refuses
 * the heartbeat, or when none has reached it for long enough that another
 * runner may take the run over. The thread is flushed before each of the
 * run's final requests, so it reaches Kaneo while the run is still going,
 * waiting 30 s at most.
 */
export function startRunSession(
  kaneo: KaneoClient,
  run: RunRef,
  options: {
    timeoutMs: number;
    redact: Redact;
    shutdown: AbortSignal;
    log: (message: string) => void;
  },
) {
  const controller = new AbortController();
  const deadline = Date.now() + options.timeoutMs;
  const transcript = createTranscriptBuffer(
    (entries) => kaneo.appendTranscript(run, entries),
    { redact: options.redact, log: options.log },
  );
  let stopReason: StopReason | null = null;
  const stop = (reason: StopReason, why?: string) => {
    if (stopReason) return;
    stopReason = reason;
    if (why) options.log(`Stopping run ${run.id}: ${why}`);
    // A lost run's thread is no longer this attempt's to write.
    if (reason === "lost") transcript.stop();
    controller.abort();
  };

  // On shutdown the run is left to its lease: another poll takes it over.
  const onShutdown = () => stop("lost");
  options.shutdown.addEventListener("abort", onShutdown, { once: true });

  // The claim started the lease.
  let lastBeat = Date.now();
  let beating = false;
  const beat = async () => {
    if (beating || stopReason) return;
    beating = true;
    try {
      const { cancelRequested } = await kaneo.heartbeat(run);
      lastBeat = Date.now();
      if (cancelRequested) stop("cancelled");
    } catch (error) {
      const why = lostReason(error);
      if (why) stop("lost", why);
    } finally {
      beating = false;
    }
  };
  const timers = [
    setTimeout(beat, FIRST_HEARTBEAT_MS),
    setInterval(beat, HEARTBEAT_MS),
    setInterval(() => {
      if (Date.now() - lastBeat >= LEASE_MS)
        stop("lost", `no heartbeat reached HypeHub for ${LEASE_MS / 1000}s`);
    }, LEASE_CHECK_MS),
    setTimeout(() => stop("timeout"), options.timeoutMs),
  ];
  for (const timer of timers) timer.unref();

  const events = createEventBuffer((batch) => kaneo.events(run, batch), {
    intervalMs: EVENT_INTERVAL_MS,
    redact: options.redact,
  });

  return {
    signal: controller.signal,
    events,
    transcript,
    // When the timeout stops the run, in epoch milliseconds.
    deadline,
    stopReason: () => stopReason,
    stop,
    /** Sends the thread so far before one of the run's final requests. */
    flushThread: () => transcript.flush(FINAL_FLUSH_MS),
    /**
     * Ends a stopped run as reportStop does, after the thread so far.
     * Returns false while the run is still going.
     */
    async reportStop(): Promise<boolean> {
      if (!stopReason) return false;
      await transcript.flush(FINAL_FLUSH_MS);
      return reportStop(kaneo, run, { stopReason: () => stopReason });
    },
    async end() {
      for (const timer of timers) clearTimeout(timer);
      options.shutdown.removeEventListener("abort", onShutdown);
      transcript.stop();
      await events.close();
    },
  };
}

export type RunSession = ReturnType<typeof startRunSession>;
