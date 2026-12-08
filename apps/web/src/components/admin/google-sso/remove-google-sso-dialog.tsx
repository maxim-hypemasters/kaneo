import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/settings/confirm-dialog";
import useDeleteGoogleSso from "@/hooks/mutations/admin/use-delete-google-sso";

type RemoveGoogleSsoDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function RemoveGoogleSsoDialog({
  open,
  onOpenChange,
}: RemoveGoogleSsoDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync, isPending } = useDeleteGoogleSso();

  const remove = async () => {
    try {
      await mutateAsync();
      onOpenChange(false);
    } catch {
      // The mutation toasts the failure; the dialog stays open to retry.
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("settings:adminAuthentication.remove.dialogTitle")}
      description={t("settings:adminAuthentication.remove.dialogDescription")}
      confirmLabel={t("settings:adminAuthentication.remove.confirm")}
      pendingLabel={t("settings:adminAuthentication.remove.removing")}
      pending={isPending}
      onConfirm={() => void remove()}
    />
  );
}
