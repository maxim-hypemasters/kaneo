// Hermes's explanation of an abnormal ending ("explainer.no_reply_prefix"
// in its English locale, which the runner pins, as it keeps the explainer
// on): a paragraph of its own, alone or after the fragment of a stream that
// broke off.
const NO_REPLY = /(^|\n\n)⚠️ No reply: (.*)/;

// Hermes's placeholder for a reply that never came, alone or before its
// file-edit footer.
const EMPTY_REPLY = /^\(empty\)(\n|$)/;

/** Hermes's explanation of why the model gave no reply, if the text has one. */
export function noReplyExplanation(text: string): string | null {
  return NO_REPLY.exec(text)?.[2] ?? null;
}

/**
 * Whether a completed turn ended on the model's own reply. `hermes chat`
 * also completes a turn the model gave no reply to, with text of its own:
 * its "No reply" explanation, its "(empty)" placeholder, or a notice. The
 * model's reply is text it streamed, though not always the last: more of the
 * session may follow it, and after a replay gap Hermes repaints it behind a
 * notice. So the reply's first line must be somewhere in what the model
 * streamed. Hermes may add a footer after the reply.
 */
export function isModelReply(text: string, streamed: string): boolean {
  const reply = text.trim();
  if (!reply || EMPTY_REPLY.test(reply) || NO_REPLY.test(reply)) return false;
  return streamed.includes(reply.split("\n", 1)[0]!.trim());
}
