import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRoundIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  type SaveGoogleSsoInput,
  saveGoogleSso,
} from "@/fetchers/admin/save-google-sso";
import { GOOGLE_SSO_QUERY_KEY } from "@/hooks/queries/admin/use-google-sso";
import { toast } from "@/lib/toast";

// Errors are not toasted: the form shows them next to the field they concern.
function useSaveGoogleSso() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: SaveGoogleSsoInput) => saveGoogleSso(data),
    onSuccess: (settings) => {
      queryClient.setQueryData(GOOGLE_SSO_QUERY_KEY, settings);
      // The sign-in page reads hasGoogleSignIn from the config.
      void queryClient.invalidateQueries({ queryKey: ["config"] });
      toast.success(t("settings:adminAuthentication.toast.saved"), {
        icon: KeyRoundIcon,
      });
    },
  });
}

export default useSaveGoogleSso;
