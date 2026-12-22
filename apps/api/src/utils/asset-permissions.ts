import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import { PROJECT_DESCRIPTION_SURFACE } from "../storage/asset-surfaces";
import type { PermissionMap } from "./role-permissions";
import { workItemPermissions } from "./work-item-permissions";

export type AssetOwner = {
  surface: string;
  taskType?: string | null;
  documentId?: string | null;
  testCaseId?: string | null;
};

// The forms that stage a file before the save that claims it: creating or
// editing a Task, Bug, Feature or project page, and a project's description.
const STAGING_PERMISSIONS: PermissionMap[] = [
  ...[...WORK_ITEM_TYPES, "document"].flatMap((resource) => [
    { [resource]: ["create"] },
    { [resource]: ["update"] },
  ]),
  { project: ["edit_details"] },
];

// A file is as readable as whatever it is attached to. Any one of the returned
// sets is enough.
export function assetPermissions(asset: AssetOwner): PermissionMap[] {
  if (asset.surface.startsWith("draft")) return STAGING_PERMISSIONS;
  if (asset.documentId) return [{ document: ["read"] }];
  if (asset.testCaseId) return [{ test_case: ["read"] }];
  if (asset.surface === PROJECT_DESCRIPTION_SURFACE) {
    return [{ project: ["read"] }];
  }
  return [workItemPermissions(asset.taskType ? [asset.taskType] : [], "read")];
}
