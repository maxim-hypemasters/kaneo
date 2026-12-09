import type { RunInbox, TranscriptDraft } from "../kaneo/client";
import { startInboxPoller } from "./inbox-poller";

// reply: a message waits, to take and resume with; timeout: none came in
// time; stopped: the run session stopped, or Kaneo asked to cancel.
export type ReplyWait = "reply" | "timeout" | "stopped";

/**
 * After Hermes asked questions, keeps the run open for a reply in the chat:
 * writes waiting_reply with the time it gives up, then waits for a message,
 * for that time (waitMs from now, or the deadline if sooner) or for the
 * run to stop. A cancel Kaneo asks for goes to onCancel. With no time to
 * wait, it writes nothing. The run session's heartbeat keeps the claim
 * meanwhile.
 */
export function waitForReply(input: {
  waitMs: number;
  // When a reply comes too late to work on, in epoch milliseconds.
  deadline: number;
  inbox: () => Promise<RunInbox>;
  write: (draft: TranscriptDraft) => void;
  signal: AbortSignal;
  onCancel: () => void;
}): Promise<ReplyWait> {
  if (input.signal.aborted) return Promise.resolve("stopped");
  const until = Math.min(Date.now() + input.waitMs, input.deadline);
  if (input.waitMs <= 0 || until <= Date.now())
    return Promise.resolve("timeout");
  input.write({
    kind: "system",
    body: "",
    system: { code: "waiting_reply", until: new Date(until).toISOString() },
  });

  return new Promise((resolve) => {
    const finish = (end: ReplyWait) => {
      clearTimeout(timer);
      poller.stop();
      input.signal.removeEventListener("abort", stopped);
      resolve(end);
    };
    const stopped = () => finish("stopped");
    // Not unref'd: while Hermes is idle, it may be what keeps the runner up.
    const timer = setTimeout(() => finish("timeout"), until - Date.now());
    const poller = startInboxPoller({
      inbox: input.inbox,
      onMessages: () => finish("reply"),
      onCancel: () => {
        input.onCancel();
        finish("stopped");
      },
    });
    input.signal.addEventListener("abort", stopped, { once: true });
  });
}
