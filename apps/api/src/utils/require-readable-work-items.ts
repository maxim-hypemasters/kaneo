import type { WorkItemType } from "@kaneo/permissions";
import type { Context, Next } from "hono";
import {
  requireWorkspacePermission,
  workspacePermissionChecker,
} from "./require-workspace-permission";
import type { PermissionMap } from "./role-permissions";

// For lists that mix Tasks, Bugs and Features. Each type has its own read
// permission, so the caller gets the types they may read and is refused only
// when that is none of them. The handler must limit its rows to
// `readableTypes`.
export function requireReadableWorkItems(
  types: readonly WorkItemType[],
  extra: PermissionMap = {},
) {
  return async (c: Context, next: Next) => {
    const allows = await workspacePermissionChecker(c);
    const readable = types.filter((type) =>
      allows({ ...extra, [type]: ["read"] }),
    );
    if (readable.length === 0) {
      return requireWorkspacePermission({
        ...extra,
        [types[0] ?? "task"]: ["read"],
      })(c, next);
    }
    c.set("readableTypes", readable);
    return next();
  };
}
