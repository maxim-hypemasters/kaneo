import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import type { Context, Next } from "hono";
import { readJsonObjectBody } from "../utils/read-json-object-body";
import { workItemPermissionsForIds } from "../utils/require-work-item-permission";
import { requireWorkspacePermission } from "../utils/require-workspace-permission";
import type { PermissionMap } from "../utils/role-permissions";
import {
  mergePermissions,
  workItemPermissions,
} from "../utils/work-item-permissions";

// A label is part of the item it is on, so adding, changing or removing one
// also needs `update` on that item's type.

// The label's own item, resolved by the workspace access middleware.
function ownItemPermissions(c: Context): PermissionMap | undefined {
  const types = c.get("taskTypes") as string[] | undefined;
  return types && workItemPermissions(types, "update");
}

async function bodyItemPermissions(c: Context): Promise<PermissionMap> {
  const { taskId } = await readJsonObjectBody(c);
  return typeof taskId === "string" && taskId
    ? workItemPermissionsForIds([taskId], "update")
    : {};
}

export async function requireLabelCreatePermission(c: Context, next: Next) {
  return requireWorkspacePermission(
    mergePermissions({ label: ["create"] }, await bodyItemPermissions(c)),
  )(c, next);
}

// Attaching an item's label to another item moves it, which changes both.
export async function requireLabelAttachPermission(c: Context, next: Next) {
  return requireWorkspacePermission(
    mergePermissions(
      { label: ["update"] },
      ownItemPermissions(c),
      await bodyItemPermissions(c),
    ),
  )(c, next);
}

// Changing a workspace label changes its copies on every kind of item.
export function requireLabelChangePermission(action: "update" | "delete") {
  return (c: Context, next: Next) =>
    requireWorkspacePermission(
      mergePermissions(
        { label: [action] },
        ownItemPermissions(c) ?? workItemPermissions(WORK_ITEM_TYPES, "update"),
      ),
    )(c, next);
}
