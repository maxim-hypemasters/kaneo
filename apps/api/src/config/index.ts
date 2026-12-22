import { getGoogleEnvCredentials } from "../google-sso/google-env-credentials";
import { resolveGoogleSso } from "../google-sso/resolve-google-sso";
import { apiRouter, createRoute, jsonResponse } from "../openapi";
import getSettings from "../utils/get-settings";
import { configSchema } from "./response";

// Mounted before the app-wide authenticateApiRequest middleware: the login
// screen reads it to decide which sign-in methods to render.
const getConfigRoute = createRoute({
  method: "get",
  operationId: "getConfig",
  path: "/",
  tags: ["Config"],
  summary: "Get config",
  description:
    "Public instance settings: which sign-in methods, registration paths, and features are enabled.",
  security: [],
  responses: {
    200: jsonResponse("Application settings", configSchema),
  },
});

// The login screen must render even when the database is unreachable, so a
// failed read falls back to the environment's Google credentials.
async function getGoogleSettings() {
  try {
    const { enabled, allowDomainSignUp } = await resolveGoogleSso();
    return {
      hasGoogleSignIn: enabled,
      hasGoogleDomainSignUp: enabled && allowDomainSignUp,
    };
  } catch (error) {
    console.error("Reading Google sign-in settings failed:", error);
    return {
      hasGoogleSignIn: getGoogleEnvCredentials() !== null,
      hasGoogleDomainSignUp: false,
    };
  }
}

const config = apiRouter().openapi(getConfigRoute, async (c) =>
  c.json({ ...getSettings(), ...(await getGoogleSettings()) }, 200),
);

export default config;
