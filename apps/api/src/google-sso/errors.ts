import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ApiError } from "../errors/api-error";

const GOOGLE_SSO_ERRORS = {
  GOOGLE_SSO_MANAGED_BY_ENV: [
    400,
    "The client ID and secret come from GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; change them there",
  ],
  GOOGLE_SSO_CREDENTIALS_REQUIRED: [
    400,
    "Enter a client ID and client secret before turning Google sign-in on",
  ],
  GOOGLE_SSO_DOMAINS_REQUIRED: [
    400,
    "Add at least one allowed domain before allowing sign-up or auto-join",
  ],
  GOOGLE_SSO_AUTO_JOIN_WORKSPACE_NOT_FOUND: [
    400,
    "The auto-join workspace doesn't exist",
  ],
  GOOGLE_SSO_AUTO_JOIN_ROLE_INVALID: [
    400,
    "The auto-join role isn't a role of that workspace, or is owner",
  ],
} as const satisfies Record<string, readonly [ContentfulStatusCode, string]>;

export type GoogleSsoErrorCode = keyof typeof GOOGLE_SSO_ERRORS;

export function googleSsoError(code: GoogleSsoErrorCode): ApiError {
  const [status, message] = GOOGLE_SSO_ERRORS[code];
  return new ApiError(status, { code, message });
}
