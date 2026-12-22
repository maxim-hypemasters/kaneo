import { estimateSecondsSchema } from "./estimate";
import { pagingNumber, z } from "../openapi";
import { MAX_TASK_POSITION } from "./controllers/next-task-position";
import { TICKET_ID_PATTERN } from "./ticket-id";
import { VALID_PRIORITIES } from "./validate-task-fields";
import { TASK_TYPES } from "./task-type";
import { featureCompositionSchema } from "./feature-composition-schema";
import { planningTimeZone } from "../scheduling/schema";
import {
  transferFeatureDocumentSchema,
  transferFeatureUpdateSchema,
} from "./transfers/feature-content-schema";
import {
  planningSnapshotSchema,
  transferReleaseSchema,
  scheduleSnapshotSchema,
  transferMilestoneSchema,
} from "./transfers/schema";

export const taskTypeBody = z.enum(TASK_TYPES);

export const taskParam = z.object({ id: z.string() });

export const ticketIdParam = z.object({
  ticketId: z
    .string()
    .max(128)
    .refine((value) => TICKET_ID_PATTERN.test(value), "Invalid task ticket ID")
    .openapi({
      description: "Project key and task number, e.g. KAN-12.",
    }),
});

export const ticketIdQuery = z.object({
  workspaceId: z.string().min(1).optional().openapi({
    description: "Select a workspace if the ticket ID exists in more than one.",
  }),
  workspaceSlug: z.string().min(1).max(128).optional().openapi({
    description: "Select a workspace by its slug instead of its ID.",
  }),
  projectId: z.string().min(1).optional().openapi({
    description: "Select a project if the ticket ID exists more than once.",
  }),
});

export const projectIdParam = z.object({ projectId: z.string() });

export const assignedTasksQuery = z.object({
  workspaceId: z.string().min(1),
  countOnly: z.enum(["true", "false"]).optional().openapi({
    description:
      "Return only the total, with an empty tasks array, without loading task rows or labels.",
  }),
});

const priority = z.enum(VALID_PRIORITIES);

// Required object of optional filters: a RouteParameter cannot itself be optional.
export const listTasksQuery = z.object({
  type: taskTypeBody.optional().openapi({
    description: "Only items of this type, filtered before pagination.",
  }),
  featureId: z.string().min(1).optional().openapi({
    description:
      "A Feature id, or none for items without a Feature. Applied before pagination.",
  }),
  milestoneId: z.string().min(1).optional().openapi({
    description:
      "A Milestone id, or none for items without a milestone. Applied before pagination.",
  }),
  status: z.string().optional(),
  priority: z.string().optional(),
  assigneeId: z.string().optional(),
  // Number("abc") is NaN, which used to reach the limit/offset clause unchecked.
  page: pagingNumber(1, 1_000_000).optional(),
  relatedPage: pagingNumber(1, 1_000_000).optional(),
  limit: pagingNumber(1, 100).optional(),
  sortBy: z
    .enum(["createdAt", "priority", "dueDate", "position", "title", "number"])
    .optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  dueBefore: z.string().optional(),
  dueAfter: z.string().optional(),
  releaseId: z.string().min(1).optional().openapi({
    description:
      "Only Tasks and Bugs in this release, or none for those in no release.",
  }),
});

// The zone a date was picked in, so the server reads the same calendar day.
const dayTimeZone = planningTimeZone.optional().openapi({
  description:
    "IANA timezone whose calendar days these dates name, used to check them against the assignee's days away (approved time off and public holidays). HypeHub's web app sends the browser's. Defaults to the project's planning timezone, then UTC.",
});

export const bulkUpdateBody = z.object({
  taskIds: z.array(z.string()).min(1),
  operation: z.enum([
    "updateStatus",
    "updatePriority",
    "updateAssignee",
    "delete",
    "addLabel",
    "removeLabel",
    "updateEstimate",
    "updateDueDate",
  ]),
  value: z.string().nullable().optional().openapi({
    description:
      "The new value for the chosen operation. Unused by `delete`; null clears an assignee or estimate; estimates are canonical seconds in whole minutes.",
  }),
  timeZone: planningTimeZone.optional().openapi({
    description:
      "Used by updateDueDate and updateAssignee: the IANA timezone whose calendar days the dates name, to check them against the assignee's days away (approved time off and public holidays). HypeHub's web app sends the browser's. Defaults to each project's planning timezone, then UTC.",
  }),
});

export const createTaskBody = z
  .object({
    title: z.string(),
    description: z.string(),
    estimateSeconds: estimateSecondsSchema.optional(),
    priority: priority.optional(),
    status: z
      .string()
      .optional()
      .openapi({ description: "The target column's slug." }),
    userId: z.string().optional().openapi({ description: "Assignee, if any." }),
    draftAssetIds: z.array(z.string()).max(100).optional(),
    customFields: z
      .array(z.object({ fieldId: z.string(), value: z.string() }))
      .optional(),
    type: taskTypeBody.optional().openapi({ description: "Defaults to task." }),
    featureId: z.string().min(1).optional().openapi({
      description: "Create the task inside this feature of the project.",
    }),
    milestoneId: z.string().min(1).nullable().optional().openapi({
      description:
        "A milestone belonging to the selected Feature. Does not change Feature membership.",
    }),
    releaseId: z.string().min(1).nullable().optional().openapi({
      description:
        "A release of the project, or null for none. Omitted, the task starts in its milestone's release, or in none.",
    }),
    featureComposition: featureCompositionSchema.optional().openapi({
      description:
        "Feature-only milestone and Task/Bug drafts, saved atomically with the new Feature. Existing work must have no Feature. Milestones additionally require milestone:create, existing links update permission for their type, and drafts create permission for their type; non-null milestone leads require task:assign.",
    }),
  })
  .strict()
  .refine(
    (body) => body.featureComposition === undefined || body.type === "feature",
    {
      message: "Creation drafts are only supported for Features",
      path: ["featureComposition"],
    },
  );

export const updateTaskBody = z
  .object({
    title: z.string(),
    description: z.string().optional().openapi({
      description:
        "Omit to preserve the existing description when updating a list summary.",
    }),
    estimateSeconds: estimateSecondsSchema.optional(),
    startDate: z.string().nullable().optional().openapi({
      description:
        "An ISO date or date-time; null clears it. Omit to keep the current start date. Changing it by hand takes planned work off its estimate until the next Apply.",
    }),
    dueDate: z.string().nullable().optional().openapi({
      description:
        "An ISO date or date-time; null clears it. Omit to keep the current due date. Changing it by hand takes planned work off its estimate until the next Apply.",
    }),
    priority: priority.nullable().optional(),
    status: z.string().nullable().optional(),
    projectId: z.string(),
    position: z.number().int().min(0).max(MAX_TASK_POSITION),
    userId: z.string().optional(),
    timeZone: dayTimeZone,
  })
  .strict();

export const moveTaskBody = z.object({
  destinationProjectId: z.string(),
  destinationStatus: z.string().optional().openapi({
    description: "Defaults to the destination project's first column.",
  }),
});

export const importTasksBody = z.object({
  version: z
    .union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
    .optional()
    .openapi({
      description:
        "Version 5 also preserves Feature documents and authored update snapshots. Versions 2/3/4 and legacy per-task imports remain accepted. Imported schedules are never approved plans.",
    }),
  milestones: z.array(transferMilestoneSchema).optional(),
  releases: z.array(transferReleaseSchema).optional(),
  featureDocuments: z.array(transferFeatureDocumentSchema).optional(),
  featureUpdates: z.array(transferFeatureUpdateSchema).optional(),
  tasks: z.array(
    z.object({
      key: z.string().min(1).optional(),
      featureKey: z.string().min(1).nullable().optional(),
      milestoneKey: z.string().min(1).nullable().optional(),
      releaseKey: z.string().min(1).nullable().optional(),
      archivedAt: z.string().datetime().nullable().optional(),
      planningSnapshots: z.array(planningSnapshotSchema).optional(),
      estimateSeconds: estimateSecondsSchema.optional(),
      legacyStartDate: z.string().datetime().nullable().optional(),
      legacyDueDate: z.string().datetime().nullable().optional(),
      scheduleSnapshots: z.array(scheduleSnapshotSchema).optional(),
      labels: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(255),
            color: z.string().max(64),
          }),
        )
        .optional(),
      title: z.string(),
      type: taskTypeBody
        .optional()
        .openapi({ description: "Defaults to task for older exports." }),
      description: z.string().optional(),
      status: z.string().nullable().optional(),
      priority: z.string().nullable().optional(),
      startDate: z.string().nullable().optional(),
      dueDate: z.string().nullable().optional(),
      userId: z.string().nullable().optional(),
    }),
  ),
});

export const updateStatusBody = z.object({ status: z.string() });
export const updatePriorityBody = z.object({ priority });
export const updateAssigneeBody = z.object({
  userId: z.string().nullable().openapi({ description: "Null unassigns." }),
  timeZone: dayTimeZone,
});
export const updateDueDateBody = z.object({
  dueDate: z.string().nullable().optional().openapi({
    description: "An ISO date or date-time. Null, empty or omitted clears it.",
  }),
  timeZone: dayTimeZone,
});
export const moveTaskScheduleBody = z
  .object({
    start: z.string().datetime({ offset: true }).openapi({
      description:
        "Where the moved work starts. Planned work is laid out again through working hours from here.",
    }),
    end: z.string().datetime({ offset: true }).openapi({
      description:
        "Where the moved span ends. Used as the due date of unplanned work; planned work keeps its effort, so it may finish later.",
    }),
    exact: z.boolean().optional().openapi({
      description:
        "Set the span by hand, as resizing a bar in Gantt does: the work takes `start` and `end` exactly as its start and due dates, and planned work stops following its estimate until the next Apply.",
    }),
    userId: z.string().nullable().optional().openapi({
      description:
        "Also reassign, as dropping the bar on another assignee lane in Gantt does. Null unassigns; omit to keep the assignee. A different assignee needs task:assign. Planned work keeps its planned assignee until the next Apply.",
    }),
    timeZone: dayTimeZone,
  })
  .refine((body) => Date.parse(body.start) <= Date.parse(body.end), {
    message: "start must not be after end",
    path: ["end"],
  });
export const updateTitleBody = z.object({ title: z.string() });
export const updateFeatureBody = z.object({
  featureId: z.string().min(1).nullable().openapi({
    description:
      "A feature in the task's project, or null to take the task out of its feature.",
  }),
});
export const updateMilestoneBody = z.object({
  milestoneId: z.string().min(1).nullable(),
});
export const updateTaskReleaseBody = z.object({
  releaseId: z.string().min(1).nullable().openapi({
    description:
      "A release in the task's project, or null to take the task out of its release.",
  }),
});
export const updateTypeBody = z.object({
  type: z.enum(["task", "bug"]).openapi({
    description:
      "Tasks and bugs keep identity and membership. Features cannot be converted.",
  }),
});
export const updateDescriptionBody = z.object({
  description: z.string(),
  expectedDescription: z.string().optional().openapi({
    description:
      "The saved description being edited. A changed value returns 409.",
  }),
  draftAssetIds: z.array(z.string().min(1)).max(100).optional(),
  keepRemovedAssets: z.boolean().optional().openapi({
    description:
      "Keep uploads this save removes from the description instead of deleting them. Tasks and Bugs have no prune route, so kept uploads remain until the task is deleted; for a Feature, release them with POST /feature/{id}/assets/prune.",
  }),
});

const surface = z.enum(["description", "comment"]).openapi({
  description: "Where the image is used, which decides how it is scoped.",
});

export const imageUploadBody = z.object({
  filename: z.string(),
  contentType: z.string(),
  size: z.number(),
  surface,
});

export const finalizeImageUploadBody = z.object({
  key: z
    .string()
    .openapi({ description: "The key returned when the URL was issued." }),
  filename: z.string(),
  contentType: z.string(),
  size: z.number(),
  surface,
});

export const descriptionPageQuery = z.object({
  offset: pagingNumber(0, 2_000_000_000, 0),
  version: z
    .string()
    .regex(/^[0-9]{1,10}$/)
    .optional(),
});
export const descriptionMatchesQuery = z.object({
  query: z.string().trim().min(1).max(256),
  after: z.string().min(1).max(128).optional(),
});

export const duplicateTaskBody = z.object({ title: z.string().optional() });

export const stagedImageUploadBody = imageUploadBody.extend({
  surface: z.literal("description"),
});
export const finalizeStagedImageUploadBody = finalizeImageUploadBody.extend({
  surface: z.literal("description"),
});

const MAX_REORDER_TASKS = 10_000;

export const reorderTasksBody = z.object({
  projectId: z.string(),
  expectedTasks: z
    .array(
      z.object({
        id: z.string(),
        position: z.number().int().min(0).max(MAX_TASK_POSITION).nullable(),
        status: z.string(),
      }),
    )
    .max(MAX_REORDER_TASKS)
    .optional()
    .describe(
      "Previous complete contents of the affected columns; stale snapshots return 409",
    ),
  tasks: z
    .array(
      z.object({
        id: z.string(),
        position: z.number().int().min(0).max(MAX_TASK_POSITION),
        status: z.string().optional(),
      }),
    )
    .min(1)
    .max(MAX_REORDER_TASKS),
});
