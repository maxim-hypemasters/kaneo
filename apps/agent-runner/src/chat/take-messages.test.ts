import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { KaneoError, type TakenMessage } from "../kaneo/client";
import { takeMessages } from "./take-messages";

afterEach(() => vi.useRealTimers());

const RUN = { id: "r1", attempt: 1 };
const MESSAGES: TakenMessage[] = [{ id: "m1", author: "Ada", body: "Hi" }];

// Answers with the given failures in turn, then with the messages.
function kaneo(failures: Error[]) {
  return {
    takeMessages: vi.fn(async () => {
      const failure = failures.shift();
      if (failure) throw failure;
      return MESSAGES;
    }),
  };
}

describe("takeMessages", () => {
  it("retries network failures, 408, 429 and 5xx with backoff", async () => {
    vi.useFakeTimers();
    const client = kaneo([
      new TypeError("fetch failed"),
      new KaneoError(503, "{}"),
      new KaneoError(429, "{}"),
      new KaneoError(408, "{}"),
    ]);
    const taken = takeMessages(client, RUN, {
      deadline: Date.now() + 60 * 60_000,
      signal: new AbortController().signal,
    });
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);
    expect(client.takeMessages).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(7999);
    expect(client.takeMessages).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(await taken).toEqual(MESSAGES);
    expect(client.takeMessages).toHaveBeenCalledTimes(5);
  });

  it("gives up at once when HypeHub refuses the take", async () => {
    const client = kaneo([new KaneoError(409, "{}")]);
    await expect(
      takeMessages(client, RUN, {
        deadline: Date.now() + 60 * 60_000,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(client.takeMessages).toHaveBeenCalledTimes(1);
  });

  it("gives up when the next try would come after the deadline", async () => {
    vi.useFakeTimers();
    const client = kaneo([
      new KaneoError(500, "{}"),
      new KaneoError(500, "{}"),
      new KaneoError(500, "{}"),
    ]);
    const taken = takeMessages(client, RUN, {
      deadline: Date.now() + 2500,
      signal: new AbortController().signal,
    });
    const settled = expect(taken).rejects.toMatchObject({ status: 500 });
    await vi.advanceTimersByTimeAsync(1000);
    await settled;
    expect(client.takeMessages).toHaveBeenCalledTimes(2);
  });

  it("gives up when the run stops while it waits to try again", async () => {
    vi.useFakeTimers();
    const client = kaneo([new KaneoError(502, "{}")]);
    const controller = new AbortController();
    const taken = takeMessages(client, RUN, {
      deadline: Date.now() + 60 * 60_000,
      signal: controller.signal,
    });
    const settled = expect(taken).rejects.toMatchObject({ status: 502 });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await settled;
    expect(client.takeMessages).toHaveBeenCalledTimes(1);
  });
});
