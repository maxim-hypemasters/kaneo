import {
  boardProjectName,
  buildDescription,
  DEFAULT_PRIORITY,
  displayName,
  formatComment,
  labelColorToHex,
  MIGRATABLE_LIST_TYPES,
  type PlankaBoard,
  type PlankaClient,
  type PlankaProject,
  type PlankaUser,
  planColumns,
  sortCards,
  toDueDate,
  toProjectKey,
  uniqueKey,
} from "@kaneo/importers/planka";
import { collectCardLinks } from "./card-links.js";
import type { KaneoClient } from "./kaneo.js";
import { planFeatures } from "./plan-features.js";
import { writeCardLinks } from "./write-card-links.js";

export type BoardTarget = {
  project: PlankaProject;
  board: PlankaBoard;
  boardCountInProject: number;
};

export type BoardReport = {
  board: string;
  project: string;
  projectName: string;
  projectKey: string | null;
  kaneoProjectId: string | null;
  columns: number;
  tasks: number;
  labels: number;
  comments: number;
  assignees: number;
  checklistItems: number;
  // Cards that link others from a checklist, imported as features.
  features: number;
  // Linked checklist items, imported as a feature's tasks or related links.
  relations: number;
  skippedLists: string[];
  skippedAttachments: number;
  warnings: string[];
  failed: boolean;
  error?: string;
};

export type MigrateOptions = {
  planka: PlankaClient;
  kaneo: KaneoClient;
  workspaceId: string;
  targets: BoardTarget[];
  dryRun: boolean;
  skipComments: boolean;
  projectIcon?: string;
  onProgress?: (message: string) => void;
};

export async function migrate(options: MigrateOptions): Promise<BoardReport[]> {
  const {
    planka,
    kaneo,
    workspaceId,
    targets,
    dryRun,
    skipComments,
    projectIcon = "Layout",
    onProgress = () => {},
  } = options;

  const takenKeys = new Set<string>();
  const membersByEmail = new Map<string, string>();

  if (!dryRun) {
    for (const project of await kaneo.listProjects(workspaceId)) {
      if (project.slug) takenKeys.add(project.slug);
    }
    for (const member of await kaneo.listMembers(workspaceId)) {
      if (member.email)
        membersByEmail.set(member.email.toLowerCase(), member.id);
    }
  }

  const reports: BoardReport[] = [];

  for (const target of targets) {
    const projectName = boardProjectName(
      target.project.name,
      target.board.name,
      target.boardCountInProject,
    );

    const report: BoardReport = {
      board: target.board.name,
      project: target.project.name,
      projectName,
      projectKey: null,
      kaneoProjectId: null,
      columns: 0,
      tasks: 0,
      labels: 0,
      comments: 0,
      assignees: 0,
      checklistItems: 0,
      features: 0,
      relations: 0,
      skippedLists: [],
      skippedAttachments: 0,
      warnings: [],
      failed: false,
    };

    try {
      await migrateBoard({
        planka,
        kaneo,
        workspaceId,
        target,
        projectName,
        projectIcon,
        dryRun,
        skipComments,
        takenKeys,
        membersByEmail,
        report,
        onProgress,
      });
    } catch (error) {
      report.failed = true;
      report.error = error instanceof Error ? error.message : String(error);
    }

    reports.push(report);
  }

  return reports;
}

async function migrateBoard(context: {
  planka: PlankaClient;
  kaneo: KaneoClient;
  workspaceId: string;
  target: BoardTarget;
  projectName: string;
  projectIcon: string;
  dryRun: boolean;
  skipComments: boolean;
  takenKeys: Set<string>;
  membersByEmail: Map<string, string>;
  report: BoardReport;
  onProgress: (message: string) => void;
}): Promise<void> {
  const {
    planka,
    kaneo,
    workspaceId,
    target,
    projectName,
    projectIcon,
    dryRun,
    skipComments,
    takenKeys,
    membersByEmail,
    report,
    onProgress,
  } = context;

  onProgress(`Reading board "${target.board.name}" from PLANKA`);
  const bundle = await planka.getBoard(target.board.id);
  const included = bundle.included;

  const allLists = included.lists ?? [];
  const migratableLists = allLists.filter((list) =>
    MIGRATABLE_LIST_TYPES.includes(list.type),
  );
  report.skippedLists = allLists
    .filter((list) => !MIGRATABLE_LIST_TYPES.includes(list.type))
    .map((list) => list.name?.trim() || list.type);

  const columns = planColumns(migratableLists);
  for (const column of columns) {
    if (column.renamedFrom) {
      report.warnings.push(
        `List "${column.renamedFrom}" was imported as column "${column.name}" to avoid a naming conflict in HypeHub.`,
      );
    }
  }

  const slugByListId = new Map(
    columns.map((column) => [column.listId, column.slug]),
  );

  const cards = sortCards(
    (included.cards ?? []).filter((card) => slugByListId.has(card.listId)),
  );

  const taskLists = included.taskLists ?? [];
  const checklistItems = included.tasks ?? [];
  const cardLabels = included.cardLabels ?? [];
  const cardMemberships = included.cardMemberships ?? [];
  const boardLabels = included.labels ?? [];
  const usersById = new Map<string, PlankaUser>(
    (included.users ?? []).map((user) => [user.id, user]),
  );

  const plan = planFeatures(
    collectCardLinks(
      new Set(cards.map((card) => card.id)),
      taskLists,
      checklistItems,
    ),
  );
  const featureCardIds = new Set(plan.featureOf.values());

  report.columns = columns.length;
  report.tasks = cards.length;
  report.checklistItems = checklistItems.length;
  report.features = featureCardIds.size;
  report.skippedAttachments = (included.attachments ?? []).length;

  const usedLabelIds = new Set(
    cardLabels
      .filter((link) => cards.some((card) => card.id === link.cardId))
      .map((link) => link.labelId),
  );
  report.labels = boardLabels.filter((label) =>
    usedLabelIds.has(label.id),
  ).length;

  if (dryRun) {
    report.comments = skipComments
      ? 0
      : cards.reduce((total, card) => total + (card.commentsTotal ?? 0), 0);
    // A dry run can't tell whether the server has features, so it assumes it
    // does: links that touch a feature card aren't copied.
    report.relations =
      plan.featureOf.size +
      plan.related.filter(
        (link) =>
          !featureCardIds.has(link.parentCardId) &&
          !featureCardIds.has(link.childCardId),
      ).length;
    report.projectKey = toProjectKey(projectName);
    return;
  }

  const projectKey = uniqueKey(toProjectKey(projectName), takenKeys);
  takenKeys.add(projectKey);
  report.projectKey = projectKey;

  onProgress(`Creating project "${projectName}" (${projectKey})`);
  const project = await kaneo.createProject({
    name: projectName,
    workspaceId,
    icon: projectIcon,
    slug: projectKey,
  });
  report.kaneoProjectId = project.id;

  // Kaneo seeds four default columns on create; drop them while still empty.
  for (const existing of await kaneo.listColumns(project.id)) {
    await kaneo.deleteColumn(existing.id);
  }

  for (const column of columns) {
    await kaneo.createColumn(project.id, {
      name: column.name,
      isFinal: column.isFinal,
    });
  }

  const labelIdByPlankaId = new Map<string, { name: string; color: string }>();
  for (const label of boardLabels) {
    if (!usedLabelIds.has(label.id)) continue;

    const name = label.name?.trim() || label.color;
    const color = labelColorToHex(label.color);
    await kaneo.createLabel({ name, color, workspaceId });
    labelIdByPlankaId.set(label.id, { name, color });
  }

  const taskIdByCardId = new Map<string, string>();
  // Feature card -> its task, once created as a feature. A card whose feature
  // already exists is created straight into it.
  const featureTaskIdByCardId = new Map<string, string>();
  const joinedCardIds = new Set<string>();
  let withoutFeatures = false;
  let noEmailFromPlanka = 0;
  let notAWorkspaceMember = 0;

  let taskIndex = 0;
  for (const card of cards) {
    taskIndex++;
    onProgress(
      `Importing task ${taskIndex}/${cards.length} into "${projectName}"`,
    );

    const status = slugByListId.get(card.listId);
    if (!status) continue;

    const cardChecklists = taskLists.filter((tl) => tl.cardId === card.id);
    const description = buildDescription(card, cardChecklists, checklistItems);

    const assignee = resolveAssignee(
      card.id,
      cardMemberships,
      usersById,
      membersByEmail,
    );
    if (assignee.userId) {
      report.assignees++;
    } else if (assignee.reason === "no_email") {
      noEmailFromPlanka++;
    } else if (assignee.reason === "not_a_member") {
      notAWorkspaceMember++;
    }

    const dueDate = toDueDate(card);
    const featureCardId = plan.featureOf.get(card.id);
    const featureId = featureCardId
      ? featureTaskIdByCardId.get(featureCardId)
      : undefined;

    const task = await kaneo.createTask(project.id, {
      title: card.name,
      description,
      status,
      priority: DEFAULT_PRIORITY,
      ...(dueDate ? { dueDate } : {}),
      ...(assignee.userId ? { userId: assignee.userId } : {}),
      ...(featureCardIds.has(card.id) ? { type: "feature" as const } : {}),
      ...(featureId ? { featureId } : {}),
    });

    taskIdByCardId.set(card.id, task.id);
    if (featureId) joinedCardIds.add(card.id);
    if (task.type === "feature") featureTaskIdByCardId.set(card.id, task.id);
    // Servers from before features return no type, and ignore it.
    if (featureCardIds.has(card.id) && task.type === undefined) {
      withoutFeatures = true;
    }

    for (const link of cardLabels) {
      if (link.cardId !== card.id) continue;
      const label = labelIdByPlankaId.get(link.labelId);
      if (!label) continue;

      await kaneo.createLabel({
        name: label.name,
        color: label.color,
        workspaceId,
        taskId: task.id,
      });
    }

    if (skipComments || card.commentsTotal === 0) continue;

    const { comments, users } = await planka.listComments(card.id);
    for (const user of users) usersById.set(user.id, user);

    for (const comment of comments) {
      const author = comment.userId ? usersById.get(comment.userId) : undefined;
      await kaneo.createComment(
        task.id,
        formatComment(comment),
        displayName(author),
      );
      report.comments++;
    }
  }

  // Cards created before their feature, and the related links, need every
  // task to exist first, so they run after the card loop.
  const links = await writeCardLinks({
    kaneo,
    plan: {
      ...plan,
      featureOf: new Map(
        [...plan.featureOf].filter(([cardId]) => !joinedCardIds.has(cardId)),
      ),
    },
    featureCardIds,
    taskIdByCardId,
    cardNames: new Map(cards.map((card) => [card.id, card.name])),
    withoutFeatures,
  });
  report.relations = joinedCardIds.size + links.links;
  if (withoutFeatures) report.features = 0;
  report.warnings.push(...links.warnings);

  if (noEmailFromPlanka > 0) {
    report.warnings.push(
      `${noEmailFromPlanka} card assignment(s) were skipped because PLANKA did not return an email for those users. PLANKA only exposes email addresses to admins, so run the import with a PLANKA admin account to match assignees.`,
    );
  }
  if (notAWorkspaceMember > 0) {
    report.warnings.push(
      `${notAWorkspaceMember} card assignment(s) were skipped because no member of this HypeHub workspace has a matching email. Invite those people to the workspace first, then re-run.`,
    );
  }
}

type AssigneeResolution = {
  userId?: string;
  reason?: "no_email" | "not_a_member";
};

function resolveAssignee(
  cardId: string,
  memberships: { cardId: string; userId: string }[],
  usersById: Map<string, PlankaUser>,
  membersByEmail: Map<string, string>,
): AssigneeResolution {
  // Kaneo has a single assignee; take the first member present in the workspace.
  let reason: AssigneeResolution["reason"];

  for (const membership of memberships) {
    if (membership.cardId !== cardId) continue;

    const email = usersById.get(membership.userId)?.email?.toLowerCase();
    if (!email) {
      reason ??= "no_email";
      continue;
    }

    const kaneoUserId = membersByEmail.get(email);
    if (kaneoUserId) return { userId: kaneoUserId };
    reason = "not_a_member";
  }

  return reason ? { reason } : {};
}
