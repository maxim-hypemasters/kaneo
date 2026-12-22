import type { PermissionMap } from "../utils/role-permissions";

// A project's channel announces changes to every kind of item in it, by ID
// only. Being able to read one of those kinds is enough to listen.
export const PROJECT_READ_PERMISSIONS: PermissionMap[] = [
  "task",
  "bug",
  "feature",
  "milestone",
  "test_case",
  "document",
].map((resource) => ({ project: ["read"], [resource]: ["read"] }));
