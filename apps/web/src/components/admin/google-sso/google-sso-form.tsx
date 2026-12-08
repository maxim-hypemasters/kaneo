import { ServerIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsNote } from "@/components/settings/settings-note";
import { SettingsSection } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import type { GoogleSsoSettings } from "@/fetchers/admin/get-google-sso";
import useSaveGoogleSso from "@/hooks/mutations/admin/use-save-google-sso";
import { AllowedDomainsField } from "./allowed-domains-field";
import { AutoJoinFields } from "./auto-join-fields";
import type { AutoJoinWorkspace } from "./auto-join-workspace-combobox";
import { buildGoogleSsoPayload } from "./build-google-sso-payload";
import { CallbackUrlField } from "./callback-url-field";
import { ClientIdField } from "./client-id-field";
import { ClientSecretField } from "./client-secret-field";
import {
  type GoogleSsoSaveError,
  type GoogleSsoSaveErrorField,
  getGoogleSsoSaveError,
} from "./google-sso-save-error";
import { parseDomains } from "./parse-domains";
import { SwitchFieldRow } from "./switch-field-row";

type GoogleSsoFormProps = {
  settings: GoogleSsoSettings;
  registrationDisabled: boolean;
};

export function GoogleSsoForm({
  settings,
  registrationDisabled,
}: GoogleSsoFormProps) {
  const { t } = useTranslation();
  const clientIdId = useId();
  const clientSecretId = useId();
  const domainsId = useId();
  const fromEnv = settings.source === "env";
  const { mutateAsync, isPending } = useSaveGoogleSso();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [clientId, setClientId] = useState(settings.clientId ?? "");
  // Never prefilled: the saved secret never reaches the browser.
  const [clientSecret, setClientSecret] = useState("");
  const [domainsText, setDomainsText] = useState(
    settings.allowedDomains.join("\n"),
  );
  const [allowDomainSignUp, setAllowDomainSignUp] = useState(
    settings.allowDomainSignUp,
  );
  const [autoJoinOn, setAutoJoinOn] = useState(settings.autoJoin !== null);
  const [workspace, setWorkspace] = useState<AutoJoinWorkspace | null>(
    settings.autoJoin
      ? {
          id: settings.autoJoin.workspaceId,
          name: settings.autoJoin.workspaceName,
        }
      : null,
  );
  const [role, setRole] = useState(settings.autoJoin?.role ?? "member");
  const [error, setError] = useState<GoogleSsoSaveError | null>(null);
  const restricted = parseDomains(domainsText).length > 0;
  const canSubmit = !(restricted && autoJoinOn && !workspace);

  const submit = async () => {
    setError(null);
    try {
      const saved = await mutateAsync(
        buildGoogleSsoPayload(
          {
            enabled,
            clientId,
            clientSecret,
            domainsText,
            allowDomainSignUp,
            autoJoinOn,
            autoJoinWorkspaceId: workspace?.id ?? null,
            autoJoinRole: role,
          },
          fromEnv,
        ),
      );
      setClientSecret("");
      setDomainsText(saved.allowedDomains.join("\n"));
    } catch (caught) {
      setError(getGoogleSsoSaveError(caught));
    }
  };

  const errorFor = (field: GoogleSsoSaveErrorField) =>
    error?.field === field ? t(error.messageKey) : null;

  return (
    <form
      noValidate
      className="space-y-10"
      aria-label={t("settings:adminAuthentication.google.sectionTitle")}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit && !isPending) void submit();
      }}
    >
      <SettingsSection
        title={t("settings:adminAuthentication.google.sectionTitle")}
        description={t(
          "settings:adminAuthentication.google.sectionDescription",
        )}
      >
        {fromEnv ? (
          <SettingsNote icon={ServerIcon}>
            {t("settings:adminAuthentication.google.envNote")}
          </SettingsNote>
        ) : null}
        <SettingsCard>
          <SwitchFieldRow
            label={t("settings:adminAuthentication.google.enabledLabel")}
            description={
              fromEnv
                ? t("settings:adminAuthentication.google.enabledFromEnv")
                : t("settings:adminAuthentication.google.enabledDescription")
            }
            checked={fromEnv || enabled}
            disabled={fromEnv}
            onCheckedChange={setEnabled}
          />
          <CallbackUrlField url={settings.callbackUrl} />
          <ClientIdField
            id={clientIdId}
            value={clientId}
            onValueChange={setClientId}
            fromEnv={fromEnv}
            error={errorFor("clientId")}
          />
          {fromEnv ? null : (
            <ClientSecretField
              id={clientSecretId}
              value={clientSecret}
              onValueChange={setClientSecret}
              savedHint={
                settings.clientSecretUnreadable
                  ? null
                  : settings.clientSecretHint
              }
              unreadable={settings.clientSecretUnreadable}
              error={errorFor("clientSecret")}
            />
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection
        title={t("settings:adminAuthentication.access.sectionTitle")}
        description={t(
          "settings:adminAuthentication.access.sectionDescription",
        )}
      >
        <SettingsCard>
          <AllowedDomainsField
            id={domainsId}
            value={domainsText}
            onValueChange={setDomainsText}
            error={errorFor("domains")}
          />
          <SwitchFieldRow
            label={t("settings:adminAuthentication.access.signUpLabel")}
            description={
              !restricted
                ? t("settings:adminAuthentication.access.needsDomain")
                : registrationDisabled
                  ? t("settings:adminAuthentication.access.signUpDescription")
                  : t("settings:adminAuthentication.access.signUpOpen")
            }
            checked={restricted && allowDomainSignUp}
            disabled={!restricted}
            onCheckedChange={setAllowDomainSignUp}
          />
          <AutoJoinFields
            on={autoJoinOn}
            onOnChange={setAutoJoinOn}
            workspace={workspace}
            onWorkspaceChange={(next) => {
              setWorkspace(next);
              // Custom roles belong to one workspace.
              setRole("member");
            }}
            role={role}
            onRoleChange={setRole}
            unavailable={!restricted}
            error={errorFor("autoJoin")}
          />
        </SettingsCard>
      </SettingsSection>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {error?.field === "form" ? (
          <p
            role="alert"
            className="text-xs text-destructive-foreground sm:mr-auto"
          >
            {t(error.messageKey)}
          </p>
        ) : null}
        {!canSubmit ? (
          <p className="text-xs text-muted-foreground sm:mr-auto">
            {t("settings:adminAuthentication.access.pickWorkspace")}
          </p>
        ) : null}
        <Button type="submit" size="sm" disabled={isPending || !canSubmit}>
          {isPending
            ? t("settings:adminAuthentication.form.saving")
            : t("settings:adminAuthentication.form.save")}
        </Button>
      </div>
    </form>
  );
}
