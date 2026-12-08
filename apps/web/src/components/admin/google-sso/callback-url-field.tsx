import { useId } from "react";
import { useTranslation } from "react-i18next";
import { fieldDescriptionId } from "@/components/import/connect-forms/field-ids";
import { CopyValueButton } from "@/components/project/code-hosting/copy-value-button";
import { SettingsFieldRow } from "@/components/settings/settings-field-row";
import { Input } from "@/components/ui/input";

export function CallbackUrlField({ url }: { url: string }) {
  const { t } = useTranslation();
  const id = useId();

  return (
    <SettingsFieldRow
      id={id}
      label={t("settings:adminAuthentication.google.callbackLabel")}
      description={
        <p>{t("settings:adminAuthentication.google.callbackDescription")}</p>
      }
    >
      <div className="flex items-center gap-2">
        <Input
          id={id}
          readOnly
          value={url}
          className="font-mono"
          aria-describedby={fieldDescriptionId(id)}
        />
        <CopyValueButton
          value={url}
          label={t("settings:adminAuthentication.google.copyCallback")}
        />
      </div>
    </SettingsFieldRow>
  );
}
