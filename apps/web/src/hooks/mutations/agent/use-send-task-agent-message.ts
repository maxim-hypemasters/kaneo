import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TaskAgentChat } from "@/fetchers/agent/get-task-agent-chat";
import sendTaskAgentMessage, {
  type SendChatMessageInput,
} from "@/fetchers/agent/send-task-agent-message";
import { agentKeys } from "@/hooks/queries/agent/agent-keys";
import { invalidateTaskStatusChange } from "@/lib/invalidate-task-status-change";
import { withSentMessage } from "./with-sent-message";

/** The text, the id the client chose for the message, and the undelivered
 * message it sends again, if any. */
export type SendChatVariables = SendChatMessageInput;

type ChatTask = { taskId: string; projectId: string };

/**
 * Sends Hermes a message. On its way it renders from the pending mutation
 * (useChatSendsInFlight), which stays pending until the refetched thread
 * lists the message. Once the API accepted it, it joins the cached thread
 * before that refresh, so it never disappears, also when the refresh
 * fails; nothing is rolled back. The caller handles errors: it restores
 * the draft and says why.
 */
export function useSendTaskAgentMessage({ taskId, projectId }: ChatTask) {
  const queryClient = useQueryClient();
  const refreshAgent = () =>
    queryClient.invalidateQueries({ queryKey: agentKeys.task(taskId) });
  const refreshThread = () =>
    queryClient.invalidateQueries({ queryKey: agentKeys.chat(taskId) });

  return useMutation({
    // Read by useChatSendsInFlight.
    mutationKey: agentKeys.chatSend(taskId),
    mutationFn: (variables: SendChatVariables) =>
      sendTaskAgentMessage(taskId, variables),
    onSuccess: async ({ message, mode }, { retryOf }) => {
      queryClient.setQueryData<TaskAgentChat>(
        agentKeys.chat(taskId),
        (thread) => thread && withSentMessage(thread, message, retryOf),
      );
      void refreshAgent();
      // A follow-up moves the task out of To Do, as Ship does.
      if (mode === "follow_up") {
        invalidateTaskStatusChange(queryClient, { id: taskId, projectId });
      }
      await refreshThread();
    },
    // A refusal means the window shows outdated state, such as no blockers.
    onError: () => {
      void refreshAgent();
      void refreshThread();
    },
  });
}
