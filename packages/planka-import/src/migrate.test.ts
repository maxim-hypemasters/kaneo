import type { BoardBundle, PlankaClient } from "@kaneo/importers/planka";
import { describe, expect, it } from "vite-plus/test";
import type { KaneoClient } from "./kaneo.js";
import { migrate } from "./migrate.js";

type Call = { method: string; args: unknown[] };

// withoutFeatures: a server from before features, which sends no task type.
function fakeKaneo(calls: Call[], { withoutFeatures = false } = {}) {
  let taskCounter = 0;
  const record = (method: string, ...args: unknown[]) => {
    calls.push({ method, args });
  };

  return {
    async listProjects() {
      record("listProjects");
      return [{ id: "p_existing", name: "Existing", slug: "MWR" }];
    },
    async listMembers() {
      record("listMembers");
      return [{ id: "ku_1", name: "Sam", email: "Sam@Example.com" }];
    },
    async createProject(input: unknown) {
      record("createProject", input);
      return { id: "p_new", name: "Board", slug: "B" };
    },
    async listColumns() {
      record("listColumns");
      return [
        { id: "c_default_1", name: "To Do", slug: "to-do" },
        { id: "c_default_2", name: "Done", slug: "done" },
      ];
    },
    async deleteColumn(id: string) {
      record("deleteColumn", id);
      return {};
    },
    async createColumn(_projectId: string, input: unknown) {
      record("createColumn", input);
      return { id: "c_new", name: "x", slug: "x" };
    },
    async createTask(_projectId: string, input: { type?: string }) {
      record("createTask", input);
      taskCounter++;
      return {
        id: `t_${taskCounter}`,
        title: "t",
        number: taskCounter,
        ...(withoutFeatures ? {} : { type: input.type ?? "task" }),
      };
    },
    async setTaskFeature(taskId: string, featureId: string) {
      record("setTaskFeature", taskId, featureId);
      return { id: taskId, title: "t", number: 1, featureId };
    },
    async createLabel(input: unknown) {
      record("createLabel", input);
      return { id: "l_1", name: "l", color: "#000000" };
    },
    async createTaskRelation(input: unknown) {
      record("createTaskRelation", input);
      return {};
    },
    async createComment(
      taskId: string,
      content: string,
      externalUserName?: string,
    ) {
      record("createComment", taskId, content, externalUserName);
      return {};
    },
  } as unknown as KaneoClient;
}

function fakePlanka(bundle: BoardBundle, comments: unknown[] = []) {
  return {
    async getBoard() {
      return bundle;
    },
    async listComments() {
      return {
        comments,
        users: [],
      };
    },
  } as unknown as PlankaClient;
}

const board = { id: "b1", projectId: "pr1", name: "Main", position: 0 };
const project = { id: "pr1", name: "Marketing Website Redesign" };

function bundleWith(overrides: Partial<BoardBundle["included"]>): BoardBundle {
  return {
    item: board,
    included: {
      lists: [
        {
          id: "l1",
          boardId: "b1",
          name: "Backlog",
          type: "active",
          position: 1,
          color: null,
        },
        {
          id: "l2",
          boardId: "b1",
          name: "Shipped",
          type: "closed",
          position: 2,
          color: null,
        },
        {
          id: "l3",
          boardId: "b1",
          name: "Archive",
          type: "archive",
          position: 3,
          color: null,
        },
      ],
      cards: [
        {
          id: "card1",
          boardId: "b1",
          listId: "l1",
          name: "Write copy",
          description: "Homepage",
          position: 1,
          dueDate: null,
          isDueCompleted: null,
          isClosed: null,
          commentsTotal: 0,
        },
      ],
      ...overrides,
    },
  };
}

const target = { project, board, boardCountInProject: 1 };

const card = (id: string, name: string, position: number) => ({
  id,
  boardId: "b1",
  listId: "l1",
  name,
  description: null,
  position,
  dueDate: null,
  isDueCompleted: null,
  isClosed: null,
  commentsTotal: 0,
});

// card1 links card2 from its checklist; card3 links nothing.
function linkedBundle(): BoardBundle {
  const bundle = bundleWith({
    taskLists: [{ id: "tl1", cardId: "card1", name: "Depends on" }],
    tasks: [
      {
        id: "t1",
        taskListId: "tl1",
        name: "Blocked by card 2",
        isCompleted: false,
        position: 1,
        linkedCardId: "card2",
      },
    ],
  });
  bundle.included.cards?.push(
    card("card2", "The dependency", 2),
    card("card3", "Another card", 3),
  );
  return bundle;
}

// card1 holds card2 and card3 holds card4, each created straight into its
// feature. card3 also links card2, which already has a feature, so that link
// would be a related one from a feature.
function twoFeaturesBundle(): BoardBundle {
  const bundle = linkedBundle();
  bundle.included.cards?.push(card("card4", "Pricing", 4));
  bundle.included.taskLists?.push({ id: "tl3", cardId: "card3", name: "Also" });
  bundle.included.tasks?.push(
    {
      id: "t2",
      taskListId: "tl3",
      name: "Pricing",
      isCompleted: false,
      position: 1,
      linkedCardId: "card4",
    },
    {
      id: "t3",
      taskListId: "tl3",
      name: "Same dependency",
      isCompleted: false,
      position: 2,
      linkedCardId: "card2",
    },
  );
  return bundle;
}

describe("migrate (dry run)", () => {
  it("reports counts without calling HypeHub", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(bundleWith({})),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: true,
      skipComments: false,
    });

    expect(calls).toEqual([]);
    expect(report?.columns).toBe(2);
    expect(report?.tasks).toBe(1);
    expect(report?.skippedLists).toEqual(["Archive"]);
  });

  it("counts comments from the denormalized card total", async () => {
    const bundle = bundleWith({});
    const [firstCard] = bundle.included.cards ?? [];
    if (firstCard) firstCard.commentsTotal = 4;

    const [report] = await migrate({
      planka: fakePlanka(bundle),
      kaneo: fakeKaneo([]),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: true,
      skipComments: false,
    });

    expect(report?.comments).toBe(4);
  });
});

describe("migrate (write)", () => {
  it("removes HypeHub's seeded columns before creating the PLANKA ones", async () => {
    const calls: Call[] = [];
    await migrate({
      planka: fakePlanka(bundleWith({})),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const sequence = calls.map((call) => call.method);
    const lastDelete = sequence.lastIndexOf("deleteColumn");
    const firstCreate = sequence.indexOf("createColumn");

    expect(sequence.filter((m) => m === "deleteColumn")).toHaveLength(2);
    expect(lastDelete).toBeLessThan(firstCreate);

    const created = calls
      .filter((call) => call.method === "createColumn")
      .map((call) => call.args[0]);
    expect(created).toEqual([
      { name: "Backlog", isFinal: false },
      { name: "Shipped", isFinal: true },
    ]);
  });

  it("avoids a project key that is already taken in the workspace", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(bundleWith({})),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    // "Marketing Website Redesign" -> MWR, which the fake workspace already has.
    expect(report?.projectKey).toBe("MWR-2");
  });

  it("attaches labels via createLabel so existing labels are never moved", async () => {
    const calls: Call[] = [];
    await migrate({
      planka: fakePlanka(
        bundleWith({
          labels: [
            {
              id: "lab1",
              boardId: "b1",
              name: "Urgent",
              color: "berry-red",
              position: 1,
            },
          ],
          cardLabels: [{ cardId: "card1", labelId: "lab1" }],
        }),
      ),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const labelCalls = calls
      .filter((call) => call.method === "createLabel")
      .map((call) => call.args[0]);

    expect(labelCalls).toEqual([
      { name: "Urgent", color: "#e83855", workspaceId: "ws_1" },
      { name: "Urgent", color: "#e83855", workspaceId: "ws_1", taskId: "t_1" },
    ]);
  });

  it("resolves an assignee by email, case-insensitively", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(
        bundleWith({
          cardMemberships: [{ cardId: "card1", userId: "pu1" }],
          users: [
            {
              id: "pu1",
              email: "sam@example.com",
              name: "Sam",
              username: null,
            },
          ],
        }),
      ),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const task = calls.find((call) => call.method === "createTask")
      ?.args[0] as { userId?: string };
    expect(task.userId).toBe("ku_1");
    expect(report?.assignees).toBe(1);
  });

  it("leaves the task unassigned when the member is not in the workspace", async () => {
    const calls: Call[] = [];
    await migrate({
      planka: fakePlanka(
        bundleWith({
          cardMemberships: [{ cardId: "card1", userId: "pu9" }],
          users: [
            {
              id: "pu9",
              email: "nobody@example.com",
              name: "Nobody",
              username: null,
            },
          ],
        }),
      ),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const task = calls.find((call) => call.method === "createTask")
      ?.args[0] as { userId?: string };
    expect(task.userId).toBeUndefined();
  });

  it("skips cards that live in archive or trash lists", async () => {
    const calls: Call[] = [];
    const bundle = bundleWith({});
    bundle.included.cards?.push({
      id: "card2",
      boardId: "b1",
      listId: "l3",
      name: "Old card",
      description: null,
      position: 1,
      dueDate: null,
      isDueCompleted: null,
      isClosed: null,
      commentsTotal: 0,
    });

    await migrate({
      planka: fakePlanka(bundle),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const titles = calls
      .filter((call) => call.method === "createTask")
      .map((call) => (call.args[0] as { title: string }).title);
    expect(titles).toEqual(["Write copy"]);
  });

  it("does not fetch comments when the card reports none", async () => {
    const calls: Call[] = [];
    await migrate({
      planka: fakePlanka(bundleWith({}), [
        {
          id: "cm1",
          cardId: "card1",
          userId: null,
          text: "hi",
          createdAt: null,
        },
      ]),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(calls.some((call) => call.method === "createComment")).toBe(false);
  });

  it("isolates a failing board instead of aborting the whole run", async () => {
    const failing = {
      async getBoard() {
        throw new Error("boom");
      },
      async listComments() {
        return { comments: [], users: [] };
      },
    } as unknown as PlankaClient;

    const reports = await migrate({
      planka: failing,
      kaneo: fakeKaneo([]),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(reports[0]?.failed).toBe(true);
    expect(reports[0]?.error).toBe("boom");
  });

  it("warns when PLANKA hid the assignee email instead of failing silently", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(
        bundleWith({
          cardMemberships: [{ cardId: "card1", userId: "pu1" }],
          users: [{ id: "pu1", email: null, name: "Hidden", username: null }],
        }),
      ),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(report?.assignees).toBe(0);
    expect(report?.warnings.join(" ")).toContain("PLANKA admin account");
  });

  it("warns when the assignee is not in the target workspace", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(
        bundleWith({
          cardMemberships: [{ cardId: "card1", userId: "pu9" }],
          users: [
            {
              id: "pu9",
              email: "outsider@example.com",
              name: "Outsider",
              username: null,
            },
          ],
        }),
      ),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(report?.warnings.join(" ")).toContain("Invite those people");
  });

  it("makes the card with a linked checklist item a feature holding the linked card, not checkbox text", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(linkedBundle()),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const created = calls
      .filter((call) => call.method === "createTask")
      .map(
        (call) =>
          call.args[0] as {
            title: string;
            description: string;
            type?: string;
            featureId?: string;
          },
      );
    // The feature comes first, so its task is created straight into it.
    expect(
      created.map((task) => [task.title, task.type, task.featureId]),
    ).toEqual([
      ["Write copy", "feature", undefined],
      ["The dependency", undefined, "t_1"],
      ["Another card", undefined, undefined],
    ]);
    expect(calls.some((call) => call.method === "setTaskFeature")).toBe(false);
    expect(calls.some((call) => call.method === "createTaskRelation")).toBe(
      false,
    );
    expect(report?.features).toBe(1);
    expect(report?.relations).toBe(1);

    expect(created.map((task) => task.description).join(" ")).not.toContain(
      "Blocked by card 2",
    );
  });

  it("keeps a card's first parent as its feature and links the others as related", async () => {
    const calls: Call[] = [];
    const bundle = linkedBundle();
    bundle.included.taskLists?.push({
      id: "tl3",
      cardId: "card3",
      name: "Also",
    });
    bundle.included.tasks?.push({
      id: "t2",
      taskListId: "tl3",
      name: "Same dependency",
      isCompleted: false,
      position: 1,
      linkedCardId: "card2",
    });

    const [report] = await migrate({
      planka: fakePlanka(bundle),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(
      calls
        .filter((call) => call.method === "createTask")
        .map((call) => (call.args[0] as { featureId?: string }).featureId),
    ).toEqual([undefined, "t_1", undefined]);
    expect(
      calls
        .filter((call) => call.method === "createTaskRelation")
        .map((call) => call.args[0]),
    ).toEqual([
      { sourceTaskId: "t_3", targetTaskId: "t_2", relationType: "related" },
    ]);
    expect(report?.features).toBe(1);
    expect(report?.relations).toBe(2);
  });

  it("leaves out a link from a feature whose cards all joined it on creation", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(twoFeaturesBundle()),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(
      calls
        .filter((call) => call.method === "createTask")
        .map((call) => {
          const input = call.args[0] as { type?: string; featureId?: string };
          return [input.type, input.featureId];
        }),
    ).toEqual([
      ["feature", undefined],
      [undefined, "t_1"],
      ["feature", undefined],
      [undefined, "t_3"],
    ]);
    expect(calls.some((call) => call.method === "setTaskFeature")).toBe(false);
    expect(calls.some((call) => call.method === "createTaskRelation")).toBe(
      false,
    );
    expect(report?.failed).toBe(false);
    expect(report?.features).toBe(2);
    expect(report?.relations).toBe(2);
    expect(report?.warnings).toEqual([
      "1 card link(s) to a feature were not copied: features don't have relations.",
    ]);
  });

  it("puts a card created before its feature into it once every card exists", async () => {
    const calls: Call[] = [];
    // card2, after card1 on the board, links card1.
    const bundle = linkedBundle();
    bundle.included.taskLists = [
      { id: "tl2", cardId: "card2", name: "Depends on" },
    ];
    bundle.included.tasks = [
      {
        id: "t1",
        taskListId: "tl2",
        name: "Needs the copy",
        isCompleted: false,
        position: 1,
        linkedCardId: "card1",
      },
    ];

    const [report] = await migrate({
      planka: fakePlanka(bundle),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(
      calls
        .filter((call) => call.method === "createTask")
        .map((call) => {
          const input = call.args[0] as { type?: string; featureId?: string };
          return [input.type, input.featureId];
        }),
    ).toEqual([
      [undefined, undefined],
      ["feature", undefined],
      [undefined, undefined],
    ]);
    expect(
      calls
        .filter((call) => call.method === "setTaskFeature")
        .map((call) => call.args),
    ).toEqual([["t_1", "t_2"]]);
    expect(report?.features).toBe(1);
    expect(report?.relations).toBe(1);
  });

  it("links the cards as related on a HypeHub server without features", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(linkedBundle()),
      kaneo: fakeKaneo(calls, { withoutFeatures: true }),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    expect(calls.some((call) => call.method === "setTaskFeature")).toBe(false);
    expect(
      calls.some(
        (call) =>
          call.method === "createTask" &&
          (call.args[0] as { featureId?: string }).featureId !== undefined,
      ),
    ).toBe(false);
    expect(
      calls
        .filter((call) => call.method === "createTaskRelation")
        .map((call) => call.args[0]),
    ).toEqual([
      { sourceTaskId: "t_1", targetTaskId: "t_2", relationType: "related" },
    ]);
    expect(report?.features).toBe(0);
    expect(report?.warnings.join(" ")).toContain("no features yet");
  });

  it("plans the features in a dry run", async () => {
    const calls: Call[] = [];
    const [report] = await migrate({
      planka: fakePlanka(linkedBundle()),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: true,
      skipComments: false,
    });

    expect(calls).toEqual([]);
    expect(report?.features).toBe(1);
    expect(report?.relations).toBe(1);
  });

  it("does not count links to a feature in a dry run", async () => {
    const [report] = await migrate({
      planka: fakePlanka(twoFeaturesBundle()),
      kaneo: fakeKaneo([]),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: true,
      skipComments: false,
    });

    expect(report?.features).toBe(2);
    expect(report?.relations).toBe(2);
  });

  it("attributes imported comments to the original PLANKA author", async () => {
    const calls: Call[] = [];
    const bundle = bundleWith({
      users: [{ id: "pu1", email: null, name: "Sam", username: null }],
    });
    const [firstCard] = bundle.included.cards ?? [];
    if (firstCard) firstCard.commentsTotal = 1;

    await migrate({
      planka: fakePlanka(bundle, [
        {
          id: "cm1",
          cardId: "card1",
          userId: "pu1",
          text: "Looks good",
          createdAt: "2026-03-04T10:00:00.000Z",
        },
      ]),
      kaneo: fakeKaneo(calls),
      workspaceId: "ws_1",
      targets: [target],
      dryRun: false,
      skipComments: false,
    });

    const comment = calls.find((call) => call.method === "createComment");
    expect(comment?.args[2]).toBe("Sam");
  });
});
