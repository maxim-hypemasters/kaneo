import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import type { PermissionMap } from "../../apps/api/src/utils/role-permissions";
import { resetTestDatabase } from "./helpers/database";
import { createProjectFixture } from "./helpers/fixtures";
import { createReadSurfaceReader } from "./helpers/read-surface-reader";
import { insertTask } from "./helpers/release/insert-task";

// Tasks, Bugs and Features each have their own read permission.
const TYPES = ["task", "bug", "feature"] as const;
type ItemType = (typeof TYPES)[number];
type Authentication = "api-key" | "custom-role";
const AUTHENTICATIONS: Authentication[] = ["api-key", "custom-role"];
const LONG = "x".repeat(70_000);

beforeEach(resetTestDatabase);

// One item of each type: a related Task and Bug, both in the Feature. Every
// private text contains
// "secret" and the item's type.
async function fixture(
  authentication: Authentication,
  permissions: PermissionMap,
) {
  const reader = await createReadSurfaceReader(authentication, permissions);
  if (authentication === "api-key") {
    // The key alone decides here, so its owner may read everything.
    await db
      .update(schema.workspaceRoleTable)
      .set({
        permission: JSON.stringify(
          Object.fromEntries(
            ["project", "workspace", ...TYPES].map((name) => [name, ["read"]]),
          ),
        ),
      })
      .where(eq(schema.workspaceRoleTable.id, reader.role.id));
  }
  const { project } = await createProjectFixture({
    workspaceId: reader.workspace.id,
    slug: "SEC",
  });
  const [field] = await db
    .insert(schema.customFieldDefinitionTable)
    .values({ projectId: project.id, name: "Note", type: "text" })
    .returning();
  const items = {} as Record<
    ItemType,
    { id: string; timeEntryId: string; ticket: string }
  >;
  for (const [index, type] of TYPES.entries()) {
    const number = index + 1;
    const item = await insertTask(project.id, {
      type,
      number,
      title: `secret ${type} title`,
      description: `secret ${type} description ${LONG}`,
      userId: reader.user.id,
    });
    const [entry] = await db
      .insert(schema.timeEntryTable)
      .values({
        taskId: item.id,
        userId: reader.user.id,
        description: `secret ${type} time`,
        startTime: new Date(),
      })
      .returning();
    await db.insert(schema.activityTable).values({
      taskId: item.id,
      type: "comment",
      userId: reader.user.id,
      content: `secret ${type} comment`,
    });
    await db.insert(schema.customFieldValueTable).values({
      taskId: item.id,
      fieldId: field!.id,
      value: `secret ${type} value`,
    });
    items[type] = {
      id: item.id,
      timeEntryId: entry!.id,
      ticket: `SEC-${number}`,
    };
  }
  await db.insert(schema.taskRelationTable).values({
    sourceTaskId: items.task.id,
    targetTaskId: items.bug.id,
    relationType: "related",
  });
  await db
    .update(schema.taskTable)
    .set({ featureId: items.feature.id })
    .where(inArray(schema.taskTable.id, [items.task.id, items.bug.id]));
  const { app } = createApp();
  const get = (path: string) =>
    app.request(`/api${path}`, { headers: reader.headers });
  return { ...reader, project, items, get };
}

describe.each(AUTHENTICATIONS)("reading work with a scoped %s", (auth) => {
  it.each(TYPES)("opens only items of the type %s:read covers", async (own) => {
    const ctx = await fixture(auth, { project: ["read"], [own]: ["read"] });
    for (const type of TYPES) {
      const { id, timeEntryId } = ctx.items[type];
      for (const path of [
        `/task/${id}`,
        `/task/${id}/description`,
        `/activity/${id}`,
        `/comment/${id}`,
        `/time-entry/task/${id}`,
        `/time-entry/${timeEntryId}`,
        `/external-link/task/${id}`,
        `/task-relation/${id}`,
        `/custom-field/task/${id}`,
      ]) {
        const response = await ctx.get(path);
        expect(response.status, `${type} ${path}`).toBe(
          type === own ? 200 : 403,
        );
      }
      const byTicket = await ctx.get(
        `/task/by-ticket-id/${ctx.items[type].ticket}?workspaceId=${ctx.workspace.id}`,
      );
      expect(byTicket.status, `${type} by ticket`).toBe(
        type === own ? 200 : 404,
      );
    }
  });

  it.each(TYPES)(
    "leaves everything %s:read does not cover out of mixed lists",
    async (own) => {
      const ctx = await fixture(auth, {
        project: ["read"],
        workspace: ["read"],
        [own]: ["read"],
      });
      const workspaceId = ctx.workspace.id;
      const projectId = ctx.project.id;
      const hidden = TYPES.filter((type) => type !== own);
      const search = (type: string, q = "secret") =>
        `/search?workspaceId=${workspaceId}&type=${type}&q=${q}`;
      // Each list, and whether an item of the readable type belongs in it.
      const lists: [string, boolean][] = [
        [search("all"), true],
        [search("comments"), true],
        [search("activities"), true],
        [`/activity/workspace/${workspaceId}`, true],
        [`/task/description-matches/${projectId}?query=secret`, true],
        [`/custom-field/project/${projectId}/values`, true],
        [`/custom-field/project/${projectId}/filter-values`, true],
        [`/task-relation/project/${projectId}`, false],
        [`/task-relation/${ctx.items[own].id}`, false],
      ];
      if (own !== "feature") {
        lists.push(
          [search("tasks"), true],
          [`/task/tasks/${projectId}`, true],
          [`/task/assigned?workspaceId=${workspaceId}`, true],
        );
      }
      for (const [path, includesOwn] of lists) {
        const response = await ctx.get(path);
        const body = await response.text();
        expect(response.status, path).toBe(200);
        for (const type of hidden) {
          expect(body, `${path} hides the ${type}`).not.toContain(
            `secret ${type}`,
          );
          // A Task or Bug carries its Feature's ID, and nothing else about it.
          if (type !== "feature" || !path.startsWith("/task/")) {
            expect(body, `${path} hides the ${type}`).not.toContain(
              ctx.items[type].id,
            );
          }
        }
        if (includesOwn) {
          expect(
            body.includes(ctx.items[own].id) || body.includes(`secret ${own}`),
            `${path} shows the ${own}`,
          ).toBe(true);
        }
      }
      for (const type of hidden) {
        const response = await ctx.get(search("all", ctx.items[type].ticket));
        expect(await response.text()).not.toContain(ctx.items[type].id);
      }
    },
  );

  it("refuses the board and assigned work without task:read or bug:read", async () => {
    const ctx = await fixture(auth, { project: ["read"], feature: ["read"] });
    for (const path of [
      `/task/tasks/${ctx.project.id}`,
      `/task/assigned?workspaceId=${ctx.workspace.id}`,
      `/search?workspaceId=${ctx.workspace.id}&type=tasks&q=secret`,
    ]) {
      expect((await ctx.get(path)).status, path).toBe(403);
    }
  });

  it("needs project:read for releases, links and triage, and workspace:read for teams", async () => {
    for (const granted of [
      { project: ["read"] },
      { workspace: ["read"] },
      { task: ["read"], bug: ["read"], feature: ["read"] },
    ] as PermissionMap[]) {
      await resetTestDatabase();
      const ctx = await fixture(auth, granted);
      const [release] = await db
        .insert(schema.releaseTable)
        .values({
          projectId: ctx.project.id,
          name: "secret release",
          startDate: "2027-01-04",
          codeFreezeDate: "2027-01-15",
          submissionDate: "2027-01-22",
        })
        .returning();
      const reads: [string, string][] = [
        [`/release/project/${ctx.project.id}`, "project"],
        [`/release/${release!.id}`, "project"],
        [`/release/${release!.id}/progress`, "project"],
        [`/project-link/project/${ctx.project.id}`, "project"],
        [`/triage/project/${ctx.project.id}/members`, "project"],
        [`/team/workspace/${ctx.workspace.id}`, "workspace"],
      ];
      for (const [path, resource] of reads) {
        expect(
          (await ctx.get(path)).status,
          `${path} with ${JSON.stringify(granted)}`,
        ).toBe(granted[resource] ? 200 : 403);
      }
    }
  });
});
