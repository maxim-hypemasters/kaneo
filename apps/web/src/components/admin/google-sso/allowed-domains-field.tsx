import { useTranslation } from "react-i18next";
import { fieldDescribedBy } from "@/components/import/connect-forms/field-ids";
import { SettingsFieldRow } from "@/components/settings/settings-field-row";
import { Textarea } from "@/components/ui/textarea";

type AllowedDomainsFieldProps = {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  error: string | null;
};

export function AllowedDomainsField({
  id,
  value,
  onValueChange,
  error,
}: AllowedDomainsFieldProps) {
  const { t } = useTranslation();

  return (
    <SettingsFieldRow
      id={id}
      label={t("settings:adminAuthentication.access.domainsLabel")}
      error={error}
      description={
        <>
          <p>{t("settings:adminAuthentication.access.domainsDescription")}</p>
          <p>{t("settings:adminAuthentication.access.domainsHint")}</p>
        </>
      }
    >
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        rows={3}
        placeholder="example.com"
        autoCapitalize="off"
        spellCheck={false}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={fieldDescribedBy(id, Boolean(error))}
      />
    </SettingsFieldRow>
  );
}
