import { eq } from "drizzle-orm";
import db from "../database";
import { googleSsoSettingTable } from "../database/schema";
import { getGoogleSsoSettings } from "./get-google-sso";
import type { GoogleSsoSettings } from "./response";

/** Removes the saved credentials and policy; env credentials keep working. */
export async function deleteGoogleSsoSettings(): Promise<GoogleSsoSettings> {
  await db
    .delete(googleSsoSettingTable)
    .where(eq(googleSsoSettingTable.id, "google"));
  return getGoogleSsoSettings();
}
