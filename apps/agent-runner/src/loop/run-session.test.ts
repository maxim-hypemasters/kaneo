import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { KaneoError } from "../kaneo/client";
import { fakeKaneo } from "../test-support/fixtures";
import { startRunSession } from "./run-session";

afterEach(() => vi.useRealTimers());

function session(heartbeat: () => Promise<{ cancelRequested: boolean }>) {
  const kaneo = fakeKaneo();
  const calls: unknown[] = [];
  kaneo.client.heartbeat = async (ref) => {
    calls.push(ref);
    return heartbeat();
  };
  const run = startRunSession(
    kaneo.client,
    { id: "run-1", attempt: 3 },
    {
      timeoutMs: 60 * 60_000,
      redact: (text) => text,
      shutdown: new AbortController().signal,
      log: () => {},
    },
  );
  return { run, calls };
}

describe("startRunSession", () => {
  it("heartbeats soon after the claim, naming its attempt", async () => {
    vi.useFakeTimers();
    const { run, calls } = session(async () => ({ cancelRequested: false }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(calls).toEqual([{ id: "run-1", attempt: 3 }]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run.stopReason()).toBeNull();
    await run.end();
  });

  it("stops as lost when HypeHub refuses the token or the attempt", async () => {
    vi.useFakeTimers();
    for (const status of [401, 404, 409]) {
      const { run } = session(async () => {
        throw new KaneoError(status, "{}");
      });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(run.stopReason()).toBe("lost");
      expect(run.signal.aborted).toBe(true);
      await run.end();
    }
  });

  it("stops as lost when no heartbeat reached HypeHub for 90 seconds", async () => {
    vi.useFakeTimers();
    const { run } = session(async () => {
      throw new Error("fetch failed");
    });
    await vi.advanceTimersByTimeAsync(85_000);
    expect(run.stopReason()).toBeNull();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run.stopReason()).toBe("lost");
    await run.end();
  });

  it("stops as cancelled when HypeHub asks", async () => {
    vi.useFakeTimers();
    const { run } = session(async () => ({ cancelRequested: true }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(run.stopReason()).toBe("cancelled");
    await run.end();
  });

  it("stops when asked, as through the chat inbox, and keeps the first reason", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const { run } = session(async () => ({ cancelRequested: false }));
    expect(run.deadline).toBe(1_000_000 + 60 * 60_000);
    run.stop("cancelled");
    run.stop("timeout");
    expect(run.stopReason()).toBe("cancelled");
    expect(run.signal.aborted).toBe(true);
    await run.end();
  });

  it("posts the thread so far before it reports a stop", async () => {
    vi.useFakeTimers();
    const kaneo = fakeKaneo();
    const run = startRunSession(
      kaneo.client,
      { id: "run-1", attempt: 1 },
      {
        timeoutMs: 60 * 60_000,
        redact: (text) => text,
        shutdown: new AbortController().signal,
        log: () => {},
      },
    );
    expect(await run.reportStop()).toBe(false);
    run.transcript.push({ kind: "hermes", body: "Half done." });
    run.stop("cancelled");
    expect(await run.reportStop()).toBe(true);
    expect(kaneo.calls.map(([name]) => name)).toEqual([
      "appendTranscript",
      "fail",
    ]);
    await run.end();
  });

  it("reports a stop after 30 s though HypeHub never takes the thread", async () => {
    vi.useFakeTimers();
    const kaneo = fakeKaneo();
    kaneo.client.appendTranscript = async () => {
      throw new KaneoError(500, "{}");
    };
    const run = startRunSession(
      kaneo.client,
      { id: "run-1", attempt: 1 },
      {
        timeoutMs: 60 * 60_000,
        redact: (text) => text,
        shutdown: new AbortController().signal,
        log: () => {},
      },
    );
    run.transcript.push({ kind: "hermes", body: "Half done." });
    run.stop("cancelled");
    let reported = false;
    void run.reportStop().then(() => {
      reported = true;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(reported).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(reported).toBe(true);
    expect(kaneo.calls.map(([name]) => name)).toEqual(["fail"]);
    let flushed = false;
    run.transcript.push({ kind: "hermes", body: "More." });
    void run.flushThread().then(() => {
      flushed = true;
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(flushed).toBe(true);
    await run.end();
  });

  it("stops writing the thread of a lost run", async () => {
    vi.useFakeTimers();
    const kaneo = fakeKaneo();
    const shutdown = new AbortController();
    const run = startRunSession(
      kaneo.client,
      { id: "run-1", attempt: 1 },
      {
        timeoutMs: 60 * 60_000,
        redact: (text) => text,
        shutdown: shutdown.signal,
        log: () => {},
      },
    );
    run.transcript.push({ kind: "hermes", body: "Half done." });
    shutdown.abort();
    expect(run.stopReason()).toBe("lost");
    expect(await run.reportStop()).toBe(true);
    expect(kaneo.calls).toEqual([]);
    await run.end();
  });
});
