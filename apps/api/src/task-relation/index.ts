import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import { eq } from "drizzle-orm";
import type { Context, Next } from "hono";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import { projectTable, taskRelationTable, taskTable } from "../database/schema";
import {
  apiRouter,
  type BaseVariables,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { assertProjectAccess } from "../project-access/assert-project-access";
import { requireReadableWorkItems } from "../utils/require-readable-work-items";
import { requireWorkItemPermission } from "../utils/require-work-item-permission";
import { validateWorkspaceAccess } from "../utils/validate-workspace-access";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import createTaskRelation from "./controllers/create-task-relation";
import deleteTaskRelation from "./controllers/delete-task-relation";
import { parseFeatureLinkId } from "./feature-links";
import getProjectTaskRelations from "./controllers/get-project-task-relations";
import getTaskRelations from "./controllers/get-task-relations";
import {
  projectTaskRelationListSchema,
  taskRelationSchema,
  taskRelationWithTasksListSchema,
} from "./response";
import {
  createTaskRelationBody,
  projectIdParam,
  projectTaskRelationsQuery,
  taskIdParam,
  taskRelationParam,
} from "./schema";

async function scopeOfTask(taskId: string) {
  const [task] = await db
    .select({
      workspaceId: projectTable.workspaceId,
      projectId: projectTable.id,
      taskType: taskTable.type,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(eq(taskTable.id, taskId))
    .limit(1);
  return task ?? null;
}

function requireUserId(c: Context) {
  const userId = c.get("userId");
  if (!userId) {
    throw new HTTPException(401, { message: "Unauthorized" });
  }
  return userId as string;
}

// Route middleware runs before the request validators, so these read the raw
// request rather than c.req.valid(), which is not populated yet.
async function scopeToSourceTask(c: Context, next: Next) {
  const userId = requireUserId(c);

  const body = (await c.req.json().catch(() => ({}))) as {
    sourceTaskId?: unknown;
  };
  const sourceTaskId =
    typeof body?.sourceTaskId === "string" ? body.sourceTaskId : null;
  if (!sourceTaskId) {
    throw new HTTPException(400, { message: "sourceTaskId is required" });
  }

  const scope = await scopeOfTask(sourceTaskId);
  if (!scope) {
    throw new HTTPException(404, { message: "Source task not found" });
  }

  await validateWorkspaceAccess(userId, scope.workspaceId, undefined, {
    notFoundMessage: "Source task not found",
  });
  await assertProjectAccess(userId, scope.projectId);
  c.set("workspaceId", scope.workspaceId);
  c.set("taskTypes", [scope.taskType]);
  return next();
}

async function scopeToRelation(c: Context, next: Next) {
  const userId = requireUserId(c);

  const id = c.req.param("id") ?? "";
  // A feature link's id names its task (see feature-links.ts).
  const featureLink = parseFeatureLinkId(id);
  const [rel] = featureLink
    ? [{ sourceTaskId: featureLink.taskId }]
    : await db
        .select({ sourceTaskId: taskRelationTable.sourceTaskId })
        .from(taskRelationTable)
        .where(eq(taskRelationTable.id, id))
        .limit(1);
  if (!rel) {
    throw new HTTPException(404, { message: "Task relation not found" });
  }

  const scope = await scopeOfTask(rel.sourceTaskId);
  if (!scope) {
    throw new HTTPException(404, { message: "Task not found" });
  }

  await validateWorkspaceAccess(userId, scope.workspaceId, undefined, {
    notFoundMessage: "Task relation not found",
  });
  await assertProjectAccess(userId, scope.projectId);
  c.set("workspaceId", scope.workspaceId);
  c.set("taskTypes", [scope.taskType]);
  return next();
}

const getProjectTaskRelationsRoute = createRoute({
  method: "get",
  operationId: "getProjectTaskRelations",
  path: "/project/{projectId}",
  tags: ["Task Relations"],
  summary: "Get project task relations",
  description:
    "Get every relation whose source and target tasks both belong to the project, oldest first. Relations reaching into another project are omitted. Filter by relationType, for example `blocks` to draw dependencies.",
  middleware: [
    workspaceAccess.fromProject("projectId"),
    requireReadableWorkItems(WORK_ITEM_TYPES),
  ] as const,
  request: { params: projectIdParam, query: projectTaskRelationsQuery },
  responses: {
    200: jsonResponse(
      "Relations between the project's tasks",
      projectTaskRelationListSchema,
    ),
    400: errorResponse("Invalid relationType"),
    403: errorResponse(
      "No access to the project, or missing every one of task:read, bug:read and feature:read",
    ),
    404: errorResponse("Project not found"),
  },
});

const getTaskRelationsRoute = createRoute({
  method: "get",
  operationId: "getTaskRelations",
  path: "/{taskId}",
  tags: ["Task Relations"],
  summary: "Get task relations",
  description:
    "Get every relation where the task is the source or the target, each with a summary of both linked tasks. Relations pointing outside the caller's workspace, or at a type of work the caller may not read (task, bug or feature), are omitted.",
  middleware: [
    workspaceAccess.fromTaskId("taskId"),
    requireWorkItemPermission("read"),
    requireReadableWorkItems(WORK_ITEM_TYPES),
  ] as const,
  request: { params: taskIdParam },
  responses: {
    200: jsonResponse(
      "Task relations with the linked task summaries",
      taskRelationWithTasksListSchema,
    ),
    403: errorResponse("No access to the project, or missing read permission"),
    404: errorResponse("Task not found"),
  },
});

const createTaskRelationRoute = createRoute({
  method: "post",
  operationId: "createTaskRelation",
  path: "/",
  tags: ["Task Relations"],
  summary: "Create task relation",
  description:
    "Link two Tasks or Bugs with a blocks or related relation. Features do not have relations, so a Feature on either end of one is refused; the deprecated subtask type still puts a task into a Feature. Authorization is scoped to the source task's workspace.",
  middleware: [scopeToSourceTask, requireWorkItemPermission("update")] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: createTaskRelationBody } },
    },
  },
  responses: {
    200: jsonResponse("The created relation", taskRelationSchema),
    400: errorResponse(
      "Invalid body, a task linked to itself, or a Feature on either end of a blocks or related relation",
    ),
    403: errorResponse(
      "No access to the project, or missing update permission for the task's type (task, bug or feature)",
    ),
    404: errorResponse("Source or target task not found"),
    409: errorResponse("This relation already exists"),
  },
});

const deleteTaskRelationRoute = createRoute({
  method: "delete",
  operationId: "deleteTaskRelation",
  path: "/{id}",
  tags: ["Task Relations"],
  summary: "Delete task relation",
  description: "Remove a link between two tasks. Returns the deleted relation.",
  middleware: [scopeToRelation, requireWorkItemPermission("update")] as const,
  request: { params: taskRelationParam },
  responses: {
    200: jsonResponse("The deleted relation", taskRelationSchema),
    403: errorResponse(
      "No access to the project, or missing update permission for the task's type (task, bug or feature)",
    ),
    404: errorResponse("Task relation not found, or its source task is gone"),
  },
});

const taskRelation = apiRouter<BaseVariables & { workspaceId: string }>()
  .openapi(getProjectTaskRelationsRoute, async (c) =>
    c.json(
      await getProjectTaskRelations(
        c.req.valid("param").projectId,
        c.get("readableTypes") ?? [],
        c.req.valid("query").relationType,
      ),
      200,
    ),
  )
  .openapi(getTaskRelationsRoute, async (c) =>
    c.json(
      await getTaskRelations(
        c.req.valid("param").taskId,
        c.get("workspaceId"),
        c.get("userId"),
        c.get("readableTypes") ?? [],
      ),
      200,
    ),
  )
  .openapi(createTaskRelationRoute, async (c) => {
    const { sourceTaskId, targetTaskId, relationType } = c.req.valid("json");
    return c.json(
      await createTaskRelation({
        sourceTaskId,
        targetTaskId,
        relationType,
        userId: c.get("userId"),
        workspaceId: c.get("workspaceId"),
      }),
      200,
    );
  })
  .openapi(deleteTaskRelationRoute, async (c) =>
    c.json(
      await deleteTaskRelation(
        c.req.valid("param").id,
        c.get("userId"),
        c.get("workspaceId"),
      ),
      200,
    ),
  );

export default taskRelation;
