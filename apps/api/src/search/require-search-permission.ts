import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import type { Context, Next } from "hono";
import { requireAnyWorkspacePermission } from "../utils/require-workspace-permission";
import type { PermissionMap } from "../utils/role-permissions";

const PROJECT_READ = { project: ["read"] };

const readAnyOf = (resources: readonly string[], extra: PermissionMap) =>
  resources.map((resource) => ({ ...extra, [resource]: ["read"] }));

// A search spans several kinds of item. It is refused when the caller may read
// none of them; the search itself leaves out the kinds they may not.
export function searchPermissions(type: string): PermissionMap[] {
  switch (type) {
    case "projects":
      return [PROJECT_READ];
    case "workspaces":
      return [{ workspace: ["read"] }];
    case "tasks":
      return readAnyOf(["task", "bug"], PROJECT_READ);
    case "features":
      return readAnyOf(["feature"], PROJECT_READ);
    case "documents":
      return readAnyOf(["feature", "document"], PROJECT_READ);
    case "comments":
    case "activities":
      return readAnyOf(WORK_ITEM_TYPES, PROJECT_READ);
    default:
      return readAnyOf(WORK_ITEM_TYPES, {
        ...PROJECT_READ,
        workspace: ["read"],
      });
  }
}

export function requireSearchPermission(c: Context, next: Next) {
  // Route middleware runs before query validation.
  return requireAnyWorkspacePermission(
    searchPermissions(c.req.query("type") ?? "all"),
  )(c, next);
}
