import { and, desc, eq, sql } from "drizzle-orm";
import db from "../../database";
import {
  notificationTable,
  projectTable,
  taskTable,
  workspaceTable,
} from "../../database/schema";

import type { PermissionMap } from "../../utils/role-permissions";
import { documentResourceProjectId } from "../document-resource";
import { notificationReadAccess } from "../resource-access";
import { notificationWorkspaceFilter } from "../workspace-filter";

async function getNotifications(
  userId: string,
  workspaceId?: string,
  apiKeyPermissions?: PermissionMap | null,
) {
  const access = await notificationReadAccess(
    userId,
    notificationTable.resourceId,
    notificationTable.resourceType,
    apiKeyPermissions,
    workspaceId,
  );
  const rows = await db
    .select({
      notification: notificationTable,
      taskType: taskTable.type,
      projectId: projectTable.id,
      workspaceId: workspaceTable.id,
    })
    .from(notificationTable)
    .leftJoin(
      taskTable,
      and(
        eq(notificationTable.resourceId, taskTable.id),
        eq(notificationTable.resourceType, "task"),
      ),
    )
    // A task's project, or the project of the page or Feature document a
    // comment notification points at.
    .leftJoin(
      projectTable,
      eq(
        projectTable.id,
        sql`coalesce(${taskTable.projectId}, ${documentResourceProjectId(
          notificationTable.resourceId,
          notificationTable.resourceType,
        )})`,
      ),
    )
    .leftJoin(workspaceTable, eq(projectTable.workspaceId, workspaceTable.id))
    .where(
      and(
        eq(notificationTable.userId, userId),
        notificationWorkspaceFilter(workspaceId),
        access,
      ),
    )
    .orderBy(desc(notificationTable.createdAt))
    .limit(50);

  return rows.map(({ notification, taskType, projectId, workspaceId }) => {
    if (!projectId && !workspaceId) {
      return { ...notification, taskType };
    }

    const existing =
      notification.eventData &&
      typeof notification.eventData === "object" &&
      !Array.isArray(notification.eventData)
        ? (notification.eventData as Record<string, unknown>)
        : {};

    return {
      ...notification,
      taskType,
      eventData: {
        ...existing,
        projectId: projectId ?? existing.projectId ?? null,
        workspaceId: workspaceId ?? existing.workspaceId ?? null,
      },
    };
  });
}

export default getNotifications;
