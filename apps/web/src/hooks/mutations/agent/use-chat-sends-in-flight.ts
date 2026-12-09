import { useMutationState } from "@tanstack/react-query";
import { agentKeys } from "@/hooks/queries/agent/agent-keys";
import type { SendChatVariables } from "./use-send-task-agent-message";

/**
 * Messages on their way to Hermes on this task, oldest first, from any view
 * of its chat: a thread opened again while one is on its way still shows it
 * as "Sending…". A message leaves once the thread lists it or the send
 * fails.
 */
export function useChatSendsInFlight(taskId: string): SendChatVariables[] {
  return useMutationState({
    filters: { mutationKey: agentKeys.chatSend(taskId), status: "pending" },
    select: (mutation) => mutation.state.variables as SendChatVariables,
  });
}
