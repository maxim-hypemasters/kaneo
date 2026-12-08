import { useId } from "react";
import { useTranslation } from "react-i18next";
import { getAssignableRoleOptions } from "@/components/admin/workspace-management/get-assignable-role-options";
import WorkspaceRoleSelect from "@/components/admin/workspace-management/workspace-role-select";
import { SettingsFieldRow } from "@/components/settings/settings-field-row";
import useAdminWorkspaceRoles from "@/hooks/queries/admin/use-admin-workspace-roles";
import {
  type AutoJoinWorkspace,
  AutoJoinWorkspaceCombobox,
} from "./auto-join-workspace-combobox";
import { SwitchFieldRow } from "./switch-field-row";

type AutoJoinFieldsProps = {
  on: boolean;
  onOnChange: (on: boolean) => void;
  workspace: AutoJoinWorkspace | null;
  onWorkspaceChange: (workspace: AutoJoinWorkspace | null) => void;
  role: string;
  onRoleChange: (role: string) => void;
  // Auto-join needs at least one allowed domain.
  unavailable: boolean;
  error: string | null;
};

export function AutoJoinFields({
  on,
  onOnChange,
  workspace,
  onWorkspaceChange,
  role,
  onRoleChange,
  unavailable,
  error,
}: AutoJoinFieldsProps) {
  const { t } = useTranslation();
  const workspaceId = useId();
  const roleId = useId();
  const { data: roles } = useAdminWorkspaceRoles(
    workspace?.id ?? "",
    on && Boolean(workspace),
  );
  const roleLabel = t("settings:adminAuthentication.access.roleLabel");

  return (
    <>
      <SwitchFieldRow
        label={t("settings:adminAuthentication.access.autoJoinLabel")}
        description={
          unavailable
            ? t("settings:adminAuthentication.access.needsDomain")
            : t("settings:adminAuthentication.access.autoJoinDescription")
        }
        checked={on && !unavailable}
        disabled={unavailable}
        onCheckedChange={onOnChange}
      />
      {on && !unavailable ? (
        <>
          <SettingsFieldRow
            id={workspaceId}
            label={t("settings:adminAuthentication.access.workspaceLabel")}
            error={error}
            description={
              <p>
                {t("settings:adminAuthentication.access.workspaceDescription")}
              </p>
            }
          >
            <AutoJoinWorkspaceCombobox
              id={workspaceId}
              value={workspace}
              onValueChange={onWorkspaceChange}
              invalid={Boolean(error)}
            />
          </SettingsFieldRow>
          <SettingsFieldRow
            id={roleId}
            label={roleLabel}
            description={
              <p>{t("settings:adminAuthentication.access.roleDescription")}</p>
            }
          >
            <WorkspaceRoleSelect
              id={roleId}
              label={roleLabel}
              value={role}
              options={getAssignableRoleOptions(roles, role)}
              onValueChange={onRoleChange}
              disabled={!workspace}
              className="w-full"
            />
          </SettingsFieldRow>
        </>
      ) : null}
    </>
  );
}
