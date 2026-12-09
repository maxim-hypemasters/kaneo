import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { KaneoError, type RunInbox } from "../kaneo/client";
import { startInboxPoller } from "./inbox-poller";

afterEach(() => vi.useRealTimers());

// Answers with the given inboxes in turn, the last one from then on.
function poller(answers: Array<RunInbox | Error>) {
  const inbox = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const onMessages = vi.fn();
  const onCancel = vi.fn();
  const polling = startInboxPoller({ inbox, onMessages, onCancel });
  return { polling, inbox, onMessages, onCancel };
}

const queued = (count: number): RunInbox => ({
  queued: count,
  cancelRequested: false,
});

describe("startInboxPoller", () => {
  it("polls every 3 s and signals waiting messages once, counted after a moment more", async () => {
    vi.useFakeTimers();
    const { inbox, onMessages } = poller([
      queued(0),
      queued(0),
      queued(1),
      queued(2),
    ]);
    await vi.advanceTimersByTimeAsync(2999);
    expect(inbox).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(inbox).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(inbox).toHaveBeenCalledTimes(3);
    expect(onMessages).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(onMessages).toHaveBeenCalledExactlyOnceWith(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(inbox).toHaveBeenCalledTimes(4);
    expect(onMessages).toHaveBeenCalledTimes(1);
  });

  it("polls again after resume, and signals new messages again", async () => {
    vi.useFakeTimers();
    const { polling, inbox, onMessages } = poller([queued(1)]);
    await vi.advanceTimersByTimeAsync(4500);
    expect(onMessages).toHaveBeenCalledTimes(1);
    polling.resume();
    await vi.advanceTimersByTimeAsync(4500);
    expect(onMessages).toHaveBeenCalledTimes(2);
    expect(inbox).toHaveBeenCalledTimes(4);
  });

  it("does nothing while paused, also with a poll it overtook", async () => {
    vi.useFakeTimers();
    let answer = (_inbox: RunInbox) => {};
    const inbox = vi.fn(
      () =>
        new Promise<RunInbox>((resolve) => {
          answer = resolve;
        }),
    );
    const onMessages = vi.fn();
    const polling = startInboxPoller({ inbox, onMessages, onCancel: vi.fn() });
    await vi.advanceTimersByTimeAsync(3000);
    polling.pause();
    answer(queued(1));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(inbox).toHaveBeenCalledTimes(1);
    expect(onMessages).not.toHaveBeenCalled();
    polling.resume();
    await vi.advanceTimersByTimeAsync(3000);
    expect(inbox).toHaveBeenCalledTimes(2);
    polling.stop();
    polling.resume();
    answer(queued(1));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(inbox).toHaveBeenCalledTimes(2);
    expect(onMessages).not.toHaveBeenCalled();
  });

  it("leaves messages waiting while it wants none, and still sees a cancel", async () => {
    vi.useFakeTimers();
    let wants = false;
    const answers: RunInbox[] = [queued(2), queued(2), queued(2)];
    const inbox = vi.fn(async () =>
      answers.length > 1 ? answers.shift()! : answers[0]!,
    );
    const onMessages = vi.fn();
    const onCancel = vi.fn();
    startInboxPoller({
      inbox,
      onMessages,
      onCancel,
      wantsMessages: () => wants,
    });
    await vi.advanceTimersByTimeAsync(6000);
    expect(inbox).toHaveBeenCalledTimes(2);
    expect(onMessages).not.toHaveBeenCalled();
    answers.splice(0, answers.length, { queued: 2, cancelRequested: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onMessages).not.toHaveBeenCalled();
    wants = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onMessages).not.toHaveBeenCalled();
  });

  it("signals a cancel once and stops", async () => {
    vi.useFakeTimers();
    const { inbox, onMessages, onCancel } = poller([
      queued(0),
      { queued: 1, cancelRequested: true },
    ]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(onCancel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(inbox).toHaveBeenCalledTimes(2);
    expect(onMessages).not.toHaveBeenCalled();
  });

  it("signals a cancel asked for while it gathered messages", async () => {
    vi.useFakeTimers();
    const { onMessages, onCancel } = poller([
      queued(1),
      { queued: 1, cancelRequested: true },
    ]);
    await vi.advanceTimersByTimeAsync(4500);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onMessages).not.toHaveBeenCalled();
  });

  it("goes on polling when the messages are gone after the moment", async () => {
    vi.useFakeTimers();
    const { inbox, onMessages } = poller([queued(1), queued(0)]);
    await vi.advanceTimersByTimeAsync(4500);
    expect(onMessages).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(inbox).toHaveBeenCalledTimes(3);
  });

  it("signals what it saw when the last look fails", async () => {
    vi.useFakeTimers();
    const { onMessages } = poller([queued(3), new TypeError("fetch failed")]);
    await vi.advanceTimersByTimeAsync(4500);
    expect(onMessages).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("polls through failures and stops when the run is no longer this attempt's", async () => {
    vi.useFakeTimers();
    const { inbox } = poller([
      new TypeError("fetch failed"),
      new KaneoError(503, "{}"),
      new KaneoError(409, "{}"),
    ]);
    await vi.advanceTimersByTimeAsync(9000);
    expect(inbox).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(inbox).toHaveBeenCalledTimes(3);
  });
});
