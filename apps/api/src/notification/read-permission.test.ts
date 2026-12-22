import { describe, expect, it } from "vite-plus/test";
import { notificationReadPermission } from "./read-permission";

describe("notificationReadPermission", () => {
  it.each([
    [{ resourceType: "task", taskType: "task" }, { task: ["read"] }],
    [{ resourceType: "task", taskType: "bug" }, { bug: ["read"] }],
    [{ resourceType: "task", taskType: "feature" }, { feature: ["read"] }],
    [{ resourceType: "test_case" }, { test_case: ["read"] }],
    [{ resourceType: "project_document" }, { document: ["read"] }],
    [{ resourceType: "feature_document" }, { feature: ["read"] }],
    [{ resourceType: "workspace" }, { workspace: ["read"] }],
    [
      { resourceType: "workspace", type: "time_off_member_away" },
      { time_off: ["read"] },
    ],
  ])("%j needs %j", (notification, permission) => {
    expect(notificationReadPermission(notification)).toEqual(permission);
  });
});
