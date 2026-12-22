import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import {
  apiRouter,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { workspacePermissionChecker } from "../utils/require-workspace-permission";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import globalSearch from "./controllers/global-search";
import { requireSearchPermission } from "./require-search-permission";
import { searchResponseSchema } from "./response";
import { searchQuery } from "./schema";

const globalSearchRoute = createRoute({
  method: "get",
  operationId: "globalSearch",
  path: "/",
  tags: ["Search"],
  summary: "Global search",
  description:
    "Search across Tasks, Bugs, Features, projects, workspaces, comments, activities, Feature documents and project pages in one workspace. Results are ranked by relevance and returned as a single flat list, each entry tagged with its `type`. Comment and activity results carry the `taskId` and `taskType` of the item they belong to. Items of a kind the caller may not read are left out, and project pages are `document` results without a `featureId`, included only with document:read.",
  middleware: [workspaceAccess.fromQuery(), requireSearchPermission] as const,
  request: { query: searchQuery },
  responses: {
    200: jsonResponse("Ranked search results", searchResponseSchema),
    400: errorResponse(
      "Invalid query, or workspace ID could not be determined",
    ),
    403: errorResponse("Missing read permission for the requested search type"),
    404: errorResponse("Workspace not found"),
  },
});

const search = apiRouter().openapi(globalSearchRoute, async (c) => {
  const { q, type, workspaceId, projectId, limit, userEmail } =
    c.req.valid("query");
  const allows = await workspacePermissionChecker(c);

  return c.json(
    await globalSearch({
      query: q,
      userId: c.get("userId"),
      userEmail,
      type,
      workspaceId,
      projectId,
      limit,
      readableTypes: WORK_ITEM_TYPES.filter((itemType) =>
        allows({ [itemType]: ["read"] }),
      ),
      includeProjectPages: allows({ document: ["read"] }),
    }),
    200,
  );
});

export default search;
