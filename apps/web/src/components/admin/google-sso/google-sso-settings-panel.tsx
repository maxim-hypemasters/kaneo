import { useTranslation } from "react-i18next";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsPage } from "@/components/settings/settings-page";
import { SettingsRowsSkeleton } from "@/components/settings/settings-rows-skeleton";
import useGetConfig from "@/hooks/queries/config/use-get-config";
import useGoogleSso from "@/hooks/queries/admin/use-google-sso";
import { GoogleSsoForm } from "./google-sso-form";
import { GoogleSsoRemoveSection } from "./google-sso-remove-section";

export function GoogleSsoSettingsPanel() {
  const { t } = useTranslation();
  const { data: config } = useGetConfig();
  const settingsQuery = useGoogleSso();

  const renderBody = () => {
    if (settingsQuery.isPending) {
      return (
        <SettingsCard>
          <SettingsRowsSkeleton rows={4} withDescription />
        </SettingsCard>
      );
    }
    if (settingsQuery.isError) {
      return (
        <SettingsCard>
          <p
            role="alert"
            className="px-4 py-3.5 text-destructive-foreground text-sm"
          >
            {t("settings:adminAuthentication.loadError")}
          </p>
        </SettingsCard>
      );
    }

    const settings = settingsQuery.data;
    return (
      <>
        {/* Saving for the first time or removing everything starts the form over. */}
        <GoogleSsoForm
          key={settings.saved ? "saved" : "unsaved"}
          settings={settings}
          registrationDisabled={config?.disableRegistration === true}
        />
        {settings.saved ? <GoogleSsoRemoveSection /> : null}
      </>
    );
  };

  return (
    <SettingsPage
      title={t("settings:adminAuthentication.title")}
      description={t("settings:adminAuthentication.subtitle")}
    >
      {renderBody()}
    </SettingsPage>
  );
}
