import type { KaneoClient, RunRef, TakenMessage } from "../kaneo/client";
import { isRetryable } from "../kaneo/retryable";

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

/**
 * Takes the messages waiting for a run, retrying with backoff while Kaneo
 * can't be reached or answers 408, 429 or 5xx, until the deadline or the
 * run stops. Kaneo hands a message out once, so a take whose answer was
 * lost on the way loses its messages for this run; they stay in the thread.
 */
export async function takeMessages(
  kaneo: Pick<KaneoClient, "takeMessages">,
  run: RunRef,
  options: { deadline: number; signal: AbortSignal },
): Promise<TakenMessage[]> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await kaneo.takeMessages(run);
    } catch (error) {
      const wait = Math.min(FIRST_RETRY_MS * 2 ** attempt, MAX_RETRY_MS);
      if (
        !isRetryable(error) ||
        options.signal.aborted ||
        Date.now() + wait >= options.deadline
      )
        throw error;
      await pause(wait, options.signal);
      if (options.signal.aborted) throw error;
    }
  }
}
