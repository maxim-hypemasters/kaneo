import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { deleteGoogleSso } from "@/fetchers/admin/delete-google-sso";
import { GOOGLE_SSO_QUERY_KEY } from "@/hooks/queries/admin/use-google-sso";
import { toast } from "@/lib/toast";

function useDeleteGoogleSso() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteGoogleSso,
    onSuccess: (settings) => {
      queryClient.setQueryData(GOOGLE_SSO_QUERY_KEY, settings);
      void queryClient.invalidateQueries({ queryKey: ["config"] });
      toast.success(t("settings:adminAuthentication.toast.removed"));
    },
    onError: () => {
      toast.error(t("settings:adminAuthentication.toast.removeFailed"));
    },
  });
}

export default useDeleteGoogleSso;
