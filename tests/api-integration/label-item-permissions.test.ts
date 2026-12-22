import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import type { PermissionMap } from "../../apps/api/src/utils/role-permissions";
import { mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";
import { insertTask } from "./helpers/release/insert-task";

// A label is part of the item it is on, and Tasks, Bugs and Features each have
// their own update permission.
const TYPES = ["task", "bug", "feature"] as const;
const LABELS: PermissionMap = { label: ["create", "read", "update", "delete"] };

beforeEach(resetTestDatabase);

async function setup(permissions: PermissionMap) {
  const { user, workspace } = await createWorkspaceMember({ role: "labeller" });
  await db.insert(schema.workspaceRoleTable).values({
    workspaceId: workspace.id,
    role: "labeller",
    permission: JSON.stringify({ ...LABELS, ...permissions }),
  });
  const { project } = await createProjectFixture({
    workspaceId: workspace.id,
  });
  mockAuthenticatedSession(user);
  const { app } = createApp();
  const request = async (method: string, path: string, body?: unknown) =>
    (
      await app.request(`/api${path}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).status;
  const label = async (name: string, taskId: string | null = null) => {
    const [row] = await db
      .insert(schema.labelTable)
      .values({ workspaceId: workspace.id, name, color: "#123456", taskId })
      .returning();
    return row!;
  };
  const labelsOn = (taskId: string) =>
    db
      .select({ name: schema.labelTable.name })
      .from(schema.labelTable)
      .where(eq(schema.labelTable.taskId, taskId));
  return { workspace, project, request, label, labelsOn };
}

describe("labels on Tasks, Bugs and Features", () => {
  it.each(TYPES)("%s:update covers labels on that type only", async (own) => {
    const ctx = await setup({ [own]: ["read", "update"] });
    const shared = await ctx.label("shared");
    for (const type of TYPES) {
      const allowed = type === own ? 200 : 403;
      const item = await insertTask(ctx.project.id, { type });
      const renamed = await ctx.label("rename me", item.id);
      const detached = await ctx.label("detach me", item.id);
      const deleted = await ctx.label("delete me", item.id);
      const before = await ctx.labelsOn(item.id);

      const statuses = [
        await ctx.request("POST", "/label", {
          name: "created",
          color: "#123456",
          workspaceId: ctx.workspace.id,
          taskId: item.id,
        }),
        await ctx.request("PUT", `/label/${shared.id}/task`, {
          taskId: item.id,
        }),
        await ctx.request("PUT", `/label/${renamed.id}`, {
          name: "renamed",
          color: "#654321",
        }),
        await ctx.request("DELETE", `/label/${detached.id}/task`),
        await ctx.request("DELETE", `/label/${deleted.id}`),
        await ctx.request("PATCH", "/task/bulk", {
          taskIds: [item.id],
          operation: "removeLabel",
          value: shared.id,
        }),
        await ctx.request("PATCH", "/task/bulk", {
          taskIds: [item.id],
          operation: "addLabel",
          value: shared.id,
        }),
      ];
      expect(statuses, type).toEqual(statuses.map(() => allowed));

      const after = (await ctx.labelsOn(item.id)).map(({ name }) => name);
      expect(after.sort(), type).toEqual(
        type === own
          ? ["created", "renamed", "shared"]
          : before.map(({ name }) => name).sort(),
      );
    }
  });

  it("needs update on both items to move a label between them", async () => {
    const ctx = await setup({ task: ["update"] });
    const bug = await insertTask(ctx.project.id, { type: "bug" });
    const task = await insertTask(ctx.project.id);
    const onBug = await ctx.label("on a bug", bug.id);
    expect(
      await ctx.request("PUT", `/label/${onBug.id}/task`, { taskId: task.id }),
    ).toBe(403);
    expect(await ctx.labelsOn(bug.id)).toEqual([{ name: "on a bug" }]);
    expect(await ctx.labelsOn(task.id)).toEqual([]);
  });

  it("refuses a bulk change that includes one item it does not cover", async () => {
    const ctx = await setup({ task: ["update"] });
    const items = [
      await insertTask(ctx.project.id),
      await insertTask(ctx.project.id, { type: "bug" }),
    ];
    const shared = await ctx.label("shared");
    expect(
      await ctx.request("PATCH", "/task/bulk", {
        taskIds: items.map(({ id }) => id),
        operation: "addLabel",
        value: shared.id,
      }),
    ).toBe(403);
    expect(await ctx.labelsOn(items[0]!.id)).toEqual([]);
  });
});

describe("workspace labels", () => {
  it("can be created with label:create alone", async () => {
    const ctx = await setup({});
    expect(
      await ctx.request("POST", "/label", {
        name: "New",
        color: "#123456",
        workspaceId: ctx.workspace.id,
      }),
    ).toBe(200);
  });

  // Renaming or deleting one changes its copies on every kind of item.
  it("change only with update on every kind of item", async () => {
    const everything = Object.fromEntries(
      TYPES.map((type) => [type, ["update"]]),
    );
    for (const missing of [...TYPES, null]) {
      await resetTestDatabase();
      const { [missing ?? ""]: _missing, ...permissions } = everything;
      const ctx = await setup(permissions);
      const shared = await ctx.label("shared");
      const expected = missing ? 403 : 200;
      expect(
        await ctx.request("PUT", `/label/${shared.id}`, {
          name: "renamed",
          color: "#654321",
        }),
        `update without ${missing}`,
      ).toBe(expected);
      expect(
        await ctx.request("DELETE", `/label/${shared.id}`),
        `delete without ${missing}`,
      ).toBe(expected);
    }
  });
});
