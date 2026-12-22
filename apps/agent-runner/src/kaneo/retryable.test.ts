import { describe, expect, it } from "vite-plus/test";
import { KaneoError } from "./client";
import { isRetryable } from "./retryable";

describe("isRetryable", () => {
  it("retries what may pass later: no answer, 408, 429 and 5xx", () => {
    expect(isRetryable(new TypeError("fetch failed"))).toBe(true);
    for (const status of [408, 429, 500, 502, 503])
      expect(isRetryable(new KaneoError(status, "{}"))).toBe(true);
  });

  it("gives up on HypeHub's other refusals", () => {
    for (const status of [400, 401, 404, 409, 413])
      expect(isRetryable(new KaneoError(status, "{}"))).toBe(false);
  });
});
