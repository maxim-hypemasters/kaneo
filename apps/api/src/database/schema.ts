import { createId } from "@paralleldrive/cuid2";
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigserial,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type {
  AssistantApproval,
  AssistantMessageRole,
  AssistantMessageStatus,
  AssistantMessageUsage,
  AssistantProposalPreview,
  AssistantResultSummary,
  AssistantToolCall,
  ReadReceipt,
} from "../assistant/message-types";
import type {
  AgentRunEventKind,
  AgentRunKind,
  AgentRunPhase,
  AgentRunStatus,
  ChatDropReason,
  ChatEntryKind,
  ChatMessageStatus,
  ChatSystemCode,
  ReadinessQuestion,
  ReadinessSuggestion,
  ReadinessVerdict,
  ShipResult,
} from "../agent/agent-types";
import type { ChatEntryData } from "../agent/chat/chat-system-data";
import type { GitHubImportState } from "../github-integration/import-state";
import type { ImportRunProject } from "../import/import-run-project";
import type { TaskType } from "../task/task-type";
import type { TestCaseStatus } from "../test-case/test-case-status";
import type { TimeOffStatus, TimeOffType } from "../time-off/time-off-kinds";

// Timestamp columns without a time zone hold UTC (Drizzle reads and writes
// them as UTC). A bare now() default would be cast through the session time
// zone, storing shifted times on servers not running in UTC.
const utcNow = sql`(now() AT TIME ZONE 'utc')`;

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const userTable = pgTable("user", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified")
    .$defaultFn(() => false)
    .notNull(),
  image: text("image"),
  locale: text("locale"),
  createdAt: timestamp("created_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .default(utcNow)
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  isAnonymous: boolean("is_anonymous").default(false),
  role: text("role"),
  banned: boolean("banned").default(false),
  banReason: text("ban_reason"),
  banExpires: timestamp("ban_expires", { mode: "date" }),
});

export const sessionTable = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
    activeTeamId: text("active_team_id"),
    impersonatedBy: text("impersonated_by"),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const accountTable = pgTable(
  "account",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      mode: "date",
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      mode: "date",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
);

export const userAvatarTable = pgTable(
  "user_avatar",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique("user_avatar_user_id_unique")
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("user_avatar_userId_idx").on(table.userId)],
);

export const verificationTable = pgTable(
  "verification",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const workspaceTable = pgTable("workspace", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  description: text("description"),
  createdAt: timestamp("created_at", { mode: "date" }).notNull(),
});

export const workspaceUserTable = pgTable(
  "workspace_member",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
      }),
    role: text("role").default("member").notNull(),
    joinedAt: timestamp("joined_at", { mode: "date" }).notNull(),
  },
  (table) => [
    index("workspace_member_workspaceId_idx").on(table.workspaceId),
    index("workspace_member_userId_idx").on(table.userId),
  ],
);

export const workspaceBillingTable = pgTable(
  "workspace_billing",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .unique("workspace_billing_workspace_id_unique")
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    foundingFree: boolean("founding_free").notNull().default(false),
    trialEndsAt: timestamp("trial_ends_at", { mode: "date" }),
    creemCustomerId: text("creem_customer_id"),
    creemSubscriptionId: text("creem_subscription_id").unique(),
    creemProductId: text("creem_product_id"),
    plan: text("plan"),
    billingInterval: text("billing_interval"),
    status: text("status"),
    seats: integer("seats").notNull().default(1),
    currentPeriodEnd: timestamp("current_period_end", { mode: "date" }),
    canceledAt: timestamp("canceled_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("workspace_billing_workspaceId_idx").on(table.workspaceId)],
);

export const trialGrantTable = pgTable("trial_grant", {
  emailHash: text("email_hash").primaryKey(),
  trialEndsAt: timestamp("trial_ends_at", { mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
});

export const billingEventTable = pgTable("billing_event", {
  id: text("id").primaryKey(),
  eventType: text("event_type").notNull(),
  processedAt: timestamp("processed_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
});

export const teamTable = pgTable(
  "team",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    name: text("name").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("team_workspaceId_idx").on(table.workspaceId),
    unique("team_workspace_id_id_unique").on(table.workspaceId, table.id),
  ],
);

export const teamMemberTable = pgTable(
  "team_member",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teamTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("teamMember_teamId_idx").on(table.teamId),
    index("teamMember_userId_idx").on(table.userId),
    unique("team_member_team_user_unique").on(table.teamId, table.userId),
  ],
);

export const invitationTable = pgTable(
  "invitation",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    teamId: text("team_id"),
    status: text("status").default("pending").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    projectAccess: text("project_access").default("all").notNull(),
    projectIds: text("project_ids")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
  },
  (table) => [
    index("invitation_workspaceId_idx").on(table.workspaceId),
    index("invitation_email_idx").on(table.email),
    index("invitation_inviterId_idx").on(table.inviterId),
  ],
);

export const workspaceRoleTable = pgTable(
  "workspace_role",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    role: text("role").notNull(),
    permission: text("permission").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("workspace_role_workspaceId_idx").on(table.workspaceId),
    index("workspace_role_role_idx").on(table.role),
  ],
);

export const projectTable = pgTable(
  "project",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    slug: text("slug").notNull(),
    icon: text("icon").default("Layout"),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    isPublic: boolean("is_public").default(false),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    lastTaskNumber: integer("last_task_number").notNull().default(0),
    position: integer("position").notNull().default(0),
    backgroundObjectKey: text("background_object_key"),
    backgroundMimeType: text("background_mime_type"),
    backgroundVersion: text("background_version"),
    planningTimeZone: text("planning_time_zone"),
    estimateDayMinutes: integer("estimate_day_minutes").notNull().default(480),
    scheduleGeneration: integer("schedule_generation").notNull().default(0),
    scheduleRevision: text("schedule_revision"),
    scheduleAppliedAt: timestamp("schedule_applied_at", { mode: "date" }),
  },
  (table) => [
    index("project_background_object_key_idx")
      .on(table.backgroundObjectKey)
      .where(sql`${table.backgroundObjectKey} is not null`),
    unique("project_workspace_id_id_unique").on(table.workspaceId, table.id),
    index("project_workspaceId_position_idx").on(
      table.workspaceId,
      table.position,
    ),
  ],
);

export const workCalendarTable = pgTable(
  "work_calendar",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    timeZone: text("time_zone").notNull(),
    weeklyIntervals: jsonb("weekly_intervals")
      .$type<
        Array<{ weekday: number; startMinute: number; endMinute: number }>
      >()
      .notNull(),
    timeOff: jsonb("time_off")
      .$type<Array<{ start: string; end: string }>>()
      .notNull()
      .default([]),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .notNull()
      .default(utcNow)
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique("work_calendar_workspace_user_unique").on(
      table.workspaceId,
      table.userId,
    ),
  ],
);

// A member's leave as an inclusive range of calendar days (string mode keeps
// YYYY-MM-DD, as for releases). Rows outlive membership: reads keep only
// current members, so history and overrides return if someone rejoins.
export const timeOffTable = pgTable(
  "time_off",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    type: text("type").$type<TimeOffType>().notNull(),
    status: text("status").$type<TimeOffStatus>().notNull().default("pending"),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    note: text("note"),
    // Approve and decline must name the version they reviewed.
    version: integer("version").notNull().default(0),
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
    }),
    statusChangedBy: text("status_changed_by").references(() => userTable.id, {
      onDelete: "set null",
    }),
    statusChangedAt: timestamp("status_changed_at", { mode: "date" }),
    // "id:start:end" of the approved days plans may still use, or null. Set
    // only by changes that refresh schedules (see planning-key.ts), so the
    // plan fingerprint ignores changes to time off that already ended.
    planningKey: text("planning_key"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("time_off_member_dates_idx").on(
      table.workspaceId,
      table.userId,
      table.startDate,
    ),
    index("time_off_workspace_dates_idx").on(
      table.workspaceId,
      table.endDate,
      table.startDate,
    ),
    check(
      "time_off_dates_order_check",
      sql`${table.startDate} <= ${table.endDate}`,
    ),
    check(
      "time_off_type_check",
      sql`${table.type} in ('vacation', 'sick', 'public_holiday')`,
    ),
    check(
      "time_off_status_check",
      sql`${table.status} in ('pending', 'approved', 'declined', 'cancelled')`,
    ),
  ],
);

// A workspace's default allowance for one type, applied to every year. A
// type without a row uses DEFAULT_ALLOWANCE_DAYS.
export const timeOffPolicyTable = pgTable(
  "time_off_policy",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    type: text("type").$type<TimeOffType>().notNull(),
    defaultAllowanceDays: integer("default_allowance_days").notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("time_off_policy_workspace_type_unique").on(
      table.workspaceId,
      table.type,
    ),
    check(
      "time_off_policy_type_check",
      sql`${table.type} in ('vacation', 'sick', 'public_holiday')`,
    ),
    check(
      "time_off_policy_days_check",
      sql`${table.defaultAllowanceDays} between 0 and 366`,
    ),
  ],
);

// A member's override for one type, applied to every year.
export const timeOffAllowanceTable = pgTable(
  "time_off_allowance",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    type: text("type").$type<TimeOffType>().notNull(),
    days: integer("days").notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("time_off_allowance_workspace_user_type_unique").on(
      table.workspaceId,
      table.userId,
      table.type,
    ),
    check(
      "time_off_allowance_type_check",
      sql`${table.type} in ('vacation', 'sick', 'public_holiday')`,
    ),
    check(
      "time_off_allowance_days_check",
      sql`${table.days} between 0 and 366`,
    ),
  ],
);

// A member's public holiday calendar in one workspace: a date-holidays
// country and optional subdivision. A null country records an explicit "No
// calendar". Any row means the member's free first choice is used. Like
// allowance overrides, rows outlive membership; reads keep current members
// only.
export const timeOffHolidayCalendarTable = pgTable(
  "time_off_holiday_calendar",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    country: text("country"),
    region: text("region"),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("time_off_holiday_calendar_workspace_user_unique").on(
      table.workspaceId,
      table.userId,
    ),
    check(
      "time_off_holiday_calendar_region_check",
      sql`${table.country} is not null or ${table.region} is null`,
    ),
  ],
);

// Workspace-wide time off settings, one row per workspace. A missing row
// means every setting is at its default.
export const timeOffSettingTable = pgTable("time_off_setting", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => workspaceTable.id, { onDelete: "cascade" }),
  // Last UTC day a member's first holiday calendar choice applies without
  // approval. Null means there is no deadline.
  holidayCalendarDeadline: date("holiday_calendar_deadline", {
    mode: "string",
  }),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .default(utcNow)
    .$onUpdate(() => new Date())
    .notNull(),
});

// A member's request to change their holiday calendar once their free choice
// is used. A null country asks for "No calendar". At most one is pending per
// member; resubmitting updates it in place and bumps the version.
export const timeOffHolidayCalendarRequestTable = pgTable(
  "time_off_holiday_calendar_request",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    country: text("country"),
    region: text("region"),
    status: text("status").$type<TimeOffStatus>().notNull().default("pending"),
    // Approve and decline must name the version they reviewed.
    version: integer("version").notNull().default(0),
    statusChangedBy: text("status_changed_by").references(() => userTable.id, {
      onDelete: "set null",
    }),
    statusChangedAt: timestamp("status_changed_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    // When the member last changed the request. A resubmission sets it;
    // decisions and cancellations leave it alone, so it has no $onUpdate.
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    uniqueIndex("time_off_holiday_calendar_request_pending_unique")
      .on(table.workspaceId, table.userId)
      .where(sql`${table.status} = 'pending'`),
    check(
      "time_off_holiday_calendar_request_status_check",
      sql`${table.status} in ('pending', 'approved', 'declined', 'cancelled')`,
    ),
    check(
      "time_off_holiday_calendar_request_region_check",
      sql`${table.country} is not null or ${table.region} is null`,
    ),
  ],
);

export const projectPlanTable = pgTable(
  "project_plan",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, { onDelete: "cascade" }),
    releaseId: text("release_id").references(() => releaseTable.id, {
      onDelete: "set null",
    }),
    generation: integer("generation").notNull(),
    inputRevision: text("input_revision").notNull(),
    asOf: timestamp("as_of", { mode: "date" }).notNull(),
    planFrom: timestamp("plan_from", { mode: "date" }).notNull(),
    timeZone: text("time_zone").notNull(),
    appliedBy: text("applied_by").references(() => userTable.id, {
      onDelete: "set null",
    }),
    appliedAt: timestamp("applied_at", { mode: "date" })
      .notNull()
      .default(utcNow),
    placements: jsonb("placements")
      .$type<
        Array<{
          taskId: string;
          assigneeId: string | null;
          start: string | null;
          end: string | null;
          segments: Array<{ start: string; end: string }>;
          reason: string | null;
        }>
      >()
      .notNull(),
  },
  (table) => [
    unique("project_plan_project_generation_unique").on(
      table.projectId,
      table.generation,
    ),
    index("project_plan_release_generation_idx").on(
      table.projectId,
      table.releaseId,
      table.generation,
    ),
  ],
);

export const workspaceMemberAccessTable = pgTable(
  "workspace_member_access",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    projectAccess: text("project_access").default("all").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("workspace_member_access_workspace_user_unique").on(
      table.workspaceId,
      table.userId,
    ),
    index("workspace_member_access_userId_idx").on(table.userId),
  ],
);

export const workspaceMemberProjectTable = pgTable(
  "workspace_member_project",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projectTable.workspaceId, projectTable.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    unique("workspace_member_project_workspace_user_project_unique").on(
      table.workspaceId,
      table.userId,
      table.projectId,
    ),
    index("workspace_member_project_projectId_idx").on(table.projectId),
  ],
);

// Members of a linked team can open the project even when their own project
// access is limited to selected projects.
export const teamProjectTable = pgTable(
  "team_project",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    teamId: text("team_id").notNull(),
    projectId: text("project_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.teamId],
      foreignColumns: [teamTable.workspaceId, teamTable.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projectTable.workspaceId, projectTable.id],
    }).onDelete("cascade"),
    unique("team_project_team_project_unique").on(
      table.teamId,
      table.projectId,
    ),
    index("team_project_projectId_idx").on(table.projectId),
  ],
);

// People who accept or decline new work. An empty list turns triage off.
export const projectTriageMemberTable = pgTable(
  "project_triage_member",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    projectId: text("project_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projectTable.workspaceId, projectTable.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    unique("project_triage_member_project_user_unique").on(
      table.projectId,
      table.userId,
    ),
    index("project_triage_member_userId_idx").on(table.userId),
  ],
);

export const columnTable = pgTable(
  "column",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    position: integer("position").notNull().default(0),
    icon: text("icon"),
    color: text("color"),
    isFinal: boolean("is_final").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("column_projectId_idx").on(table.projectId)],
);

// A planned delivery (like a sprint or cycle) in one project. The three
// dates are calendar days: string mode keeps them as YYYY-MM-DD, where Date
// mode would shift the day under a session time zone other than UTC.
export const releaseTable = pgTable(
  "release",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    name: text("name").notNull(),
    description: text("description"),
    startDate: date("start_date", { mode: "string" }).notNull(),
    codeFreezeDate: date("code_freeze_date", { mode: "string" }).notNull(),
    submissionDate: date("submission_date", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("release_project_id_id_unique").on(table.projectId, table.id),
    unique("release_project_name_unique").on(table.projectId, table.name),
    check(
      "release_dates_order_check",
      sql`${table.startDate} <= ${table.codeFreezeDate} and ${table.codeFreezeDate} <= ${table.submissionDate}`,
    ),
  ],
);

// Append-only status buckets keep release history after tasks are deleted.
// A null status with a zero delta marks when trustworthy tracking began.
export const releaseProgressEventTable = pgTable(
  "release_progress_event",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    releaseId: text("release_id")
      .notNull()
      .references(() => releaseTable.id, { onDelete: "cascade" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    status: text("status"),
    delta: integer("delta").notNull(),
  },
  (table) => [
    uniqueIndex("release_progress_event_baseline_idx")
      .on(table.releaseId)
      .where(sql`${table.status} is null`),
    check(
      "release_progress_event_baseline_check",
      sql`${table.status} is not null or ${table.delta} = 0`,
    ),
    index("release_progress_event_release_time_idx").on(
      table.releaseId,
      table.recordedAt,
      table.id,
    ),
  ],
);

// Column definitions are historical too: changing final flags or ordering
// changes progress from that day onwards, without rewriting earlier days.
export const projectWorkflowHistoryTable = pgTable(
  "project_workflow_history",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, { onDelete: "cascade" }),
    columnId: text("column_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true, mode: "date" })
      .defaultNow()
      .notNull(),
    slug: text("slug").notNull(),
    position: integer("position").notNull(),
    isFinal: boolean("is_final").notNull(),
    present: boolean("present").notNull(),
  },
  (table) => [
    index("project_workflow_history_project_time_idx").on(
      table.projectId,
      table.recordedAt,
      table.id,
    ),
  ],
);

export const workflowRuleTable = pgTable(
  "workflow_rule",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    integrationType: text("integration_type").notNull(),
    eventType: text("event_type").notNull(),
    columnId: text("column_id")
      .notNull()
      .references(() => columnTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("workflow_rule_projectId_idx").on(table.projectId),
    index("workflow_rule_columnId_idx").on(table.columnId),
  ],
);

export const calendarFeedTable = pgTable(
  "calendar_feed",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    token: text("token").notNull().unique(),
    labelIds: jsonb("label_ids").$type<string[]>().notNull(),
    timeZone: text("time_zone").notNull().default("UTC"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [index("calendar_feed_project_id_idx").on(table.projectId)],
);

export const taskTable = pgTable(
  "task",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    position: integer("position").default(0),
    number: integer("number").default(1),
    userId: text("assignee_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").default("to-do"),
    columnId: text("column_id").references(() => columnTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    priority: text("priority").default("low"),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    startDate: timestamp("start_date", { mode: "date" }),
    dueDate: timestamp("due_date", { mode: "date" }),
    estimateSeconds: integer("estimate_seconds"),
    legacyStartDate: timestamp("legacy_start_date", { mode: "date" }),
    legacyDueDate: timestamp("legacy_due_date", { mode: "date" }),
    scheduleSegments:
      jsonb("schedule_segments").$type<Array<{ start: string; end: string }>>(),
    scheduledAssigneeId: text("scheduled_assignee_id").references(
      () => userTable.id,
      { onDelete: "set null" },
    ),
    // A feature groups tasks and bugs of its own project and can't belong to one.
    type: text("type").$type<TaskType>().default("task").notNull(),
    featureId: text("feature_id"),
    milestoneId: text("milestone_id").references(
      (): AnyPgColumn => milestoneTable.id,
      {
        onDelete: "set null",
        onUpdate: "cascade",
      },
    ),
    releaseId: text("release_id"),
    // Who reported the work. Null for integration-created and older tasks.
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // Deleting a feature leaves its tasks in place, without a feature.
    foreignKey({
      columns: [table.featureId],
      foreignColumns: [table.id],
      name: "task_feature_id_task_id_fk",
    })
      .onDelete("set null")
      .onUpdate("cascade"),
    // The database can't check that feature_id points at a feature in the
    // same project; assign-feature does that under row locks.
    check(
      "task_feature_shape_check",
      sql`${table.type} in ('task', 'bug', 'feature') and (${table.type} <> 'feature' or ${table.featureId} is null) and ${table.featureId} <> ${table.id}`,
    ),
    check(
      "task_planning_shape_check",
      sql`(${table.type} = 'feature' and ${table.status} is null and ${table.priority} is null and ${table.columnId} is null and ${table.userId} is null and ${table.startDate} is null and ${table.dueDate} is null and ${table.releaseId} is null) or (${table.type} in ('task', 'bug') and ${table.status} is not null and ${table.priority} is not null and ${table.archivedAt} is null)`,
    ),
    index("task_featureId_idx").on(table.featureId),
    check(
      "task_estimate_shape_check",
      sql`${table.estimateSeconds} is null or (${table.type} in ('task', 'bug') and ${table.estimateSeconds} > 0 and ${table.estimateSeconds} % 60 = 0)`,
    ),
    index("task_milestoneId_idx").on(table.milestoneId),
    // The database keeps a task in its own project's releases. No ON DELETE
    // action (SET NULL of one column needs PostgreSQL 15): deleting a release
    // unlinks its tasks first, recording their activity.
    foreignKey({
      columns: [table.projectId, table.releaseId],
      foreignColumns: [releaseTable.projectId, releaseTable.id],
      name: "task_release_fk",
    }),
    index("task_releaseId_idx")
      .on(table.releaseId)
      .where(sql`${table.releaseId} is not null`),
    index("task_projectId_idx").on(table.projectId),
    index("task_project_scheduled_id_idx")
      .on(table.projectId, table.id)
      .where(
        sql`${table.startDate} is not null or ${table.dueDate} is not null`,
      ),
    index("task_dueDate_idx").on(table.dueDate),
    index("task_assigneeId_idx").on(table.userId),
    index("task_columnId_idx").on(table.columnId),
    unique("task_project_number_unique").on(table.projectId, table.number),
  ],
);

export const milestoneTable = pgTable(
  "milestone",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    featureId: text("feature_id")
      .notNull()
      .references((): AnyPgColumn => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    title: text("title").notNull(),
    description: text("description"),
    // Former manual dates remain stored for compatibility, but public dates
    // are derived from linked work and never read these values.
    legacyStartDate: date("start_date", { mode: "string" }),
    legacyEndDate: date("end_date", { mode: "string" }),
    leadId: text("lead_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    // Retain former manual workflow values for compatibility; public status
    // is derived from linked work and has no assigned workflow column.
    legacyStatus: text("status").notNull().default("planned"),
    legacyColumnId: text("column_id").references(() => columnTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    priority: text("priority").notNull().default("no-priority"),
    releaseId: text("release_id").references(() => releaseTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "milestone_date_order_check",
      sql`${table.legacyStartDate} is null or ${table.legacyEndDate} is null or ${table.legacyStartDate} <= ${table.legacyEndDate}`,
    ),
    index("milestone_featureId_position_idx").on(
      table.featureId,
      table.position,
      table.id,
    ),
    index("milestone_releaseId_idx").on(table.releaseId),
  ],
);

// Links are plain columns: neither target carries a (project_id, id) key to
// build a composite FK on, so writes check that the milestone and bug belong
// to the test case's project, and moving a task to another project unlinks it.
export const testCaseTable = pgTable(
  "test_case",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    title: text("title").notNull(),
    // Preconditions and context.
    description: text("description"),
    steps: text("steps"),
    expectedResult: text("expected_result"),
    status: text("status").$type<TestCaseStatus>().notNull().default("not_run"),
    milestoneId: text("milestone_id").references(() => milestoneTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    bugId: text("bug_id").references((): AnyPgColumn => taskTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "test_case_status_check",
      sql`${table.status} in ('not_run', 'passed', 'failed', 'blocked')`,
    ),
    index("test_case_project_created_idx").on(
      table.projectId,
      table.createdAt,
      table.id,
    ),
    index("test_case_milestone_id_idx")
      .on(table.milestoneId)
      .where(sql`${table.milestoneId} is not null`),
    index("test_case_bug_id_idx")
      .on(table.bugId)
      .where(sql`${table.bugId} is not null`),
  ],
);

export const testCaseCommentTable = pgTable(
  "test_case_comment",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    testCaseId: text("test_case_id")
      .notNull()
      .references(() => testCaseTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    // Null once the author's account is deleted.
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    // "hermes" for the report Hermes Agent posts after a Ship, which has no
    // user; null for a person's comment.
    externalSource: text("external_source"),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("test_case_comment_thread_idx").on(
      table.testCaseId,
      table.createdAt,
      table.id,
    ),
  ],
);

export const billingReminderSentTable = pgTable(
  "billing_reminder_sent",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    reminderType: text("reminder_type").notNull(),
    trialEndsAt: timestamp("trial_ends_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("billing_reminder_sent_workspaceId_idx").on(table.workspaceId),
    index("billing_reminder_sent_userId_idx").on(table.userId),
    unique("billing_reminder_sent_user_type_unique").on(
      table.userId,
      table.reminderType,
    ),
  ],
);

export const jobLeaseTable = pgTable("job_lease", {
  name: text("name").primaryKey(),
  owner: text("owner").notNull(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
});

export const taskReminderSentTable = pgTable(
  "task_reminder_sent",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    reminderType: text("reminder_type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("task_reminder_sent_taskId_idx").on(table.taskId),
    unique("task_reminder_sent_task_type_unique").on(
      table.taskId,
      table.reminderType,
    ),
  ],
);

export const timeEntryTable = pgTable(
  "time_entry",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    description: text("description"),
    startTime: timestamp("start_time", { mode: "date" }).notNull(),
    endTime: timestamp("end_time", { mode: "date" }),
    duration: integer("duration").default(0),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("time_entry_taskId_idx").on(table.taskId),
    index("time_entry_userId_idx").on(table.userId),
  ],
);

export const activityTable = pgTable(
  "activity",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    type: text("type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    content: text("content"),
    eventData: jsonb("event_data"),
    externalUserName: text("external_user_name"),
    externalUserAvatar: text("external_user_avatar"),
    externalSource: text("external_source"),
    externalUrl: text("external_url"),
  },
  (table) => [
    index("activity_task_id_idx").on(table.taskId),
    index("activity_userId_idx").on(table.userId),
    index("activity_createdAt_idx").on(table.createdAt),
    unique("activity_task_external_source_external_url_unique").on(
      table.taskId,
      table.externalSource,
      table.externalUrl,
    ),
  ],
);

export const featureDocumentTable = pgTable(
  "feature_document",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    featureId: text("feature_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    updatedBy: text("updated_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdByName: text("created_by_name"),
    updatedByName: text("updated_by_name"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("feature_document_feature_updated_idx").on(
      table.featureId,
      table.updatedAt,
      table.id,
    ),
  ],
);

// Project-level pages. They nest through parent_id; position orders siblings
// densely from 0 within each parent. Deleting a page deletes its subtree.
export const projectDocumentTable = pgTable(
  "project_document",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    parentId: text("parent_id").references(
      (): AnyPgColumn => projectDocumentTable.id,
      { onDelete: "cascade", onUpdate: "cascade" },
    ),
    position: integer("position").notNull().default(0),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    updatedBy: text("updated_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdByName: text("created_by_name"),
    updatedByName: text("updated_by_name"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("project_document_tree_idx").on(
      table.projectId,
      table.parentId,
      table.position,
      table.id,
    ),
    index("project_document_parent_idx").on(table.parentId),
  ],
);

// Comments on a part of a project page or a Feature document. A row without
// parent_id is a thread: it holds the quoted text the thread is attached to
// and whether it is resolved. Other rows are its replies, one level deep. The
// database cannot check that a reply is on its parent's document; the reply
// controller copies the document from the thread.
export const documentCommentTable = pgTable(
  "document_comment",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectDocumentId: text("project_document_id").references(
      () => projectDocumentTable.id,
      { onDelete: "cascade", onUpdate: "cascade" },
    ),
    featureDocumentId: text("feature_document_id").references(
      () => featureDocumentTable.id,
      { onDelete: "cascade", onUpdate: "cascade" },
    ),
    parentId: text("parent_id").references(
      (): AnyPgColumn => documentCommentTable.id,
      { onDelete: "cascade", onUpdate: "cascade" },
    ),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    content: text("content").notNull(),
    // The commented text as the reader sees it, with a little of the text on
    // each side to tell repeated phrases apart. Document bodies never mention
    // comments, so adding one cannot conflict with someone's unsaved edits.
    anchorQuote: text("anchor_quote"),
    anchorPrefix: text("anchor_prefix"),
    anchorSuffix: text("anchor_suffix"),
    resolvedAt: timestamp("resolved_at", { mode: "date" }),
    resolvedBy: text("resolved_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    // Set only when the author changes the text. A document save that moves
    // the anchor must not make the comment look edited.
    editedAt: timestamp("edited_at", { mode: "date" }),
  },
  (table) => [
    check(
      "document_comment_target_check",
      sql`(${table.projectDocumentId} is null) <> (${table.featureDocumentId} is null)`,
    ),
    check(
      "document_comment_shape_check",
      sql`(${table.parentId} is null and ${table.anchorQuote} is not null and ${table.anchorPrefix} is not null and ${table.anchorSuffix} is not null) or (${table.parentId} is not null and ${table.anchorQuote} is null and ${table.anchorPrefix} is null and ${table.anchorSuffix} is null and ${table.resolvedAt} is null and ${table.resolvedBy} is null)`,
    ),
    index("document_comment_project_document_idx")
      .on(table.projectDocumentId, table.createdAt, table.id)
      .where(sql`${table.projectDocumentId} is not null`),
    index("document_comment_feature_document_idx")
      .on(table.featureDocumentId, table.createdAt, table.id)
      .where(sql`${table.featureDocumentId} is not null`),
    index("document_comment_parent_idx")
      .on(table.parentId)
      .where(sql`${table.parentId} is not null`),
    index("document_comment_user_idx").on(table.userId),
  ],
);

// The Resources list on a project's Overview. Task links live in
// `external_link`.
export const projectLinkTable = pgTable(
  "project_link",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    url: text("url").notNull(),
    title: text("title").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("project_link_projectId_position_idx").on(
      table.projectId,
      table.position,
    ),
  ],
);

export const assetTable = pgTable(
  "asset",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    taskId: text("task_id").references(() => taskTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    activityId: text("activity_id").references(() => activityTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    documentId: text("document_id").references(() => projectDocumentTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    // Uploads in a test case's comments.
    testCaseId: text("test_case_id").references(() => testCaseTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    objectKey: text("object_key").notNull().unique(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    kind: text("kind").notNull().default("image"),
    surface: text("surface").notNull().default("description"),
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("asset_workspaceId_idx").on(table.workspaceId),
    index("asset_projectId_idx").on(table.projectId),
    index("asset_taskId_idx").on(table.taskId),
    index("asset_activityId_idx").on(table.activityId),
    index("asset_documentId_idx").on(table.documentId),
    index("asset_testCaseId_idx")
      .on(table.testCaseId)
      .where(sql`${table.testCaseId} is not null`),
    index("asset_createdBy_idx").on(table.createdBy),
    index("asset_draft_expiry_idx")
      .on(table.createdAt, table.id)
      .where(
        sql`${table.taskId} is null and ${table.surface} in ('draft', 'draft-pending')`,
      ),
  ],
);

export const labelTable = pgTable(
  "label",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    name: text("name").notNull(),
    color: text("color").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
    deletionStartedAt: timestamp("deletion_started_at", { mode: "date" }),
    taskId: text("task_id").references(() => taskTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    workspaceId: text("workspace_id").references(() => workspaceTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
  },
  (table) => [
    index("label_task_id_idx").on(table.taskId),
    index("label_workspace_id_idx").on(table.workspaceId),
    index("label_workspace_cascade_idx")
      .on(table.workspaceId, table.name, table.createdAt, table.id)
      .where(sql`${table.taskId} is not null`),
    unique("label_task_name_unique").on(table.taskId, table.name),
    uniqueIndex("label_workspace_name_unique")
      .on(table.workspaceId, table.name)
      .where(sql`${table.taskId} is null`),
  ],
);

export const notificationTable = pgTable(
  "notification",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    title: text("title"),
    content: text("content"),
    type: text("type").notNull().default("info"),
    eventData: jsonb("event_data"),
    isRead: boolean("is_read").default(false),
    resourceId: text("resource_id"),
    resourceType: text("resource_type"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("notification_userId_idx").on(table.userId)],
);

export const userNotificationPreferenceTable = pgTable(
  "user_notification_preference",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    emailEnabled: boolean("email_enabled").default(false).notNull(),
    ntfyEnabled: boolean("ntfy_enabled").default(false).notNull(),
    ntfyServerUrl: text("ntfy_server_url"),
    ntfyTopic: text("ntfy_topic"),
    ntfyToken: text("ntfy_token"),
    gotifyEnabled: boolean("gotify_enabled").default(false).notNull(),
    gotifyServerUrl: text("gotify_server_url"),
    gotifyToken: text("gotify_token"),
    webhookEnabled: boolean("webhook_enabled").default(false).notNull(),
    webhookUrl: text("webhook_url"),
    webhookSecret: text("webhook_secret"),
    taskAssignmentEnabled: boolean("task_assignment_enabled")
      .default(true)
      .notNull(),
    taskCommentEnabled: boolean("task_comment_enabled").default(true).notNull(),
    taskStatusChangeEnabled: boolean("task_status_change_enabled")
      .default(true)
      .notNull(),
    dueDateReminderEnabled: boolean("due_date_reminder_enabled")
      .default(true)
      .notNull(),
    dueDateReminderLeadTimeMinutes: integer(
      "due_date_reminder_lead_time_minutes",
    )
      .default(1440)
      .notNull(),
    // Gates only the "member away" notice; requests and decisions always send.
    teamTimeOffEnabled: boolean("team_time_off_enabled")
      .default(true)
      .notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
);

export const userNotificationWorkspaceRuleTable = pgTable(
  "user_notification_workspace_rule",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    isActive: boolean("is_active").default(true).notNull(),
    emailEnabled: boolean("email_enabled").default(false).notNull(),
    ntfyEnabled: boolean("ntfy_enabled").default(false).notNull(),
    gotifyEnabled: boolean("gotify_enabled").default(false).notNull(),
    webhookEnabled: boolean("webhook_enabled").default(false).notNull(),
    projectMode: text("project_mode").default("all").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("user_notification_workspace_rule_userId_idx").on(table.userId),
    index("user_notification_workspace_rule_workspaceId_idx").on(
      table.workspaceId,
    ),
    unique("user_notification_workspace_rule_user_workspace_unique").on(
      table.userId,
      table.workspaceId,
    ),
    unique("user_notification_workspace_rule_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
  ],
);

export const userNotificationWorkspaceProjectTable = pgTable(
  "user_notification_workspace_project",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    workspaceRuleId: text("workspace_rule_id").notNull(),
    projectId: text("project_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.workspaceRuleId],
      foreignColumns: [
        userNotificationWorkspaceRuleTable.workspaceId,
        userNotificationWorkspaceRuleTable.id,
      ],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projectTable.workspaceId, projectTable.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("user_notification_workspace_project_ruleId_idx").on(
      table.workspaceRuleId,
    ),
    index("user_notification_workspace_project_projectId_idx").on(
      table.projectId,
    ),
    index("user_notification_workspace_project_workspaceId_projectId_idx").on(
      table.workspaceId,
      table.projectId,
    ),
    index("unwp_workspaceId_workspaceRuleId_idx").on(
      table.workspaceId,
      table.workspaceRuleId,
    ),
    unique("user_notification_workspace_project_rule_project_unique").on(
      table.workspaceRuleId,
      table.projectId,
    ),
  ],
);

// Legacy table: the GitHub plugin migration drops it at startup on existing
// installs, so SQL migrations must not touch it.
export const githubIntegrationTable = pgTable("github_integration", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    })
    .unique(),
  repositoryOwner: text("repository_owner").notNull(),
  repositoryName: text("repository_name").notNull(),
  installationId: integer("installation_id"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const integrationTable = pgTable(
  "integration",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    type: text("type").notNull(),
    config: text("config").notNull(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("integration_projectId_idx").on(table.projectId),
    index("integration_type_idx").on(table.type),
    unique("integration_project_type_unique").on(table.projectId, table.type),
  ],
);

export const githubImportTable = pgTable("github_import", {
  integrationId: text("integration_id")
    .primaryKey()
    .references(() => integrationTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
  runId: text("run_id")
    .notNull()
    .$defaultFn(() => createId()),
  state: jsonb("state").$type<GitHubImportState>().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .default(utcNow)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const importRunTable = pgTable(
  "import_run",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    source: text("source").notNull(),
    status: text("status").notNull().default("running"),
    includeComments: boolean("include_comments").notNull().default(true),
    message: text("message"),
    projects: jsonb("projects").$type<ImportRunProject[]>().notNull(),
    error: text("error"),
    heartbeatAt: timestamp("heartbeat_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    finishedAt: timestamp("finished_at", { mode: "date" }),
  },
  (table) => [
    index("import_run_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const externalLinkTable = pgTable(
  "external_link",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    integrationId: text("integration_id").references(
      () => integrationTable.id,
      {
        onDelete: "cascade",
        onUpdate: "cascade",
      },
    ),
    resourceType: text("resource_type").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    title: text("title"),
    metadata: text("metadata"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("external_link_taskId_idx").on(table.taskId),
    index("external_link_integrationId_idx").on(table.integrationId),
    index("external_link_externalId_idx").on(table.externalId),
    index("external_link_resourceType_idx").on(table.resourceType),
    index("external_link_deferred_issue_idx")
      .on(table.id)
      .where(
        sql`${table.resourceType} = 'issue' AND ${table.metadata} LIKE '%"deferredIssueEdit":%'`,
      ),
  ],
);

export const commentTable = pgTable(
  "comment",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("comment_task_idx").on(table.taskId),
    index("comment_user_idx").on(table.userId),
  ],
);

// Links between Tasks and Bugs. Features have none: the trigger
// task_relation_without_features (migration 0075) refuses a Feature on either
// end with 23514.
export const taskRelationTable = pgTable(
  "task_relation",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    sourceTaskId: text("source_task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    targetTaskId: text("target_task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    relationType: text("relation_type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("task_relation_source_idx").on(table.sourceTaskId),
    index("task_relation_target_idx").on(table.targetTaskId),
  ],
);

// Every "subtask" relation an earlier version converted into features, with
// what became of it. Nothing reads or writes it any more; it stays so
// existing installations keep that record. No foreign keys: rows outlive the
// tasks they mention.
export const legacySubtaskRelationTable = pgTable("legacy_subtask_relation", {
  id: text("id").primaryKey(),
  sourceTaskId: text("source_task_id").notNull(),
  targetTaskId: text("target_task_id").notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).notNull(),
  // "membership": the target joined the source's feature; "related": the
  // row became a related link; "dropped": another row already covered it.
  outcome: text("outcome").notNull(),
  convertedAt: timestamp("converted_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
});

export const apikeyTable = pgTable(
  "apikey",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    configId: text("config_id").default("default").notNull(),
    name: text("name"),
    start: text("start"),
    referenceId: text("reference_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    prefix: text("prefix"),
    key: text("key").notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
    }),
    refillInterval: integer("refill_interval"),
    refillAmount: integer("refill_amount"),
    lastRefillAt: timestamp("last_refill_at", { mode: "date" }),
    enabled: boolean("enabled").default(true),
    rateLimitEnabled: boolean("rate_limit_enabled").default(true),
    rateLimitTimeWindow: integer("rate_limit_time_window").default(86400000),
    rateLimitMax: integer("rate_limit_max").default(10),
    requestCount: integer("request_count").default(0),
    remaining: integer("remaining"),
    lastRequest: timestamp("last_request", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull(),
    permissions: text("permissions"),
    metadata: text("metadata"),
  },
  (table) => [
    index("apikey_configId_idx").on(table.configId),
    index("apikey_key_idx").on(table.key),
    index("apikey_referenceId_idx").on(table.referenceId),
    index("apikey_userId_idx").on(table.userId),
  ],
);

export const deviceCodeTable = pgTable(
  "device_code",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    deviceCode: text("device_code").notNull(),
    userCode: text("user_code").notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    status: text("status").notNull(),
    lastPolledAt: timestamp("last_polled_at", { mode: "date" }),
    pollingInterval: integer("polling_interval"),
    clientId: text("client_id"),
    scope: text("scope"),
  },
  (table) => [
    uniqueIndex("device_code_device_code_uidx").on(table.deviceCode),
    uniqueIndex("device_code_user_code_uidx").on(table.userCode),
    index("device_code_user_id_idx").on(table.userId),
  ],
);

export const mcpOauthStateTable = pgTable(
  "mcp_oauth_state",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    kind: text("kind").notNull(),
    key: text("key").notNull(),
    payload: jsonb("payload").notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("mcp_oauth_state_kind_key_uidx").on(table.kind, table.key),
    index("mcp_oauth_state_expiresAt_idx").on(table.expiresAt),
  ],
);

// Auth-schema compatible aliases in schema.ts
export const user = userTable;
export const session = sessionTable;
export const account = accountTable;
export const verification = verificationTable;
export const workspace = workspaceTable;
export const team = teamTable;
export const teamMember = teamMemberTable;
export const teamProject = teamProjectTable;
export const workspace_member = workspaceUserTable;
export const invitation = invitationTable;
export const organizationRole = workspaceRoleTable;
export const apikey = apikeyTable;
export const deviceCode = deviceCodeTable;

// Auth-schema compatible relation exports in schema.ts
export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  teamMembers: many(teamMember),
  workspace_members: many(workspace_member),
  invitations: many(invitation),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const workspaceRelations = relations(workspace, ({ many }) => ({
  teams: many(team),
  workspace_members: many(workspace_member),
  invitations: many(invitation),
}));

export const teamRelations = relations(team, ({ one, many }) => ({
  workspace: one(workspace, {
    fields: [team.workspaceId],
    references: [workspace.id],
  }),
  teamMembers: many(teamMember),
}));

export const teamMemberRelations = relations(teamMember, ({ one }) => ({
  team: one(team, {
    fields: [teamMember.teamId],
    references: [team.id],
  }),
  user: one(user, {
    fields: [teamMember.userId],
    references: [user.id],
  }),
}));

export const workspace_memberRelations = relations(
  workspace_member,
  ({ one }) => ({
    workspace: one(workspace, {
      fields: [workspace_member.workspaceId],
      references: [workspace.id],
    }),
    user: one(user, {
      fields: [workspace_member.userId],
      references: [user.id],
    }),
  }),
);

export const invitationRelations = relations(invitation, ({ one }) => ({
  workspace: one(workspace, {
    fields: [invitation.workspaceId],
    references: [workspace.id],
  }),
  user: one(user, {
    fields: [invitation.inviterId],
    references: [user.id],
  }),
}));

export const organizationRoleRelations = relations(
  organizationRole,
  ({ one }) => ({
    workspace: one(workspace, {
      fields: [organizationRole.workspaceId],
      references: [workspace.id],
    }),
  }),
);

export const customFieldDefinitionTable = pgTable(
  "custom_field_definition",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    name: text("name").notNull(),
    type: text("type").notNull(), // 'text' | 'number' | 'date' | 'dropdown' | 'boolean'
    required: boolean("required").default(false).notNull(),
    defaultValue: text("default_value"),
    options: jsonb("options"),
    position: integer("position").default(0).notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("custom_field_def_projectId_idx").on(table.projectId)],
);

export const customFieldValueTable = pgTable(
  "custom_field_value",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    fieldId: text("field_id")
      .notNull()
      .references(() => customFieldDefinitionTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    value: text("value"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("custom_field_value_taskId_idx").on(table.taskId),
    index("custom_field_value_fieldId_idx").on(table.fieldId),
    unique("custom_field_value_task_field_unique").on(
      table.taskId,
      table.fieldId,
    ),
  ],
);

// These records outlive their original owner so failed object deletion can retry.
export const storageCleanupTable = pgTable("storage_cleanup", {
  objectKey: text("object_key").primaryKey(),
  lastAttemptAt: timestamp("last_attempt_at", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
});

export const dataMigrationTable = pgTable("data_migration", {
  id: text("id").primaryKey(),
  completedAt: timestamp("completed_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
});

// One row per workspace while an admin has saved an OpenRouter key. The key is
// sealed with utils/secret-box; only the hint is ever returned.
export const workspaceAssistantSettingTable = pgTable(
  "workspace_assistant_setting",
  {
    workspaceId: text("workspace_id")
      .primaryKey()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    apiKeyCiphertext: text("api_key_ciphertext").notNull(),
    apiKeyHint: text("api_key_hint").notNull(),
    model: text("model").notNull(),
    allowDataCollection: boolean("allow_data_collection")
      .notNull()
      .default(false),
    lastErrorCode: text("last_error_code"),
    lastErrorAt: timestamp("last_error_at", { mode: "date" }),
    updatedByUserId: text("updated_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "workspace_assistant_setting_last_error_code_check",
      sql`${table.lastErrorCode} is null or ${table.lastErrorCode} in ('OPENROUTER_KEY_INVALID', 'OPENROUTER_CREDITS')`,
    ),
  ],
);

// One personal chat provider per membership. Removing the member revokes
// the pairing, including any requests the helper has not yet collected.
export const assistantConnectionTable = pgTable("assistant_connection", {
  id: text("id").primaryKey(),
  memberId: text("member_id")
    .notNull()
    .unique()
    .references(() => workspaceUserTable.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: ["chatgpt", "claude"] }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { mode: "date" }),
});

// A short-lived handoff across API replicas, never part of chat history.
export const assistantCallTable = pgTable(
  "assistant_call",
  {
    id: text("id").primaryKey(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => assistantConnectionTable.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    prompt: text("prompt"),
    reply: text("reply"),
  },
  (table) => [
    index("assistant_call_connection_idx").on(table.connectionId),
    index("assistant_call_expiry_idx").on(table.expiresAt),
  ],
);

// The instance's Google sign-in settings, edited by instance admins: a single
// row with id 'google'. The client secret is sealed with utils/secret-box;
// only its hint is ever returned. GOOGLE_CLIENT_ID/SECRET, when set, win over
// the stored credentials.
export const googleSsoSettingTable = pgTable(
  "google_sso_setting",
  {
    id: text("id").primaryKey().default("google"),
    enabled: boolean("enabled").notNull().default(false),
    clientId: text("client_id"),
    clientSecretCiphertext: text("client_secret_ciphertext"),
    clientSecretHint: text("client_secret_hint"),
    allowedDomains: text("allowed_domains")
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    allowDomainSignUp: boolean("allow_domain_sign_up").notNull().default(false),
    autoJoinWorkspaceId: text("auto_join_workspace_id").references(
      () => workspaceTable.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
    autoJoinRole: text("auto_join_role"),
    updatedByUserId: text("updated_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check("google_sso_setting_id_check", sql`${table.id} = 'google'`),
  ],
);

// Chats are private to their author. busy_until and busy_token form the
// lease that lets only one turn run per chat.
export const assistantChatTable = pgTable(
  "assistant_chat",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    title: text("title").notNull().default(""),
    busyUntil: timestamp("busy_until", { mode: "date" }),
    busyToken: text("busy_token"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("assistant_chat_owner_idx").on(
      table.workspaceId,
      table.userId,
      table.updatedAt,
      table.id,
    ),
  ],
);

// The transcript in OpenAI wire order. Tool rows carry the approval state of
// write proposals; a null approval is a read that ran automatically.
export const assistantMessageTable = pgTable(
  "assistant_message",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    chatId: text("chat_id")
      .notNull()
      .references(() => assistantChatTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    seq: bigserial("seq", { mode: "number" }).notNull(),
    role: text("role").$type<AssistantMessageRole>().notNull(),
    content: text("content").notNull().default(""),
    status: text("status")
      .$type<AssistantMessageStatus>()
      .notNull()
      .default("complete"),
    model: text("model"),
    toolCalls: jsonb("tool_calls").$type<AssistantToolCall[]>(),
    reasoningDetails: jsonb("reasoning_details").$type<unknown[]>(),
    usage: jsonb("usage").$type<AssistantMessageUsage>(),
    toolCallId: text("tool_call_id"),
    toolName: text("tool_name"),
    toolArgs: text("tool_args"),
    approval: text("approval").$type<AssistantApproval>(),
    isError: boolean("is_error").notNull().default(false),
    preview: jsonb("preview").$type<AssistantProposalPreview>(),
    resultSummary: jsonb("result_summary").$type<AssistantResultSummary>(),
    readReceipts: jsonb("read_receipts").$type<ReadReceipt[]>(),
    decidedAt: timestamp("decided_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("assistant_message_chat_seq_idx").on(table.chatId, table.seq),
    index("assistant_message_pending_idx")
      .on(table.chatId)
      .where(sql`${table.approval} = 'pending'`),
    check(
      "assistant_message_role_check",
      sql`${table.role} in ('user', 'assistant', 'tool')`,
    ),
    check(
      "assistant_message_status_check",
      sql`${table.status} in ('complete', 'interrupted')`,
    ),
    check(
      "assistant_message_approval_check",
      sql`${table.approval} is null or ${table.approval} in ('pending', 'approved', 'rejected', 'skipped')`,
    ),
  ],
);

// Daily counters behind the per-user cap. No FK to chats: deleting a chat
// must never reset the day's count.
export const assistantUsageTable = pgTable(
  "assistant_usage",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    day: date("day", { mode: "string" }).notNull(),
    modelCalls: integer("model_calls").notNull().default(0),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
  },
  (table) => [
    primaryKey({
      name: "assistant_usage_pk",
      columns: [table.workspaceId, table.userId, table.day],
    }),
  ],
);

// The AI agent is off until an admin enables it for a project. Repository is
// "owner/name"; the runner, not Kaneo, holds the credentials to push there.
export const projectAgentSettingTable = pgTable(
  "project_agent_setting",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    enabled: boolean("enabled").notNull().default(false),
    autoAssess: boolean("auto_assess").notNull().default(true),
    repository: text("repository"),
    baseBranch: text("base_branch").notNull().default("main"),
    instructions: text("instructions").notNull().default(""),
    readyThreshold: integer("ready_threshold").notNull().default(80),
    updatedByUserId: text("updated_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .default(utcNow)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "project_agent_setting_ready_threshold_check",
      sql`${table.readyThreshold} between 1 and 100`,
    ),
  ],
);

// One runner credential per workspace. Only the sha256 of the token is kept;
// the plaintext is shown once when it is created.
export const workspaceAgentRunnerTable = pgTable("workspace_agent_runner", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => workspaceTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
  tokenHash: text("token_hash").notNull().unique(),
  tokenPrefix: text("token_prefix").notNull(),
  lastSeenAt: timestamp("last_seen_at", { mode: "date" }),
  runnerVersion: text("runner_version"),
  // Whether the runner said at its last claim that it holds GitHub write
  // credentials, so Start can open a draft pull request.
  canPush: boolean("can_push").notNull().default(false),
  // Whether the runner said at its last claim that it can chat (0.3.0 or
  // later, with ask slots), so it takes asks and follow-up Ships.
  canChat: boolean("can_chat").notNull().default(false),
  createdByUserId: text("created_by_user_id").references(() => userTable.id, {
    onDelete: "set null",
    onUpdate: "cascade",
  }),
  createdAt: timestamp("created_at", { mode: "date" })
    .default(utcNow)
    .notNull(),
});

// The latest readiness assessment of a task or bug. input_hash fingerprints
// the task text and answers it was made from, so edits show it as outdated.
export const taskAgentAssessmentTable = pgTable(
  "task_agent_assessment",
  {
    taskId: text("task_id")
      .primaryKey()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    runId: text("run_id"),
    score: integer("score").notNull(),
    verdict: text("verdict").$type<ReadinessVerdict>().notNull(),
    questions: jsonb("questions")
      .$type<ReadinessQuestion[]>()
      .notNull()
      .default([]),
    suggestions: jsonb("suggestions")
      .$type<ReadinessSuggestion[]>()
      .notNull()
      .default([]),
    // Field suggestion kinds people dismissed; later assessments skip them.
    dismissedSuggestionKinds: jsonb("dismissed_suggestion_kinds")
      .$type<string[]>()
      .notNull()
      .default([]),
    inputHash: text("input_hash").notNull(),
    assessedAt: timestamp("assessed_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    check(
      "task_agent_assessment_score_check",
      sql`${table.score} between 0 and 100`,
    ),
    check(
      "task_agent_assessment_verdict_check",
      sql`${table.verdict} in ('not_ready', 'needs_clarification', 'ready')`,
    ),
  ],
);

// Answered questions. They outlive assessments and go to every later
// assessment and Ship run as decisions.
export const taskAgentClarificationTable = pgTable(
  "task_agent_clarification",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    answeredByUserId: text("answered_by_user_id").references(
      () => userTable.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("task_agent_clarification_task_idx").on(
      table.taskId,
      table.createdAt,
    ),
  ],
);

// The queue the runner claims from. Workspace and project are always read
// through the task, so a task that moves takes its runs with it.
export const agentRunTable = pgTable(
  "agent_run",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    kind: text("kind").$type<AgentRunKind>().notNull(),
    status: text("status").$type<AgentRunStatus>().notNull().default("queued"),
    notBefore: timestamp("not_before", { mode: "date" })
      .default(utcNow)
      .notNull(),
    inputHash: text("input_hash").notNull(),
    requestedByUserId: text("requested_by_user_id").references(
      () => userTable.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
    attempts: integer("attempts").notNull().default(0),
    leaseExpiresAt: timestamp("lease_expires_at", { mode: "date" }),
    cancelRequestedAt: timestamp("cancel_requested_at", { mode: "date" }),
    // A work run that moved its task from To Do to In Progress; a run that
    // never really started moves it back.
    movedTask: boolean("moved_task").notNull().default(false),
    // A Ship that continues earlier work on the task's branch, started by a
    // chat message; it skips the readiness check.
    followUp: boolean("follow_up").notNull().default(false),
    // Claimed by a runner that writes the chat thread; runs without it keep
    // the progress log.
    chat: boolean("chat").notNull().default(false),
    phase: text("phase").$type<AgentRunPhase>(),
    result: jsonb("result").$type<ShipResult>(),
    errorCode: text("error_code"),
    error: text("error"),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
    startedAt: timestamp("started_at", { mode: "date" }),
    finishedAt: timestamp("finished_at", { mode: "date" }),
  },
  (table) => [
    index("agent_run_claim_idx").on(table.status, table.notBefore),
    index("agent_run_task_idx").on(table.taskId, table.kind, table.createdAt),
    uniqueIndex("agent_run_queued_assess_uidx")
      .on(table.taskId)
      .where(sql`${table.kind} = 'assess' and ${table.status} = 'queued'`),
    // Ship and Start push to the same branch, so one runs at a time.
    uniqueIndex("agent_run_active_work_uidx")
      .on(table.taskId)
      .where(
        sql`${table.kind} in ('ship', 'start') and ${table.status} in ('queued', 'running')`,
      ),
    // One ask answers a task's messages at a time.
    uniqueIndex("agent_run_active_ask_uidx")
      .on(table.taskId)
      .where(
        sql`${table.kind} = 'ask' and ${table.status} in ('queued', 'running')`,
      ),
    check(
      "agent_run_kind_check",
      sql`${table.kind} in ('assess', 'ship', 'start', 'ask')`,
    ),
    check(
      "agent_run_phase_check",
      sql`${table.phase} is null or ${table.phase} in ('waiting_reply', 'finishing')`,
    ),
    check(
      "agent_run_status_check",
      sql`${table.status} in ('queued', 'running', 'succeeded', 'failed', 'cancelled')`,
    ),
  ],
);

// Progress lines a run reports while it works, shown live on the task.
export const agentRunEventTable = pgTable(
  "agent_run_event",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agentRunTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    kind: text("kind").$type<AgentRunEventKind>().notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("agent_run_event_run_idx").on(table.runId, table.id),
    check(
      "agent_run_event_kind_check",
      sql`${table.kind} in ('step', 'tool', 'log')`,
    ),
  ],
);

// People's messages to Hermes. A queued message waits for the run it is
// bound to; when Hermes takes it, it is copied into the thread.
export const agentChatMessageTable = pgTable(
  "agent_chat_message",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    authorUserId: text("author_user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    clientId: text("client_id").notNull(),
    body: text("body").notNull(),
    status: text("status")
      .$type<ChatMessageStatus>()
      .notNull()
      .default("queued"),
    runId: text("run_id").references(() => agentRunTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    // The run attempt that took the message.
    attempt: integer("attempt"),
    // Bound to a second run after its first ended without taking it; a
    // message rolls over once, then is dropped.
    rolledOver: boolean("rolled_over").notNull().default(false),
    dropReason: text("drop_reason").$type<ChatDropReason>(),
    retryOf: text("retry_of").references(
      (): AnyPgColumn => agentChatMessageTable.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    uniqueIndex("agent_chat_message_client_uidx").on(
      table.taskId,
      table.authorUserId,
      table.clientId,
    ),
    index("agent_chat_message_task_idx").on(table.taskId, table.createdAt),
    // Plain indexes for the foreign keys, so deleting a run or a message
    // doesn't scan the table.
    index("agent_chat_message_run_idx").on(table.runId),
    index("agent_chat_message_retry_of_idx").on(table.retryOf),
    index("agent_chat_message_queued_run_idx")
      .on(table.runId)
      .where(sql`${table.status} = 'queued'`),
    // The hourly prune reads settled messages by age.
    index("agent_chat_message_prune_idx")
      .on(table.createdAt)
      .where(sql`${table.status} in ('delivered', 'dropped')`),
    check(
      "agent_chat_message_status_check",
      sql`${table.status} in ('queued', 'delivered', 'dropped')`,
    ),
  ],
);

// The chat thread of a task: people's messages as Hermes read them, his
// replies, tool calls and lines about runs. Append-only, ordered by id.
export const agentChatEntryTable = pgTable(
  "agent_chat_entry",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    // Kept when a finished ask is pruned.
    runId: text("run_id").references(() => agentRunTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    attempt: integer("attempt"),
    // The runner numbers its entries per attempt, so a retried post is
    // written once.
    seq: integer("seq"),
    kind: text("kind").$type<ChatEntryKind>().notNull(),
    code: text("code").$type<ChatSystemCode>(),
    body: text("body").notNull().default(""),
    data: jsonb("data").$type<ChatEntryData>(),
    authorUserId: text("author_user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    clientId: text("client_id"),
    messageId: text("message_id").references(() => agentChatMessageTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" })
      .default(utcNow)
      .notNull(),
  },
  (table) => [
    index("agent_chat_entry_task_idx").on(table.taskId, table.id),
    index("agent_chat_entry_run_idx").on(table.runId),
    index("agent_chat_entry_message_idx").on(table.messageId),
    uniqueIndex("agent_chat_entry_seq_uidx")
      .on(table.runId, table.attempt, table.seq)
      .where(sql`${table.seq} is not null`),
    uniqueIndex("agent_chat_entry_run_finished_uidx")
      .on(table.runId)
      .where(sql`${table.code} = 'run_finished'`),
    // The hourly prune reads tool lines by age.
    index("agent_chat_entry_prune_idx")
      .on(table.createdAt)
      .where(sql`${table.kind} in ('tool', 'tool_failed')`),
    check(
      "agent_chat_entry_kind_check",
      sql`${table.kind} in ('person', 'hermes', 'tool', 'tool_failed', 'system')`,
    ),
    check(
      "agent_chat_entry_code_check",
      sql`(${table.kind} = 'system') = (${table.code} is not null)`,
    ),
  ],
);
