import { WORK_ITEM_TYPES } from "@kaneo/permissions";
import {
  and,
  eq,
  inArray,
  notInArray,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import db from "../database";
import {
  notificationTable,
  userTable,
  workspaceRoleTable,
  workspaceUserTable,
} from "../database/schema";
import { projectAccessCondition } from "../project-access/project-access-condition";
import { TIME_OFF_NOTIFICATION_TYPES } from "../time-off/time-off-notification-types";
import { hasInstanceAdminRole } from "../utils/instance-admin-role";
import { type PermissionMap, rolesAllow } from "../utils/role-permissions";
import { splitRoles } from "../utils/split-roles";
import { notBannedCondition } from "../utils/user-ban";
import { workspacePermissionGrants } from "../utils/workspace-permission-grants";
import { documentResourceProjectId } from "./document-resource";
import {
  type NotificationReadResource,
  notificationReadPermission,
  notificationReadResources,
} from "./read-permission";
import { scopeHiddenNotificationTypes } from "./scope-hidden-notification-types";

// The workspaces where the caller may read each kind of resource.
type ReadGrants = Record<NotificationReadResource, string[]>;

// Membership, rather than public visibility or global admin privileges, defines
// who may be subscribed to private task and test case activity. Use the same predicate when
// creating, reading and delivering notifications, including historical rows.
// `readGrants` adds the reader's current role and key permissions; without it
// the caller checks them itself.
function notificationResourceAccess(
  userId: string,
  resourceId: string | null | SQLWrapper,
  resourceType: string | null | SQLWrapper,
  readGrants?: ReadGrants,
) {
  const readable = (resource: NotificationReadResource) =>
    readGrants
      ? inArray(sql`notification_project.workspace_id`, readGrants[resource])
      : sql`true`;
  const workspaceRead = readGrants
    ? sql`CASE WHEN ${inArray(notificationTable.type, [...TIME_OFF_NOTIFICATION_TYPES])}
        THEN ${inArray(sql`notification_member.workspace_id`, readGrants.time_off)}
        ELSE ${inArray(sql`notification_member.workspace_id`, readGrants.workspace)}
      END`
    : sql`true`;
  // A task row's type is its permission resource.
  const workItemRead = sql.join(
    WORK_ITEM_TYPES.map(
      (type) => sql`(notification_task.type = ${type} AND ${readable(type)})`,
    ),
    sql` OR `,
  );
  return sql<boolean>`(
    (${resourceId}::text IS NULL AND ${resourceType}::text IS NULL)
    OR (${resourceType}::text = 'task' AND EXISTS (
      SELECT 1 FROM task AS notification_task
      JOIN project AS notification_project ON notification_project.id = notification_task.project_id
      JOIN workspace_member AS notification_member ON notification_member.workspace_id = notification_project.workspace_id
      WHERE notification_task.id = ${resourceId} AND notification_member.user_id = ${userId}
        AND ${projectAccessCondition(userId, sql`notification_project.id`)}
        AND (${workItemRead})
    ))
    OR (${resourceType}::text = 'test_case' AND EXISTS (
      SELECT 1 FROM test_case AS notification_test_case
      JOIN project AS notification_project ON notification_project.id = notification_test_case.project_id
      JOIN workspace_member AS notification_member ON notification_member.workspace_id = notification_project.workspace_id
      WHERE notification_test_case.id = ${resourceId} AND notification_member.user_id = ${userId}
        AND ${projectAccessCondition(userId, sql`notification_project.id`)}
        AND ${readable("test_case")}
    ))
    OR (${resourceType}::text = 'workspace' AND EXISTS (
      SELECT 1 FROM workspace_member AS notification_member
      WHERE notification_member.workspace_id = ${resourceId} AND notification_member.user_id = ${userId}
        AND ${workspaceRead}
    ))
    OR (${resourceType}::text IN ('project_document', 'feature_document') AND EXISTS (
      SELECT 1 FROM project AS notification_project
      JOIN workspace_member AS notification_member ON notification_member.workspace_id = notification_project.workspace_id
      WHERE notification_project.id = ${documentResourceProjectId(resourceId, resourceType)}
        AND notification_member.user_id = ${userId}
        AND ${projectAccessCondition(userId, sql`notification_project.id`)}
        AND CASE ${resourceType}::text
          WHEN 'project_document' THEN ${readable("document")}
          ELSE ${readable("feature")}
        END
    ))
  )`;
}

// Apply current role and key grants in SQL before list limits or UPDATE RETURNING.
// One batch covers every involved workspace, regardless of notification count.
export async function notificationReadAccess(
  userId: string,
  resourceId: string | null | SQLWrapper,
  resourceType: string | null | SQLWrapper,
  apiKeyPermissions?: PermissionMap | null,
  workspaceId?: string,
) {
  const grants = await workspacePermissionGrants(userId, {
    apiKeyPermissions,
    workspaceIds: workspaceId ? [workspaceId] : undefined,
  });
  const readGrants = Object.fromEntries(
    notificationReadResources.map((resource) => [
      resource,
      grants.workspaceIds.filter((id) =>
        grants.allows(id, { [resource]: ["read"] }),
      ),
    ]),
  ) as ReadGrants;
  // Some kinds, such as time off notices, need more than their resource's read
  // permission from a scoped key.
  const hiddenTypes = scopeHiddenNotificationTypes(apiKeyPermissions);
  return and(
    notificationResourceAccess(userId, resourceId, resourceType, readGrants),
    hiddenTypes.length > 0
      ? notInArray(notificationTable.type, hiddenTypes)
      : undefined,
  );
}

export async function canReceiveResourceNotification(
  userId: string,
  resourceId?: string | null,
  resourceType?: string | null,
  database: Pick<typeof db, "select"> = db,
  notificationType?: string | null,
) {
  const id = resourceId ?? null;
  const type = resourceType ?? null;
  // Keep creation/delivery authorization to one SELECT, including when the
  // caller injects a transaction. Joining the current resource's role rows
  // avoids adding grant lookups for every recipient or scheduled reminder.
  const workspaceId = sql<string>`CASE ${type}::text
    WHEN 'workspace' THEN ${id}::text
    WHEN 'task' THEN (
      SELECT recipient_project.workspace_id FROM task AS recipient_task
      JOIN project AS recipient_project ON recipient_project.id = recipient_task.project_id
      WHERE recipient_task.id = ${id}
    )
    WHEN 'test_case' THEN (
      SELECT recipient_project.workspace_id FROM test_case AS recipient_test_case
      JOIN project AS recipient_project ON recipient_project.id = recipient_test_case.project_id
      WHERE recipient_test_case.id = ${id}
    )
    ELSE (
      SELECT recipient_project.workspace_id FROM project AS recipient_project
      WHERE recipient_project.id = ${documentResourceProjectId(id, type)}
    )
  END`;
  const taskType = sql<string | null>`(
    SELECT recipient_task.type FROM task AS recipient_task
    WHERE ${type}::text = 'task' AND recipient_task.id = ${id}
  )`;
  const rows = await database
    .select({
      id: userTable.id,
      instanceRole: userTable.role,
      memberRole: workspaceUserTable.role,
      storedRole: workspaceRoleTable.role,
      permission: workspaceRoleTable.permission,
      taskType,
    })
    .from(userTable)
    .leftJoin(
      workspaceUserTable,
      and(
        eq(workspaceUserTable.userId, userTable.id),
        eq(workspaceUserTable.workspaceId, workspaceId),
      ),
    )
    .leftJoin(
      workspaceRoleTable,
      eq(workspaceRoleTable.workspaceId, workspaceUserTable.workspaceId),
    )
    .where(
      and(
        eq(userTable.id, userId),
        notBannedCondition(),
        notificationResourceAccess(userId, id, type),
      ),
    );
  if (!rows.length) return false;
  if (!id && !type) return true;
  if (hasInstanceAdminRole(rows[0]?.instanceRole)) return true;
  return rolesAllow(
    splitRoles(rows[0]?.memberRole),
    rows.flatMap((row) =>
      row.storedRole
        ? [{ role: row.storedRole, permission: row.permission }]
        : [],
    ),
    notificationReadPermission({
      type: notificationType,
      resourceType: type,
      taskType: rows[0]?.taskType,
    }),
  );
}
