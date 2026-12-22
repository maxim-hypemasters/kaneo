import { taskScheduleSource } from "../../task/schedule-source";
import type { WorkItemType } from "@kaneo/permissions";
import { and, eq, inArray, or } from "drizzle-orm";
import db from "../../database";
import {
  projectTable,
  taskRelationTable,
  taskTable,
  userTable,
} from "../../database/schema";
import { projectAccessCondition } from "../../project-access/project-access-condition";
import { taskIsCompleted } from "../../task/task-is-completed";
import type { TaskType } from "../../task/task-type";
import { featureLinksOf } from "../feature-links";

async function getTaskRelations(
  taskId: string,
  workspaceId: string,
  userId: string,
  types: WorkItemType[],
) {
  const relations = [
    ...(await db
      .select({
        id: taskRelationTable.id,
        sourceTaskId: taskRelationTable.sourceTaskId,
        targetTaskId: taskRelationTable.targetTaskId,
        relationType: taskRelationTable.relationType,
        createdAt: taskRelationTable.createdAt,
      })
      .from(taskRelationTable)
      .where(
        or(
          eq(taskRelationTable.sourceTaskId, taskId),
          eq(taskRelationTable.targetTaskId, taskId),
        ),
      )),
    ...(await featureLinksOf(taskId)),
  ];

  const taskIds = new Set<string>();
  for (const rel of relations) {
    taskIds.add(rel.sourceTaskId);
    taskIds.add(rel.targetTaskId);
  }

  const tasks = new Map<
    string,
    {
      id: string;
      title: string;
      type: TaskType;
      milestoneId: string | null;
      estimateSeconds: number | null;
      scheduleSource: "legacy" | "applied" | "none";
      startDate: Date | null;
      dueDate: Date | null;
      status: string | null;
      isCompleted: boolean;
      priority: string | null;
      number: number | null;
      projectId: string;
      userId: string | null;
      assigneeName: string | null;
    }
  >();

  if (taskIds.size > 0) {
    const taskRows = await db
      .select({
        id: taskTable.id,
        title: taskTable.title,
        type: taskTable.type,
        milestoneId: taskTable.milestoneId,
        startDate: taskTable.startDate,
        dueDate: taskTable.dueDate,
        estimateSeconds: taskTable.estimateSeconds,
        scheduleSource: taskScheduleSource,
        status: taskTable.status,
        isCompleted: taskIsCompleted,
        priority: taskTable.priority,
        number: taskTable.number,
        projectId: taskTable.projectId,
        userId: taskTable.userId,
        assigneeName: userTable.name,
      })
      .from(taskTable)
      .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
      .leftJoin(userTable, eq(taskTable.userId, userTable.id))
      .where(
        and(
          inArray(taskTable.id, [...taskIds]),
          inArray(taskTable.type, types),
          eq(projectTable.workspaceId, workspaceId),
          projectAccessCondition(userId, projectTable.id),
        ),
      );

    for (const task of taskRows) {
      tasks.set(task.id, task);
    }
  }

  return relations
    .filter((rel) => tasks.has(rel.sourceTaskId) && tasks.has(rel.targetTaskId))
    .map((rel) => ({
      ...rel,
      sourceTask: tasks.get(rel.sourceTaskId) ?? null,
      targetTask: tasks.get(rel.targetTaskId) ?? null,
    }));
}

export default getTaskRelations;
