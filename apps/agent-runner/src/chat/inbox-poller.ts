import { KaneoError, type RunInbox } from "../kaneo/client";

const POLL_MS = 3000;
// Messages sent in quick succession are read together.
const GATHER_MS = 1500;
// Kaneo no longer gives the run to this attempt.
const LOST = [401, 404, 409];

export type InboxPoller = {
  /** No polls until resume(). */
  pause(): void;
  /** Polls again, and may signal messages again. */
  resume(): void;
  stop(): void;
};

/**
 * Polls a chat run's inbox while Hermes works. When messages wait, it waits
 * a moment more so quick ones go together, looks once more to count them,
 * signals them once and pauses until resume(). While wantsMessages says
 * no, it leaves messages waiting and polls on for a cancel. It signals a
 * cancel once and stops. A run Kaneo no longer gives this attempt ends the
 * polling (the session's heartbeat reports why); other failures wait for the
 * next poll.
 */
export function startInboxPoller(input: {
  inbox: () => Promise<RunInbox>;
  onMessages: (queued: number) => void;
  onCancel: () => void;
  wantsMessages?: () => boolean;
  pollMs?: number;
  gatherMs?: number;
}): InboxPoller {
  const pollMs = input.pollMs ?? POLL_MS;
  const gatherMs = input.gatherMs ?? GATHER_MS;
  const wanted = (queued: number) =>
    queued > 0 && (input.wantsMessages?.() ?? true);
  let state: "polling" | "paused" | "stopped" = "polling";
  // Bumped by pause, resume and stop, so a poll they overtook does nothing.
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const later = (ms: number, then: () => Promise<void>) => {
    const current = generation;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (current === generation) void then();
    }, ms);
  };
  const halt = (next: "paused" | "stopped") => {
    state = next;
    generation += 1;
    clearTimeout(timer);
  };
  const cancel = () => {
    halt("stopped");
    input.onCancel();
  };

  const poll = async () => {
    const current = generation;
    let inbox: RunInbox;
    try {
      inbox = await input.inbox();
    } catch (error) {
      if (current !== generation) return;
      if (error instanceof KaneoError && LOST.includes(error.status))
        halt("stopped");
      else later(pollMs, poll);
      return;
    }
    if (current !== generation) return;
    if (inbox.cancelRequested) cancel();
    else if (wanted(inbox.queued)) later(gatherMs, () => gather(inbox.queued));
    else later(pollMs, poll);
  };

  // A last look after the gathering wait counts what arrived meanwhile.
  const gather = async (queued: number) => {
    const current = generation;
    const inbox = await input
      .inbox()
      .catch((): RunInbox => ({ queued, cancelRequested: false }));
    if (current !== generation) return;
    if (inbox.cancelRequested) cancel();
    else if (!wanted(inbox.queued)) later(pollMs, poll);
    else {
      halt("paused");
      input.onMessages(inbox.queued);
    }
  };

  later(pollMs, poll);
  return {
    pause() {
      if (state === "polling") halt("paused");
    },
    resume() {
      if (state !== "paused") return;
      state = "polling";
      generation += 1;
      later(pollMs, poll);
    },
    stop: () => halt("stopped"),
  };
}
