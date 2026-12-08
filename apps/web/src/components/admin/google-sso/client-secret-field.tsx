import { useTranslation } from "react-i18next";
import { SecretInput } from "@/components/import/connect-forms/secret-input";
import { SettingsFieldRow } from "@/components/settings/settings-field-row";

type ClientSecretFieldProps = {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  // The saved secret's hint while it can still be used; null when one must be
  // entered.
  savedHint: string | null;
  unreadable: boolean;
  error: string | null;
};

// The secret is write-only: the input starts empty, and blank keeps the saved
// secret.
export function ClientSecretField({
  id,
  value,
  onValueChange,
  savedHint,
  unreadable,
  error,
}: ClientSecretFieldProps) {
  const { t } = useTranslation();
  const label = t("settings:adminAuthentication.google.clientSecretLabel");
  const hint = savedHint
    ? t("settings:adminAuthentication.google.clientSecretSaved", {
        hint: savedHint,
      })
    : unreadable
      ? t("settings:adminAuthentication.google.clientSecretUnreadable")
      : t("settings:adminAuthentication.google.clientSecretRequired");

  return (
    <SettingsFieldRow
      id={id}
      label={label}
      error={error}
      description={<p>{hint}</p>}
    >
      <SecretInput
        id={id}
        label={label}
        value={value}
        onValueChange={onValueChange}
        placeholder={t(
          "settings:adminAuthentication.google.clientSecretPlaceholder",
        )}
        invalid={Boolean(error)}
      />
    </SettingsFieldRow>
  );
}
