import { eq } from "drizzle-orm";
import db from "../database";
import { googleSsoSettingTable, workspaceTable } from "../database/schema";
import { getGoogleEnvCredentials } from "./google-env-credentials";
import { googleCallbackUrl } from "./google-callback-url";
import type { GoogleSsoSettings } from "./response";
import { toGoogleSsoConfig } from "./resolve-google-sso";

export async function getGoogleSsoSettings(): Promise<GoogleSsoSettings> {
  const [row] = await db
    .select({
      setting: googleSsoSettingTable,
      workspaceName: workspaceTable.name,
    })
    .from(googleSsoSettingTable)
    .leftJoin(
      workspaceTable,
      eq(workspaceTable.id, googleSsoSettingTable.autoJoinWorkspaceId),
    )
    .where(eq(googleSsoSettingTable.id, "google"))
    .limit(1);
  const setting = row?.setting ?? null;
  const config = toGoogleSsoConfig(setting, getGoogleEnvCredentials());
  const fromDatabase = config.source === "database";

  return {
    source: config.source,
    saved: setting !== null,
    enabled: config.enabled,
    clientId: config.clientId || null,
    clientSecretHint: fromDatabase ? (setting?.clientSecretHint ?? null) : null,
    clientSecretUnreadable:
      fromDatabase &&
      Boolean(setting?.clientSecretCiphertext) &&
      config.clientSecret === "",
    allowedDomains: setting?.allowedDomains ?? [],
    allowDomainSignUp: setting?.allowDomainSignUp ?? false,
    autoJoin:
      setting?.autoJoinWorkspaceId && setting.autoJoinRole && row?.workspaceName
        ? {
            workspaceId: setting.autoJoinWorkspaceId,
            workspaceName: row.workspaceName,
            role: setting.autoJoinRole,
          }
        : null,
    callbackUrl: googleCallbackUrl(),
  };
}
