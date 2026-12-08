import { eq } from "drizzle-orm";
import db from "../database";
import { googleSsoSettingTable } from "../database/schema";
import { getGoogleEnvCredentials } from "./google-env-credentials";
import { openGoogleClientSecret } from "./google-sso-secret-box";

export type GoogleSsoRow = typeof googleSsoSettingTable.$inferSelect;

export type GoogleSsoConfig = {
  source: "env" | "database" | "none";
  enabled: boolean;
  clientId: string;
  /** Empty when none is saved or the saved one can no longer be opened. */
  clientSecret: string;
  allowedDomains: string[];
  allowDomainSignUp: boolean;
  autoJoin: { workspaceId: string; role: string } | null;
};

/**
 * The Google sign-in settings in effect: credentials from the environment
 * when set, otherwise from the admin page. Sign-up and auto-join only apply
 * with at least one allowed domain, so neither can open the instance to any
 * Google account.
 */
export function toGoogleSsoConfig(
  row: GoogleSsoRow | null,
  env: ReturnType<typeof getGoogleEnvCredentials>,
): GoogleSsoConfig {
  const allowedDomains = row?.allowedDomains ?? [];
  const restricted = allowedDomains.length > 0;
  const policy = {
    allowedDomains,
    allowDomainSignUp: restricted && row?.allowDomainSignUp === true,
    autoJoin:
      restricted && row?.autoJoinWorkspaceId && row.autoJoinRole
        ? { workspaceId: row.autoJoinWorkspaceId, role: row.autoJoinRole }
        : null,
  };

  if (env) return { source: "env", enabled: true, ...env, ...policy };
  if (!row) {
    return {
      source: "none",
      enabled: false,
      clientId: "",
      clientSecret: "",
      ...policy,
    };
  }

  const clientId = row.clientId ?? "";
  const clientSecret = row.clientSecretCiphertext
    ? (openGoogleClientSecret(row.clientSecretCiphertext) ?? "")
    : "";
  return {
    source: "database",
    enabled: row.enabled && clientId !== "" && clientSecret !== "",
    clientId,
    clientSecret,
    ...policy,
  };
}

export async function readGoogleSsoRow(): Promise<GoogleSsoRow | null> {
  const [row] = await db
    .select()
    .from(googleSsoSettingTable)
    .where(eq(googleSsoSettingTable.id, "google"))
    .limit(1);
  return row ?? null;
}

export async function resolveGoogleSso(): Promise<GoogleSsoConfig> {
  return toGoogleSsoConfig(await readGoogleSsoRow(), getGoogleEnvCredentials());
}
