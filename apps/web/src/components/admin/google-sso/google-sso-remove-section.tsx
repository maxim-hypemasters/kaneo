import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsRow } from "@/components/settings/settings-row";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { RemoveGoogleSsoDialog } from "./remove-google-sso-dialog";

export function GoogleSsoRemoveSection() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <SettingsSection
      title={t("settings:adminAuthentication.remove.sectionTitle")}
    >
      <SettingsCard tone="danger">
        <SettingsRow
          stack
          title={t("settings:adminAuthentication.remove.title")}
          description={t("settings:adminAuthentication.remove.description")}
        >
          <Button
            type="button"
            variant="destructive-outline"
            size="sm"
            onClick={() => setOpen(true)}
          >
            {t("settings:adminAuthentication.remove.button")}
          </Button>
        </SettingsRow>
      </SettingsCard>
      <RemoveGoogleSsoDialog open={open} onOpenChange={setOpen} />
    </SettingsSection>
  );
}
