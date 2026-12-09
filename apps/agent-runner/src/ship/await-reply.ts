import type { Conversation } from "../chat/converse";
import { waitForReply } from "../chat/wait-for-reply";
import type { KaneoClient, RunRef, TakenMessage } from "../kaneo/client";
import type { RunSession } from "../loop/run-session";

/**
 * Keeps a Ship whose Hermes asked questions open for a reply in the chat,
 * then takes it, so his session resumes with his work as he left it. Null
 * when no reply came in time, the run stopped, or it takes no more messages.
 * A take that finds nothing may mean a cancel came first, which stops the
 * run.
 */
export async function awaitReply(input: {
  kaneo: KaneoClient;
  run: RunRef;
  session: Pick<RunSession, "signal" | "stop" | "transcript">;
  conversation: Pick<Conversation, "taking" | "takeUntil" | "take">;
  waitMs: number;
}): Promise<TakenMessage[] | null> {
  const { kaneo, run, session, conversation } = input;
  if (!conversation.taking()) return null;
  const end = await waitForReply({
    waitMs: input.waitMs,
    deadline: conversation.takeUntil,
    inbox: () => kaneo.inbox(run),
    write: (draft) => session.transcript.push(draft),
    signal: session.signal,
    onCancel: () => session.stop("cancelled"),
  });
  if (end !== "reply") return null;
  // The questions and the wait come before the reply in the thread.
  await session.transcript.flush();
  const reply = await conversation.take();
  if (!reply.length) {
    // Kaneo hands out nothing once a cancel was asked for.
    const inbox = await kaneo.inbox(run).catch(() => null);
    if (inbox?.cancelRequested) session.stop("cancelled");
    return null;
  }
  session.transcript.push({
    kind: "system",
    body: "",
    system: { code: "resumed" },
  });
  return reply;
}
