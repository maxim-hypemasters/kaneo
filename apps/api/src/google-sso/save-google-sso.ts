import { eq } from "drizzle-orm";
import db from "../database";
import { googleSsoSettingTable, workspaceTable } from "../database/schema";
import { isAssignableWorkspaceRole } from "../admin/is-assignable-workspace-role";
import { googleSsoError } from "./errors";
import { getGoogleEnvCredentials } from "./google-env-credentials";
import {
  openGoogleClientSecret,
  sealGoogleClientSecret,
} from "./google-sso-secret-box";
import { getGoogleSsoSettings } from "./get-google-sso";
import { readGoogleSsoRow } from "./resolve-google-sso";
import type { GoogleSsoSettings } from "./response";
import type { UpdateGoogleSsoInput } from "./schema";

async function assertAutoJoinTarget(autoJoin: {
  workspaceId: string;
  role: string;
}) {
  const [workspace] = await db
    .select({ id: workspaceTable.id })
    .from(workspaceTable)
    .where(eq(workspaceTable.id, autoJoin.workspaceId))
    .limit(1);
  if (!workspace)
    throw googleSsoError("GOOGLE_SSO_AUTO_JOIN_WORKSPACE_NOT_FOUND");
  if (
    !(await isAssignableWorkspaceRole(db, autoJoin.workspaceId, autoJoin.role))
  )
    throw googleSsoError("GOOGLE_SSO_AUTO_JOIN_ROLE_INVALID");
}

/**
 * Saves the instance's Google sign-in settings. A new client secret is sealed
 * and only its last four characters are kept in the clear; without one, the
 * saved secret is kept.
 */
export async function saveGoogleSsoSettings(
  userId: string,
  input: UpdateGoogleSsoInput,
): Promise<GoogleSsoSettings> {
  const env = getGoogleEnvCredentials();
  if (env && (input.clientId !== undefined || input.clientSecret !== undefined))
    throw googleSsoError("GOOGLE_SSO_MANAGED_BY_ENV");

  const allowedDomains = [...new Set(input.allowedDomains)];
  if (
    (input.allowDomainSignUp || input.autoJoin) &&
    allowedDomains.length === 0
  )
    throw googleSsoError("GOOGLE_SSO_DOMAINS_REQUIRED");
  if (input.autoJoin) await assertAutoJoinTarget(input.autoJoin);

  const saved = await readGoogleSsoRow();
  const clientId = input.clientId ?? saved?.clientId;
  const savedSecret = saved?.clientSecretCiphertext
    ? openGoogleClientSecret(saved.clientSecretCiphertext)
    : null;
  const hasSecret = input.clientSecret !== undefined || savedSecret !== null;
  if (!env && input.enabled && !(clientId && hasSecret))
    throw googleSsoError("GOOGLE_SSO_CREDENTIALS_REQUIRED");

  const values = {
    enabled: input.enabled,
    ...(input.clientId === undefined ? {} : { clientId: input.clientId }),
    ...(input.clientSecret === undefined
      ? {}
      : {
          clientSecretCiphertext: sealGoogleClientSecret(input.clientSecret),
          clientSecretHint: `…${input.clientSecret.slice(-4)}`,
        }),
    allowedDomains,
    allowDomainSignUp: input.allowDomainSignUp,
    autoJoinWorkspaceId: input.autoJoin?.workspaceId ?? null,
    autoJoinRole: input.autoJoin?.role ?? null,
    updatedByUserId: userId,
    updatedAt: new Date(),
  };
  await db
    .insert(googleSsoSettingTable)
    .values({ id: "google", ...values })
    .onConflictDoUpdate({ target: googleSsoSettingTable.id, set: values });

  return getGoogleSsoSettings();
}
