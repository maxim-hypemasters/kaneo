import {
  apiRouter,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { boundedRequestBody } from "../utils/bounded-request-body";
import { requireInstanceAdmin } from "../utils/require-instance-admin";
import { requireUserSession } from "../utils/require-user-session";
import { deleteGoogleSsoSettings } from "./delete-google-sso";
import { getGoogleSsoSettings } from "./get-google-sso";
import { googleSsoSettingsSchema } from "./response";
import { saveGoogleSsoSettings } from "./save-google-sso";
import { updateGoogleSsoBody } from "./schema";

const SETTINGS_BODY_BYTES = 8 * 1024;
const tags = ["Admin"];
const instanceAdmin = [requireUserSession, requireInstanceAdmin] as const;
const forbidden = errorResponse(
  "The caller is not an instance administrator or is authenticated with an API key",
);

// Mounted under /admin/google-sso.
const googleSso = apiRouter()
  .openapi(
    createRoute({
      method: "get",
      operationId: "getGoogleSsoSettings",
      path: "/",
      tags,
      summary: "Get Google sign-in settings",
      description:
        "The instance's Google sign-in settings: where the credentials come from, the client ID, the secret's last four characters, allowed domains, domain sign-up and auto-join. The secret itself is never returned. Requires an instance administrator session; API keys are rejected.",
      middleware: [...instanceAdmin],
      responses: {
        200: jsonResponse("Google sign-in settings", googleSsoSettingsSchema),
        403: forbidden,
      },
    }),
    async (c) => c.json(await getGoogleSsoSettings(), 200),
  )
  .openapi(
    createRoute({
      method: "put",
      operationId: "updateGoogleSsoSettings",
      path: "/",
      tags,
      summary: "Save Google sign-in settings",
      description:
        "Save the instance's Google sign-in settings. They apply to the next sign-in without a restart. The client secret is encrypted at rest and never returned; leave it out to keep the saved one. While GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set, only the domain, sign-up and auto-join settings can change. Domain sign-up and auto-join need at least one allowed domain.",
      middleware: [...instanceAdmin, boundedRequestBody(SETTINGS_BODY_BYTES)],
      request: {
        body: {
          required: true,
          content: { "application/json": { schema: updateGoogleSsoBody } },
        },
      },
      responses: {
        200: jsonResponse("The saved settings", googleSsoSettingsSchema),
        400: errorResponse(
          "Invalid body; GOOGLE_SSO_MANAGED_BY_ENV; GOOGLE_SSO_CREDENTIALS_REQUIRED; GOOGLE_SSO_DOMAINS_REQUIRED; GOOGLE_SSO_AUTO_JOIN_WORKSPACE_NOT_FOUND; GOOGLE_SSO_AUTO_JOIN_ROLE_INVALID",
        ),
        403: forbidden,
        413: errorResponse("Request body is too large"),
      },
    }),
    async (c) =>
      c.json(
        await saveGoogleSsoSettings(c.get("userId"), c.req.valid("json")),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: "delete",
      operationId: "deleteGoogleSsoSettings",
      path: "/",
      tags,
      summary: "Remove Google sign-in settings",
      description:
        "Remove the saved Google credentials, allowed domains, domain sign-up and auto-join. Google sign-in stays on only while GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. Linked Google accounts are kept.",
      middleware: [...instanceAdmin],
      responses: {
        200: jsonResponse(
          "The settings after removal",
          googleSsoSettingsSchema,
        ),
        403: forbidden,
      },
    }),
    async (c) => c.json(await deleteGoogleSsoSettings(), 200),
  );

export default googleSso;
