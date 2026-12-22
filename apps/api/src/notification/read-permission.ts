import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import { isTimeOffNotificationType } from "../time-off/time-off-notification-types";
import type { PermissionMap } from "../utils/role-permissions";
import { workItemPermissions } from "../utils/work-item-permissions";

// The permission resources that notifications can point at.
export const notificationReadResources = [
  ...WORK_ITEM_TYPES,
  "test_case",
  "document",
  "time_off",
  "workspace",
] as const;

export type NotificationReadResource =
  (typeof notificationReadResources)[number];

// What a recipient must be able to read. Time off notices point at the
// workspace, but say who is away and when.
export function notificationReadPermission({
  type,
  resourceType,
  taskType,
}: {
  type?: string | null;
  resourceType: string | null;
  taskType?: string | null;
}): PermissionMap {
  if (type && isTimeOffNotificationType(type)) return { time_off: ["read"] };
  switch (resourceType) {
    case "task":
      return workItemPermissions(taskType ? [taskType] : [], "read");
    case "test_case":
      return { test_case: ["read"] };
    case "project_document":
      return { document: ["read"] };
    case "feature_document":
      return { feature: ["read"] };
    default:
      return { workspace: ["read"] };
  }
}
