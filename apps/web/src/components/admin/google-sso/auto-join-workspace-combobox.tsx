import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxStatus,
} from "@/components/ui/combobox";
import useAdminWorkspaces, {
  ADMIN_WORKSPACES_SEARCH_MAX_LENGTH,
} from "@/hooks/queries/admin/use-admin-workspaces";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

export type AutoJoinWorkspace = { id: string; name: string };

type AutoJoinWorkspaceComboboxProps = {
  id: string;
  value: AutoJoinWorkspace | null;
  onValueChange: (workspace: AutoJoinWorkspace | null) => void;
  invalid?: boolean;
};

export function AutoJoinWorkspaceCombobox({
  id,
  value,
  onValueChange,
  invalid,
}: AutoJoinWorkspaceComboboxProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query, 250);
  const { data, isFetching, isError } = useAdminWorkspaces(search, 0);
  const workspaces: AutoJoinWorkspace[] = (data?.workspaces ?? []).map(
    ({ id: workspaceId, name }) => ({ id: workspaceId, name }),
  );
  const items =
    value && !workspaces.some((workspace) => workspace.id === value.id)
      ? [value, ...workspaces]
      : workspaces;

  return (
    <Combobox
      items={items}
      filter={null}
      value={value}
      onValueChange={(next) => onValueChange(next)}
      onInputValueChange={setQuery}
      itemToStringLabel={(workspace) => workspace.name}
      isItemEqualToValue={(item, selected) => item.id === selected.id}
    >
      <ComboboxInput
        id={id}
        maxLength={ADMIN_WORKSPACES_SEARCH_MAX_LENGTH}
        placeholder={t(
          "settings:adminAuthentication.access.workspacePlaceholder",
        )}
        aria-invalid={invalid || undefined}
      />
      <ComboboxPopup>
        <ComboboxStatus>
          {isFetching
            ? t("settings:adminAuthentication.access.searching")
            : isError
              ? t("settings:adminAuthentication.access.workspacesError")
              : null}
        </ComboboxStatus>
        <ComboboxEmpty>
          {isFetching || isError
            ? null
            : t("settings:adminAuthentication.access.noWorkspaces")}
        </ComboboxEmpty>
        <ComboboxList>
          {(workspace: AutoJoinWorkspace) => (
            <ComboboxItem key={workspace.id} value={workspace}>
              <span className="truncate">{workspace.name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
