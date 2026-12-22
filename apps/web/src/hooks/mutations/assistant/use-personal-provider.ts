import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  changePersonalProvider,
  type PersonalProvider,
} from "@/fetchers/assistant/change-personal-provider";
import { assistantKeys } from "@/hooks/queries/assistant/assistant-keys";

export function usePersonalProvider(
  workspaceId: string,
  selected?: PersonalProvider,
) {
  const queryClient = useQueryClient();
  return useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (provider: PersonalProvider | null) => {
      const desktop = window.hypehubDesktop;
      if (!desktop) return changePersonalProvider(workspaceId, provider);
      if (!provider) {
        await changePersonalProvider(workspaceId, null);
        if (selected && !(await desktop.disconnect(workspaceId, selected)))
          throw new Error("signOut");
        return null;
      }
      // The server replaces the previous connection when issuing a code.
      // Keep it intact during sign-in and if the user cancels.
      const login = await desktop.prepare(workspaceId, provider);
      if (login === "cancelled") return null;
      if (login !== "ready") throw new Error("signIn");
      try {
        const pairing = await changePersonalProvider(workspaceId, provider);
        if (!pairing || !(await desktop.attach(workspaceId, pairing.code)))
          throw new Error("pair");
        return null;
      } finally {
        desktop.cancel();
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: assistantKeys.status(workspaceId),
      }),
  });
}
