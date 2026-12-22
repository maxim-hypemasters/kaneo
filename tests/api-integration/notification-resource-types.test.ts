import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { persistNotification } from "../../apps/api/src/notification/controllers/create-notification";
import type { PermissionMap } from "../../apps/api/src/utils/role-permissions";
import { resetTestDatabase } from "./helpers/database";
import { createProjectFixture } from "./helpers/fixtures";
import { createReadSurfaceReader } from "./helpers/read-surface-reader";
import { insertTask } from "./helpers/release/insert-task";

vi.mock("../../apps/api/src/notification-preferences/delivery", () => ({
  deliverNotification: vi.fn(async () => undefined),
}));

beforeEach(resetTestDatabase);

// Everything a notification can point at, with the permission that covers it.
async function targets(workspaceId: string) {
  const { project } = await createProjectFixture({ workspaceId });
  const feature = await insertTask(project.id, { type: "feature" });
  const items = [
    await insertTask(project.id),
    await insertTask(project.id, { type: "bug" }),
    feature,
  ];
  const [testCase] = await db
    .insert(schema.testCaseTable)
    .values({ projectId: project.id, title: "Case" })
    .returning();
  const [page] = await db
    .insert(schema.projectDocumentTable)
    .values({ projectId: project.id, title: "Page" })
    .returning();
  const [featureDocument] = await db
    .insert(schema.featureDocumentTable)
    .values({ featureId: feature.id, title: "Spec" })
    .returning();
  return [
    ...items.map((item) => ({
      permission: item.type,
      type: "task_comment",
      resourceType: "task",
      resourceId: item.id,
    })),
    {
      permission: "test_case",
      type: "test_case_mention",
      resourceType: "test_case",
      resourceId: testCase!.id,
    },
    {
      permission: "document",
      type: "info",
      resourceType: "project_document",
      resourceId: page!.id,
    },
    {
      permission: "feature",
      type: "info",
      resourceType: "feature_document",
      resourceId: featureDocument!.id,
    },
    {
      permission: "time_off",
      type: "time_off_member_away",
      resourceType: "workspace",
      resourceId: workspaceId,
    },
    {
      permission: "workspace",
      type: "workspace_created",
      resourceType: "workspace",
      resourceId: workspaceId,
    },
  ];
}

const RESOURCES = [
  "task",
  "bug",
  "feature",
  "test_case",
  "document",
  "time_off",
  "workspace",
];
const EVERYTHING: PermissionMap = Object.fromEntries(
  RESOURCES.map((resource) => [resource, ["read"]]),
);

describe("notifications about each kind of resource", () => {
  it.each(RESOURCES)(
    "are created and listed for a role with only %s:read",
    async (resource) => {
      const reader = await createReadSurfaceReader("custom-role", {
        [resource]: ["read"],
      });
      const all = await targets(reader.workspace.id);
      const created: string[] = [];
      for (const { permission, ...target } of all) {
        const row = await persistNotification({
          userId: reader.user.id,
          ...target,
        });
        expect(Boolean(row), `${permission}: ${target.resourceType}`).toBe(
          permission === resource,
        );
        if (row) created.push(row.id);
      }
      const response = await createApp().app.request("/api/notification", {
        headers: reader.headers,
      });
      const listed = (await response.json()) as { id: string }[];
      expect(created.length).toBeGreaterThan(0);
      expect(listed.map((row) => row.id).sort()).toEqual(created.sort());
    },
  );

  it("disappear once the role loses the permission", async () => {
    const reader = await createReadSurfaceReader("custom-role", EVERYTHING);
    const all = await targets(reader.workspace.id);
    for (const { permission: _permission, ...target } of all) {
      expect(
        await persistNotification({ userId: reader.user.id, ...target }),
      ).toBeTruthy();
    }
    const list = async () => {
      const response = await createApp().app.request("/api/notification", {
        headers: reader.headers,
      });
      return ((await response.json()) as { resourceId: string }[]).length;
    };
    expect(await list()).toBe(all.length);

    for (const resource of RESOURCES) {
      const { [resource]: _removed, ...rest } = EVERYTHING;
      await db
        .update(schema.workspaceRoleTable)
        .set({ permission: JSON.stringify(rest) })
        .where(eq(schema.workspaceRoleTable.id, reader.role.id));
      expect(await list(), `without ${resource}:read`).toBe(
        all.filter((target) => target.permission !== resource).length,
      );
    }
  });
});
