import type {
  ChatMessage,
  TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";

/**
 * The cached thread with a message the API just accepted, so it shows even
 * when the refresh after it fails. A message the thread lists already stays
 * as listed, since the list may be newer; the message it sent again leaves,
 * as the API hides it.
 */
export function withSentMessage(
  thread: TaskAgentChat,
  message: ChatMessage,
  retryOf?: string,
): TaskAgentChat {
  const messages = thread.messages.filter((listed) => listed.id !== retryOf);
  return {
    ...thread,
    messages: messages.some((listed) => listed.id === message.id)
      ? messages
      : [...messages, message],
  };
}
