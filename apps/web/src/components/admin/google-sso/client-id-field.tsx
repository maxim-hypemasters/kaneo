import { useTranslation } from "react-i18next";
import { fieldDescribedBy } from "@/components/import/connect-forms/field-ids";
import { SettingsFieldRow } from "@/components/settings/settings-field-row";
import { Input } from "@/components/ui/input";

type ClientIdFieldProps = {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  fromEnv: boolean;
  error: string | null;
};

export function ClientIdField({
  id,
  value,
  onValueChange,
  fromEnv,
  error,
}: ClientIdFieldProps) {
  const { t } = useTranslation();

  return (
    <SettingsFieldRow
      id={id}
      label={t("settings:adminAuthentication.google.clientIdLabel")}
      error={error}
      description={
        <p>
          {fromEnv
            ? t("settings:adminAuthentication.google.clientIdFromEnv")
            : t("settings:adminAuthentication.google.clientIdDescription")}
        </p>
      }
    >
      <Input
        id={id}
        value={value}
        readOnly={fromEnv}
        onChange={(event) => onValueChange(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="1234567890-abc.apps.googleusercontent.com"
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={fieldDescribedBy(id, Boolean(error))}
      />
    </SettingsFieldRow>
  );
}
