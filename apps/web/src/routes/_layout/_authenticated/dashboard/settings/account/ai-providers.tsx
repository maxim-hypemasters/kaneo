import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import PageTitle from "@/components/page-title";
import { PersonalAssistantSettings } from "@/components/settings/personal-assistant/personal-assistant-settings";
import { SettingsPage } from "@/components/settings/settings-page";
import { SettingsRowsSkeleton } from "@/components/settings/settings-rows-skeleton";
import useGetConfig from "@/hooks/queries/config/use-get-config";
import useActiveWorkspace from "@/hooks/queries/workspace/use-active-workspace";

export const Route = createFileRoute(
  "/_layout/_authenticated/dashboard/settings/account/ai-providers",
)({ component: RouteComponent });

function RouteComponent() {
  const { t } = useTranslation();
  const { data: workspace, isError } = useActiveWorkspace();
  const config = useGetConfig();
  const title = t("settings:personalAssistant.title");
  return (
    <>
      <PageTitle title={title} />
      <SettingsPage
        title={title}
        description={
          workspace
            ? t("settings:personalAssistant.subtitle", { name: workspace.name })
            : undefined
        }
      >
        {isError || config.isError ? (
          <p role="alert">{t("settings:assistantPage.loadError")}</p>
        ) : !workspace || !config.data ? (
          <SettingsRowsSkeleton rows={2} />
        ) : config.data.hasAssistant ? (
          <PersonalAssistantSettings
            key={workspace.id}
            workspaceId={workspace.id}
          />
        ) : (
          <p>{t("settings:assistantPage.disabledDescription")}</p>
        )}
      </SettingsPage>
    </>
  );
}
