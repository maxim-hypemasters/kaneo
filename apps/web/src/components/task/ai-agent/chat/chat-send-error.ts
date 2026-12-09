import { HttpError } from "@/lib/http-error";
import { chatBlockerKey, isChatBlocker } from "./chat-blocker-key";

/**
 * What the toast says when a message didn't go: Hermes refused it, with the
 * first blocker the refusal lists; too many messages wait already; or it
 * failed on the way, which sending again may fix.
 */
export function chatSendError(error: unknown): {
  key: string;
  descriptionKey: string | null;
} {
  if (error instanceof HttpError && error.code === "AI_AGENT_CHAT_BLOCKED") {
    const blocker = error.issues
      ?.map((issue) => issue.message)
      .find(isChatBlocker);
    return {
      key: "tasks:aiAgent.chat.errors.blocked",
      descriptionKey: blocker ? chatBlockerKey(blocker) : null,
    };
  }
  if (error instanceof HttpError && error.code === "AI_AGENT_CHAT_QUEUE_FULL")
    return { key: "tasks:aiAgent.chat.errors.queueFull", descriptionKey: null };
  return { key: "tasks:aiAgent.chat.errors.send", descriptionKey: null };
}
