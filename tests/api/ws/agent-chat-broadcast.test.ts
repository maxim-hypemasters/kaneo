import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

vi.mock("../../../apps/api/src/events", () => ({
  subscribeToEvent: vi.fn(),
  publishEvent: vi.fn(),
}));

// Who may read a project has its own tests; here every connection may.
vi.mock("../../../apps/api/src/ws/project-read-access", () => ({
  getProjectReadAccess: async (
    _workspaceId: string,
    recipients: Array<{ userId: string }>,
  ) => ({
    readers: new Set(recipients.map((conn) => conn.userId)),
    apiKeys: new Map(),
  }),
}));

import { subscribeToEvent } from "../../../apps/api/src/events";
import {
  addConnection,
  initializeWebSocketAdapter,
  removeConnection,
  shutdownWebSocketAdapter,
} from "../../../apps/api/src/ws/index";

const chatUpdated = vi
  .mocked(subscribeToEvent)
  .mock.calls.find(([event]) => event === "agent.chat_updated")![1];

function makeFakeWs() {
  return {
    send: vi.fn(),
    close: vi.fn(),
    readyState: 1,
    raw: undefined,
    url: null,
    protocol: null,
  } as never;
}

const sent = (ws: unknown) =>
  (ws as { send: ReturnType<typeof vi.fn> }).send.mock.calls.map(([payload]) =>
    JSON.parse(payload),
  );

describe("chat updates over WebSockets", () => {
  beforeEach(async () => {
    delete process.env.REDIS_URL;
    await initializeWebSocketAdapter();
  });

  afterEach(async () => {
    await shutdownWebSocketAdapter();
  });

  it("forwards ids only, to every window including the sender's", async () => {
    const sender = makeFakeWs();
    const reader = makeFakeWs();
    const senderConn = addConnection(
      "proj-1",
      sender,
      "user-1",
      "init-sender",
      "workspace",
    );
    const readerConn = addConnection(
      "proj-1",
      reader,
      "user-2",
      "init-reader",
      "workspace",
    );
    await chatUpdated({
      projectId: "proj-1",
      taskId: "task-1",
      initiatorId: "init-sender",
      body: "Where is login handled?",
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const update = {
      type: "TASK_AGENT_CHAT_UPDATED",
      projectId: "proj-1",
      taskId: "task-1",
    };
    expect(sent(sender)).toEqual([update]);
    expect(sent(reader)).toEqual([update]);
    removeConnection("proj-1", senderConn);
    removeConnection("proj-1", readerConn);
  });

  it("keeps two tasks apart in one batch, and coalesces repeats per task", async () => {
    const ws = makeFakeWs();
    const conn = addConnection("proj-1", ws, "user-1", "init-1", "workspace");
    for (const taskId of ["task-1", "task-2", "task-1"])
      await chatUpdated({ projectId: "proj-1", taskId });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(
      sent(ws)
        .map((message) => message.taskId)
        .sort(),
    ).toEqual(["task-1", "task-2"]);
    removeConnection("proj-1", conn);
  });

  it("ignores an update without a task", async () => {
    const ws = makeFakeWs();
    const conn = addConnection("proj-1", ws, "user-1", "init-1", "workspace");
    await chatUpdated({ projectId: "proj-1", taskId: "" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent(ws)).toEqual([]);
    removeConnection("proj-1", conn);
  });
});

vi.mock(
  "../../../apps/api/src/project-access/filter-users-with-project-access",
  () => ({
    filterUsersWithProjectAccess: async (userIds: Iterable<string>) =>
      new Set(userIds),
  }),
);
vi.mock("../../../apps/api/src/database", () => ({
  default: {
    select: (fields: Record<string, unknown>) => ({
      from: () => ({
        where: () =>
          fields.userId
            ? Promise.resolve([{ userId: "user-1" }, { userId: "user-2" }])
            : { limit: async () => [{ workspaceId: "workspace" }] },
      }),
    }),
  },
}));
