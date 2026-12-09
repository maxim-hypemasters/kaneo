import { KaneoError } from "./client";

/**
 * Whether a request Kaneo didn't take may succeed when sent again: Kaneo
 * couldn't be reached, or answered 408, 429 or 5xx.
 */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof KaneoError)) return true;
  return error.status === 408 || error.status === 429 || error.status >= 500;
}
