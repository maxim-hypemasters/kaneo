import { useQuery, useQueryClient } from "@tanstack/react-query";
import getTaskAgentChat, {
  type TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";
import { HttpError } from "@/lib/http-error";
import { agentKeys } from "./agent-keys";
import { mergeNewerChatPage } from "./merge-chat-page";

// Socket messages bring new lines at once. While a run works this also
// covers a missed message, and API instances that share no Redis.
const CHAT_POLL_MS = 15_000;

type Options = {
  /** Only an open thread fetches. */
  open: boolean;
  /** A run that writes to the thread is queued or running. */
  runActive: boolean;
};

/**
 * The task's chat thread. A fetch asks only for the entries after the
 * newest cached one, or for the latest page when none is cached, and merges
 * them into the cache as it is when they arrive, so a page that Show
 * earlier added meanwhile stays.
 */
export function useTaskAgentChat(taskId: string, { open, runActive }: Options) {
  const queryClient = useQueryClient();
  const queryKey = agentKeys.chat(taskId);
  const cached = () => queryClient.getQueryData<TaskAgentChat>(queryKey);

  return useQuery({
    queryKey,
    // The signal stops a fetch nobody waits for any more; a socket message
    // never cancels one on its way.
    queryFn: async ({ signal }) => {
      const after = cached()?.entries.at(-1)?.id;
      const page = await getTaskAgentChat(taskId, { after }, signal);
      return mergeNewerChatPage(cached(), page, after);
    },
    enabled: open && Boolean(taskId),
    // Socket messages only mark a closed thread invalid, so opening it
    // always fetches what came since.
    refetchOnMount: "always",
    refetchInterval: runActive ? CHAT_POLL_MS : false,
    // Features (400) and an instance with the agent turned off (404) answer
    // with errors that retrying cannot fix.
    retry: (failureCount, error) =>
      !(error instanceof HttpError && error.status < 500) && failureCount < 2,
  });
}
