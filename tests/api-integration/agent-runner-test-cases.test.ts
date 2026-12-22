import { asc, eq } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { S3Client } from "../../apps/api/node_modules/@aws-sdk/client-s3";
import db, { schema } from "../../apps/api/src/database";
import {
  addPlanningCandidates,
  type Claim,
  expectError,
  readyToShip,
  setupAgentWorkspace,
} from "./helpers/agent";
import { resetTestDatabase } from "./helpers/database";

const publish = vi.hoisted(() => vi.fn());
vi.mock("../../apps/api/src/events", async (original) => {
  const { awaitEventHandlers } = await import("./helpers/await-event-handlers");
  const events = await awaitEventHandlers(original);
  publish.mockImplementation(events.publishEvent);
  return { ...events, publishEvent: publish };
});

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("pixels"),
]);
const LOG = Buffer.from("FAIL login.test.ts\n");
const prUrl = "https://github.com/acme/app/pull/12";

beforeEach(async () => {
  await resetTestDatabase();
  publish.mockClear();
  vi.stubEnv("KANEO_API_URL", "https://kaneo.example/api");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function stubStorage() {
  vi.stubEnv("S3_ENDPOINT", "https://storage.example.test");
  vi.stubEnv("S3_BUCKET", "local-test-bucket");
  vi.stubEnv("S3_ACCESS_KEY_ID", "local-test-key");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "local-test-secret");
  vi.stubEnv("S3_KEY_PREFIX", "");
  return vi.spyOn(S3Client.prototype, "send").mockResolvedValue({} as never);
}

function noStorage() {
  vi.stubEnv("S3_ENDPOINT", "");
  vi.stubEnv("S3_BUCKET", "");
}

async function addTestCase(
  projectId: string,
  values: Partial<typeof schema.testCaseTable.$inferInsert> = {},
) {
  const [testCase] = await db
    .insert(schema.testCaseTable)
    .values({ projectId, title: "Sign in", ...values })
    .returning();
  return testCase!;
}

const testCase = async (id: string) =>
  (
    await db
      .select()
      .from(schema.testCaseTable)
      .where(eq(schema.testCaseTable.id, id))
  )[0]!;

const reportComments = (testCaseId: string) =>
  db
    .select()
    .from(schema.testCaseCommentTable)
    .where(eq(schema.testCaseCommentTable.testCaseId, testCaseId));

type Shipping = Awaited<ReturnType<typeof readyToShip>>;

const report = (
  ctx: Shipping,
  claimed: Claim,
  testCaseId: string,
  body: unknown,
) => ctx.runCall(ctx.token, claimed, `test-cases/${testCaseId}/report`, body);

const passedRound = (summary = "Signed in.", evidence: unknown[] = []) => ({
  status: "passed",
  summary,
  evidence,
});

describe("Ship test cases", () => {
  it("gives a Ship of a bug the test cases linked to it", async () => {
    const ctx = await readyToShip();
    const first = await addTestCase(ctx.project.id, {
      bugId: ctx.task.id,
      title: "Sign in with email",
      description: "A member account",
      steps: `Ask <kaneo-mention id="${ctx.admin.id}" label="Ada Admin"></kaneo-mention>, then submit`,
      expectedResult: "The board opens",
      status: "failed",
    });
    const second = await addTestCase(ctx.project.id, {
      bugId: ctx.task.id,
      title: "Sign out",
    });
    await addTestCase(ctx.project.id, { title: "Unrelated" });

    const claimed = await ctx.claim(ctx.token, ["ship"]);
    expect(claimed!.context.testCases).toEqual({
      source: "bug",
      milestoneTitle: null,
      total: 2,
      cases: [
        {
          id: first.id,
          title: "Sign in with email",
          preconditions: "A member account",
          steps: "Ask Ada Admin, then submit",
          expectedResult: "The board opens",
          status: "failed",
        },
        {
          id: second.id,
          title: "Sign out",
          preconditions: "",
          steps: "",
          expectedResult: "",
          status: "not_run",
        },
      ],
    });
  });

  it("gives a Ship of a task its milestone's test cases, and none without a milestone", async () => {
    let milestoneId = "";
    const ctx = await readyToShip(async (ctx) => {
      const { milestone } = await addPlanningCandidates(
        ctx.project.id,
        ctx.task.id,
      );
      milestoneId = milestone.id;
      await db
        .update(schema.taskTable)
        .set({ type: "task", milestoneId })
        .where(eq(schema.taskTable.id, ctx.task.id));
    });
    const inMilestone = await addTestCase(ctx.project.id, { milestoneId });
    await addTestCase(ctx.project.id, {
      bugId: ctx.task.id,
      title: "Old link",
    });
    const claimed = await ctx.claim(ctx.token, ["ship"]);
    expect(claimed!.context.testCases).toMatchObject({
      source: "milestone",
      milestoneTitle: "Beta",
      total: 1,
      cases: [{ id: inMilestone.id }],
    });

    const bare = await readyToShip(async (ctx) => {
      await db
        .update(schema.taskTable)
        .set({ type: "task" })
        .where(eq(schema.taskTable.id, ctx.task.id));
    });
    await addTestCase(bare.project.id, { bugId: bare.task.id });
    expect(
      (await bare.claim(bare.token, ["ship"]))!.context.testCases,
    ).toBeNull();
  });

  it("gives a readiness check no test cases", async () => {
    const ctx = await setupAgentWorkspace();
    await ctx.enable();
    const token = await ctx.createRunnerToken();
    await addTestCase(ctx.project.id, { bugId: ctx.task.id });
    await ctx.call(ctx.member, "POST", `/agent/task/${ctx.task.id}/assess`);
    const claimed = await ctx.claim(token, ["assess"]);
    expect(claimed!.context.testCases).toBeNull();
  });

  it("posts Hermes's report with its evidence and sets the result", async () => {
    const send = stubStorage();
    const ctx = await readyToShip();
    const linked = await addTestCase(ctx.project.id, { bugId: ctx.task.id });
    const claimed = await ctx.claim(ctx.token, ["ship"]);
    const branch = claimed!.context.branchName;

    const response = await report(ctx, claimed!, linked.id, {
      pullRequestUrl: prUrl,
      branch,
      rounds: [
        {
          status: "failed",
          summary: "Submit did nothing; fixed the handler.",
          evidence: [
            {
              filename: "round-1-vitest.log",
              contentType: "text/plain",
              data: LOG.toString("base64"),
            },
          ],
        },
        passedRound("Signed in.", [
          {
            filename: "round-2-page.png",
            contentType: "image/png",
            data: PNG.toString("base64"),
          },
        ]),
      ],
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      commentId: string;
      attached: number;
    };
    expect(body.attached).toBe(2);

    expect((await testCase(linked.id)).status).toBe("passed");
    const assets = await db
      .select()
      .from(schema.assetTable)
      .orderBy(asc(schema.assetTable.filename));
    expect(assets).toMatchObject([
      {
        testCaseId: linked.id,
        taskId: null,
        surface: "comment",
        kind: "attachment",
        filename: "round-1-vitest.log",
        mimeType: "text/plain",
        size: LOG.length,
        createdBy: null,
      },
      {
        testCaseId: linked.id,
        surface: "comment",
        kind: "image",
        filename: "round-2-page.png",
        mimeType: "image/png",
        size: PNG.length,
        createdBy: null,
      },
    ]);
    const [log, screenshot] = assets;
    const puts = send.mock.calls.map(
      ([command]) => (command as { input: Record<string, unknown> }).input,
    );
    expect(puts).toMatchObject([
      { Key: log!.objectKey, ContentType: "text/plain", Body: LOG },
      { Key: screenshot!.objectKey, ContentType: "image/png", Body: PNG },
    ]);
    expect(log!.objectKey).toContain(`/test-case/${linked.id}/comments/`);

    const [comment] = await reportComments(linked.id);
    expect(comment).toMatchObject({
      id: body.commentId,
      userId: null,
      externalSource: "hermes",
    });
    expect(comment!.content).toBe(
      [
        `**Passed** after 2 rounds, checked against [Pull request #12](${prUrl}) from \`${branch}\`.`,
        "**Round 1: Failed**",
        "Submit did nothing; fixed the handler.",
        `<kaneo-attachment url="https://kaneo.example/api/asset/${log!.id}" filename="round-1-vitest.log" mime-type="text/plain" size="${LOG.length}" />`,
        "**Round 2: Passed**",
        "Signed in.",
        `![round-2-page.png](https://kaneo.example/api/asset/${screenshot!.id})`,
      ].join("\n\n"),
    );

    const listed = await ctx.call(
      ctx.viewer,
      "GET",
      `/test-case/${linked.id}/comments`,
    );
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as { data: unknown[] }).data).toMatchObject([
      { id: body.commentId, author: null, externalSource: "hermes" },
    ]);
    expect(publish).toHaveBeenCalledWith(
      "test-case.changed",
      expect.objectContaining({
        projectId: ctx.project.id,
        testCaseId: linked.id,
      }),
    );
    expect(publish).toHaveBeenCalledWith(
      "test-case.comment.changed",
      expect.objectContaining({
        projectId: ctx.project.id,
        testCaseId: linked.id,
      }),
    );

    // The files go with the test case, as people's uploads do.
    expect(
      (await ctx.call(ctx.admin, "DELETE", `/test-case/${linked.id}`)).status,
    ).toBe(200);
    expect(await db.select().from(schema.assetTable)).toEqual([]);
    expect(
      (await db.select().from(schema.storageCleanupTable))
        .map((row) => row.objectKey)
        .sort(),
    ).toEqual([log!.objectKey, screenshot!.objectKey].sort());
  });

  it("posts the report as text without file storage, keeping no mentions or images", async () => {
    noStorage();
    const ctx = await readyToShip();
    const linked = await addTestCase(ctx.project.id, { bugId: ctx.task.id });
    const claimed = await ctx.claim(ctx.token, ["ship"]);

    const response = await report(ctx, claimed!, linked.id, {
      pullRequestUrl: prUrl,
      branch: claimed!.context.branchName,
      rounds: [
        {
          status: "blocked",
          summary: `No browser. Ask <kaneo-mention id="${ctx.admin.id}" label="Ada Admin"></kaneo-mention> ![x](https://evil.example/p.png)`,
          evidence: [
            {
              filename: "round-1.log",
              contentType: "text/plain",
              data: LOG.toString("base64"),
            },
          ],
        },
      ],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ attached: 0 });

    const [comment] = await reportComments(linked.id);
    expect(comment!.content).toContain("No browser. Ask Ada Admin x");
    expect(comment!.content).not.toContain("kaneo-mention");
    expect(comment!.content).not.toContain("evil.example");
    expect(comment!.content).toContain(
      "_The evidence files weren't attached: this HypeHub instance has no file storage._",
    );
    expect((await testCase(linked.id)).status).toBe("blocked");
    expect(await db.select().from(schema.assetTable)).toEqual([]);
    expect(await db.select().from(schema.notificationTable)).toEqual([]);
  });

  it("refuses a test case outside the Ship, a file that isn't what it says, and a finished run", async () => {
    noStorage();
    const ctx = await readyToShip();
    const linked = await addTestCase(ctx.project.id, { bugId: ctx.task.id });
    const unlinked = await addTestCase(ctx.project.id, { title: "Elsewhere" });
    const claimed = await ctx.claim(ctx.token, ["ship"]);
    const body = {
      pullRequestUrl: prUrl,
      branch: claimed!.context.branchName,
      rounds: [passedRound()],
    };

    await expectError(
      await report(ctx, claimed!, unlinked.id, body),
      404,
      "AI_AGENT_TEST_CASE_NOT_FOUND",
    );
    expect((await testCase(unlinked.id)).status).toBe("not_run");
    expect(await reportComments(unlinked.id)).toEqual([]);

    const disguised = await report(ctx, claimed!, linked.id, {
      ...body,
      rounds: [
        passedRound("Signed in.", [
          {
            filename: "page.png",
            contentType: "image/png",
            data: Buffer.from("<svg onload=alert(1)>").toString("base64"),
          },
        ]),
      ],
    });
    expect(disguised.status).toBe(400);
    expect(await reportComments(linked.id)).toEqual([]);

    expect(
      (
        await ctx.runCall(ctx.token, claimed!, "ship-result", {
          prUrl,
          branch: claimed!.context.branchName,
          summary: "Fixed.",
        })
      ).status,
    ).toBe(200);
    await expectError(
      await report(ctx, claimed!, linked.id, body),
      409,
      "AI_AGENT_RUN_NOT_RUNNING",
    );
    expect(await reportComments(linked.id)).toEqual([]);
  });

  it("answers the report route with 404 when DISABLE_AI_AGENT=true", async () => {
    const ctx = await readyToShip();
    const linked = await addTestCase(ctx.project.id, { bugId: ctx.task.id });
    const claimed = await ctx.claim(ctx.token, ["ship"]);
    vi.stubEnv("DISABLE_AI_AGENT", "true");
    await expectError(
      await report(ctx, claimed!, linked.id, {
        pullRequestUrl: prUrl,
        branch: claimed!.context.branchName,
        rounds: [passedRound()],
      }),
      404,
      "AI_AGENT_DISABLED",
    );
  });
});
