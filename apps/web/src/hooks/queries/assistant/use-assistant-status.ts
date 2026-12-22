import { useQuery } from "@tanstack/react-query";
import getAssistantStatus from "@/fetchers/assistant/get-assistant-status";
import { assistantKeys } from "./assistant-keys";

// The signed-in member’s selected provider in this workspace.
export function useAssistantStatus(
  workspaceId: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: assistantKeys.status(workspaceId ?? ""),
    queryFn: () => getAssistantStatus(workspaceId ?? ""),
    enabled: enabled && Boolean(workspaceId),
    staleTime: 60_000,
    refetchInterval: (query) => {
      const state = query.state.data?.personal?.state;
      if (state === "pairing") return 2000;
      // Desktop can renew a worker while the app wakes from sleep.
      if (state === "expired" && window.hypehubDesktop) return 10_000;
      return state === "online" || state === "offline" ? 10_000 : false;
    },
  });
}
