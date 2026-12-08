import { type ReactNode, useId } from "react";
import { SettingsRow } from "@/components/settings/settings-row";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

type SwitchFieldRowProps = {
  label: ReactNode;
  description: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
};

export function SwitchFieldRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: SwitchFieldRowProps) {
  const id = useId();
  const descriptionId = useId();

  return (
    <SettingsRow
      className="flex-row items-center gap-6"
      titleClassName="whitespace-normal"
      title={<Label htmlFor={id}>{label}</Label>}
      description={<span id={descriptionId}>{description}</span>}
    >
      <Switch
        id={id}
        aria-describedby={descriptionId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </SettingsRow>
  );
}
