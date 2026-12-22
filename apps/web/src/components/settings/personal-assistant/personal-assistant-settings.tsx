import { Link } from "@tanstack/react-router";
import { BotIcon, LockIcon, SparklesIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsNote } from "@/components/settings/settings-note";
import { SettingsRow } from "@/components/settings/settings-row";
import { SettingsRowsSkeleton } from "@/components/settings/settings-rows-skeleton";
import { SettingsSection } from "@/components/settings/settings-section";
import { StatusBadge } from "@/components/settings/status-badge";
import { Button } from "@/components/ui/button";
import { usePersonalProvider } from "@/hooks/mutations/assistant/use-personal-provider";
import { useAssistantStatus } from "@/hooks/queries/assistant/use-assistant-status";
import { PairingInstructions } from "./pairing-instructions";

export function PersonalAssistantSettings({
  workspaceId,
}: {
  workspaceId: string;
}) {
  const { t } = useTranslation();
  const status = useAssistantStatus(workspaceId);
  const desktop = window.hypehubDesktop;
  const change = usePersonalProvider(
    workspaceId,
    status.data?.personal?.provider,
  );
  if (status.isPending)
    return <SettingsRowsSkeleton rows={2} withDescription />;
  if (status.isError)
    return <p role="alert">{t("settings:assistantPage.loadError")}</p>;
  const personal = status.data.personal;
  const online = personal?.state === "online";
  const states = {
    pairing: t("settings:personalAssistant.waiting"),
    online: t("settings:personalAssistant.online"),
    offline: t("settings:personalAssistant.offline"),
    expired: t("settings:personalAssistant.expired"),
  };
  const providers = [
    {
      id: "chatgpt",
      name: t("settings:personalAssistant.chatgpt"),
      description: t("settings:personalAssistant.codex"),
      icon: <BotIcon />,
    },
    {
      id: "claude",
      name: desktop
        ? t("settings:personalAssistant.claudeDesktop")
        : t("settings:personalAssistant.claude"),
      description: t("settings:personalAssistant.claudeCode"),
      icon: <SparklesIcon />,
    },
  ] as const;
  return (
    <>
      <SettingsSection
        title={t("settings:personalAssistant.chat")}
        description={t("settings:personalAssistant.description")}
      >
        <SettingsCard>
          {providers.map(({ id, name, description, icon }) => {
            const selected = personal?.provider === id;
            return (
              <SettingsRow
                key={id}
                title={name}
                icon={icon}
                description={description}
                stack
                badge={
                  selected ? (
                    <StatusBadge tone={online ? "success" : "warning"}>
                      {states[personal.state]}
                    </StatusBadge>
                  ) : undefined
                }
              >
                {desktop && change.isPending && change.variables === id ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => desktop.cancel()}
                  >
                    {t("settings:personalAssistant.cancel")}
                  </Button>
                ) : selected && online ? (
                  <Button
                    size="sm"
                    render={
                      <Link
                        to="/dashboard/workspace/$workspaceId"
                        params={{ workspaceId }}
                      />
                    }
                  >
                    {t("settings:personalAssistant.open")}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={change.isPending}
                    loading={change.isPending && change.variables === id}
                    onClick={() => change.mutate(id)}
                  >
                    {desktop
                      ? t("settings:personalAssistant.signIn", { name })
                      : selected
                        ? t("settings:personalAssistant.newCode")
                        : t("settings:personalAssistant.connect", { name })}
                  </Button>
                )}
              </SettingsRow>
            );
          })}
          <SettingsRow
            title={t("settings:personalAssistant.workspace")}
            description={
              personal
                ? t("settings:personalAssistant.return")
                : status.data.enabled
                  ? t("settings:personalAssistant.workspaceOn", {
                      model: status.data.model,
                    })
                  : t("settings:personalAssistant.workspaceOff")
            }
            stack
          >
            {personal ? (
              <Button
                size="sm"
                variant="outline"
                disabled={change.isPending}
                onClick={() => change.mutate(null)}
              >
                {desktop
                  ? t("settings:personalAssistant.signOut")
                  : t("settings:personalAssistant.disconnect")}
              </Button>
            ) : null}
          </SettingsRow>
        </SettingsCard>
        {desktop && change.isPending && change.variables ? (
          <p role="status" className="text-muted-foreground text-sm">
            {t("settings:personalAssistant.signingIn")}
          </p>
        ) : null}
        {change.isError ? (
          <p role="alert" className="text-destructive-foreground text-sm">
            {desktop && change.error.message === "signIn"
              ? t("settings:personalAssistant.signInError")
              : desktop && change.error.message === "signOut"
                ? t("settings:personalAssistant.signOutError")
                : t("settings:personalAssistant.error")}
          </p>
        ) : null}
        <SettingsNote icon={LockIcon}>
          {desktop
            ? t("settings:personalAssistant.desktopPrivacy")
            : t("settings:personalAssistant.privacy")}
        </SettingsNote>
      </SettingsSection>
      {!desktop && !online ? (
        <PairingInstructions
          code={
            personal?.state === "pairing" &&
            change.data?.provider === personal.provider
              ? change.data.code
              : undefined
          }
        />
      ) : null}
    </>
  );
}
