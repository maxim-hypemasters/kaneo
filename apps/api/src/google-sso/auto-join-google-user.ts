import { addWorkspaceMember } from "../workspace-members/add-workspace-member";
import { resolveGoogleSso } from "./resolve-google-sso";

/**
 * Adds a user who just signed up with Google to the configured workspace.
 * Never fails the sign-up: a deleted workspace or role is skipped and logged.
 */
export async function autoJoinGoogleUser(userId: string): Promise<void> {
  try {
    const { autoJoin } = await resolveGoogleSso();
    if (!autoJoin) return;
    await addWorkspaceMember({ ...autoJoin, userId });
  } catch (error) {
    console.error("Google sign-up auto-join failed:", error);
  }
}
