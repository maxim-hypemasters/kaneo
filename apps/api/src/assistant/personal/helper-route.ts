import {
  apiRouter,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../../openapi";
import { boundedRequestBody } from "../../utils/bounded-request-body";
import { requireAssistantEnabled } from "../middleware/require-assistant-enabled";
import { requireJsonContentType } from "../middleware/require-json-content-type";
import { exchange } from "./exchange";
import { helperRequest, helperResponse } from "./schema";

const smallBody = boundedRequestBody(1024);
const replyBody = boundedRequestBody(512 * 1024);

export const helperRoute = apiRouter().openapi(
  createRoute({
    method: "post",
    path: "/",
    tags: ["Assistant"],
    operationId: "exchangeAssistantCall",
    summary: "Pair a personal chat helper or exchange a model call",
    description:
      "Requires a one-use pairing code for pair, then the returned personal helper token. Poll claims one request, check detects cancellation, finish answers it once (null on failure). The token cannot initiate chats or execute tools.",
    security: [{ chatHelper: [] }],
    middleware: [
      requireAssistantEnabled,
      requireJsonContentType,
      (c, next) =>
        Number(c.req.header("content-length")) <= 1024
          ? smallBody(c, next)
          : replyBody(c, next),
    ],
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: helperRequest } },
      },
    },
    responses: {
      200: jsonResponse(
        "Paired, claimed a call, or reported activity",
        helperResponse,
      ),
      400: errorResponse("Invalid request"),
      401: errorResponse("Invalid or expired helper credential"),
      404: errorResponse("ASSISTANT_DISABLED"),
      413: errorResponse("Request too large"),
    },
  }),
  async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await exchange(c.req.header("Authorization"), c.req.valid("json")),
      200,
    );
  },
);
