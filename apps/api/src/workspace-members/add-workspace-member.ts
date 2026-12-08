import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../database";
import { userTable, workspaceUserTable } from "../database/schema";
import { isAssignableWorkspaceRole } from "../admin/is-assignable-workspace-role";
import { lockWorkspace } from "../admin/lock-workspace";
import { clearMemberProjectAccess } from "../project-access/clear-member-project-access";
import { handleMemberAdded } from "./handle-member-added";

/**
 * Adds an existing user to a workspace with an assignable role (never owner).
 * They start with access to every project.
 */
export async function addWorkspaceMember(request: {
  workspaceId: string;
  userId: string;
  role: string;
}): Promise<void> {
  const { workspaceId, userId, role } = request;

  await db.transaction(async (tx) => {
    const members = await lockWorkspace(tx, workspaceId);
    const [user] = await tx
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .limit(1);
    if (!user) {
      throw new HTTPException(404, { message: "User not found" });
    }
    if (members.some((member) => member.userId === userId)) {
      throw new HTTPException(409, {
        message: "This user is already a member of the workspace",
      });
    }
    if (!(await isAssignableWorkspaceRole(tx, workspaceId, role))) {
      throw new HTTPException(400, {
        message:
          "Unknown role. To make someone the owner, add them and then transfer ownership",
      });
    }

    await clearMemberProjectAccess(workspaceId, userId, tx);
    await tx
      .insert(workspaceUserTable)
      .values({ workspaceId, userId, role, joinedAt: new Date() });
  });

  await handleMemberAdded(workspaceId, userId);
}
