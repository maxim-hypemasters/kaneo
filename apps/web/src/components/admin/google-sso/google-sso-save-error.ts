export type GoogleSsoSaveErrorField =
  | "clientId"
  | "clientSecret"
  | "domains"
  | "autoJoin"
  | "form";

export type GoogleSsoSaveError = {
  field: GoogleSsoSaveErrorField;
  messageKey: string;
};

const PREFIX = "settings:adminAuthentication.errors";

const BY_CODE: Record<string, GoogleSsoSaveError> = {
  GOOGLE_SSO_CREDENTIALS_REQUIRED: {
    field: "clientSecret",
    messageKey: `${PREFIX}.credentialsRequired`,
  },
  GOOGLE_SSO_DOMAINS_REQUIRED: {
    field: "domains",
    messageKey: `${PREFIX}.domainsRequired`,
  },
  GOOGLE_SSO_AUTO_JOIN_WORKSPACE_NOT_FOUND: {
    field: "autoJoin",
    messageKey: `${PREFIX}.workspaceNotFound`,
  },
  GOOGLE_SSO_AUTO_JOIN_ROLE_INVALID: {
    field: "autoJoin",
    messageKey: `${PREFIX}.roleInvalid`,
  },
  GOOGLE_SSO_MANAGED_BY_ENV: {
    field: "form",
    messageKey: `${PREFIX}.managedByEnv`,
  },
};

const BY_ISSUE_PATH: [string, GoogleSsoSaveError][] = [
  [
    "body.clientId",
    { field: "clientId", messageKey: `${PREFIX}.clientIdFormat` },
  ],
  [
    "body.clientSecret",
    { field: "clientSecret", messageKey: `${PREFIX}.clientSecretFormat` },
  ],
  [
    "body.allowedDomains",
    { field: "domains", messageKey: `${PREFIX}.domainFormat` },
  ],
  ["body.autoJoin", { field: "autoJoin", messageKey: `${PREFIX}.roleInvalid` }],
];

const FALLBACK: GoogleSsoSaveError = {
  field: "form",
  messageKey: `${PREFIX}.saveFailed`,
};

function readDetails(error: unknown) {
  if (typeof error !== "object" || error === null) return { paths: [] };
  const { code, issues } = error as { code?: unknown; issues?: unknown };
  return {
    code: typeof code === "string" ? code : undefined,
    paths: Array.isArray(issues)
      ? issues.flatMap((issue: { path?: unknown }) =>
          typeof issue?.path === "string" ? [issue.path] : [],
        )
      : [],
  };
}

// Maps a failed save to a static message and the field it belongs to. The
// server's text is never shown, so every message stays translatable.
export function getGoogleSsoSaveError(error: unknown): GoogleSsoSaveError {
  const { code, paths } = readDetails(error);
  if (code && BY_CODE[code]) return BY_CODE[code];
  for (const path of paths) {
    const match = BY_ISSUE_PATH.find(
      ([prefix]) => path === prefix || path.startsWith(`${prefix}.`),
    );
    if (match) return match[1];
  }
  return FALLBACK;
}
