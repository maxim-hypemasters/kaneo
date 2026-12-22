import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { RunInbox } from "../kaneo/client";
import { waitForReply } from "./wait-for-reply";

afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;

function wait(
  inbox: RunInbox,
  options: { waitMs?: number; deadline?: number; signal?: AbortSignal } = {},
) {
  const read = vi.fn(async () => inbox);
  const write = vi.fn();
  const onCancel = vi.fn();
  let end: string | null = null;
  const waiting = waitForReply({
    waitMs: options.waitMs ?? 10 * MINUTE,
    deadline: options.deadline ?? Date.now() + 60 * MINUTE,
    inbox: read,
    write,
    signal: options.signal ?? new AbortController().signal,
    onCancel,
  }).then((result) => {
    end = result;
    return result;
  });
  return { waiting, read, write, onCancel, end: () => end };
}

const none: RunInbox = { queued: 0, cancelRequested: false };

describe("waitForReply", () => {
  it("writes when it gives up, then ends with the reply people send", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-07T12:00:00Z") });
    const { waiting, write, read } = wait({
      queued: 1,
      cancelRequested: false,
    });
    expect(write).toHaveBeenCalledExactlyOnceWith({
      kind: "system",
      body: "",
      system: { code: "waiting_reply", until: "2026-12-07T12:10:00.000Z" },
    });
    await vi.advanceTimersByTimeAsync(4500);
    expect(await waiting).toBe("reply");
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("times out at the end of the wait", async () => {
    vi.useFakeTimers();
    const { waiting, end } = wait(none);
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    expect(end()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(await waiting).toBe("timeout");
  });

  it("gives up by the run's deadline when that comes sooner", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-07T12:00:00Z") });
    const { waiting, write, end } = wait(none, {
      deadline: Date.now() + 2 * MINUTE,
    });
    expect(write.mock.calls[0]![0].system.until).toBe(
      "2026-12-07T12:02:00.000Z",
    );
    await vi.advanceTimersByTimeAsync(2 * MINUTE - 1);
    expect(end()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(await waiting).toBe("timeout");
  });

  it("writes nothing and waits for nothing when there is no time to wait", async () => {
    vi.useFakeTimers();
    const off = wait(none, { waitMs: 0 });
    expect(await off.waiting).toBe("timeout");
    expect(off.write).not.toHaveBeenCalled();
    const late = wait(none, { deadline: Date.now() });
    expect(await late.waiting).toBe("timeout");
    expect(late.write).not.toHaveBeenCalled();
    const stopping = new AbortController();
    stopping.abort();
    const stopped = wait(none, { signal: stopping.signal });
    expect(await stopped.waiting).toBe("stopped");
    expect(stopped.write).not.toHaveBeenCalled();
  });

  it("ends when the run stops, and stops polling", async () => {
    vi.useFakeTimers();
    const session = new AbortController();
    const { waiting, read } = wait(none, { signal: session.signal });
    await vi.advanceTimersByTimeAsync(3000);
    session.abort();
    expect(await waiting).toBe("stopped");
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("passes a cancel HypeHub asks for on, and ends", async () => {
    vi.useFakeTimers();
    const { waiting, onCancel } = wait({ queued: 0, cancelRequested: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await waiting).toBe("stopped");
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
