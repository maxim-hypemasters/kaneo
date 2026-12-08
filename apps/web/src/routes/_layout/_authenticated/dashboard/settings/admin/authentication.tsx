import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { GoogleSsoSettingsPanel } from "@/components/admin/google-sso/google-sso-settings-panel";
import PageTitle from "@/components/page-title";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/admin/authentication",
)({
  component: RouteComponent,
});

function RouteComponent() {
  const { t } = useTranslation();

  return (
    <>
      <PageTitle title={t("settings:adminAuthentication.title")} />
      <GoogleSsoSettingsPanel />
    </>
  );
}
