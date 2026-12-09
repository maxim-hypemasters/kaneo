import { useMutation, useQueryClient } from "@tanstack/react-query";
import getTaskAgentChat, {
  type TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";
import { agentKeys } from "./agent-keys";
import { mergeEarlierChatPage } from "./merge-chat-page";

/**
 * Show earlier: fetches the page before the oldest cached entry and adds it
 * to the thread as it is when the page arrives. A mutation only for its
 * pending and error state; it writes nothing on the server.
 */
export function useLoadEarlierTaskAgentChat(taskId: string) {
  const queryClient = useQueryClient();
  const queryKey = agentKeys.chat(taskId);

  return useMutation({
    mutationFn: async () => {
      const before =
        queryClient.getQueryData<TaskAgentChat>(queryKey)?.entries[0]?.id;
      if (before === undefined) return;
      const page = await getTaskAgentChat(taskId, { before });
      queryClient.setQueryData<TaskAgentChat>(
        queryKey,
        (thread) => thread && mergeEarlierChatPage(thread, page, before),
      );
    },
  });
}
