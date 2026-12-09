import { assessmentResultSchema } from "../agent/assessment-schema";
import { requireAgentEnabled } from "../agent/middleware/require-agent-enabled";
import { okSchema } from "../agent/response";
import {
  apiRouter,
  type BaseVariables,
  createRoute,
  errorResponse,
  jsonResponse,
} from "../openapi";
import { appendRunEvents } from "./controllers/append-run-events";
import { appendRunTranscript } from "./controllers/append-run-transcript";
import { claimRun } from "./controllers/claim-run";
import { completeAsk } from "./controllers/complete-ask";
import { completeAssessment } from "./controllers/complete-assessment";
import { completeShip } from "./controllers/complete-ship";
import { failRun } from "./controllers/fail-run";
import { heartbeatRun } from "./controllers/heartbeat-run";
import type { RunnerRunRef } from "./controllers/load-runner-run";
import { readRunInbox } from "./controllers/read-run-inbox";
import { takeRunMessages } from "./controllers/take-run-messages";
import { reportTestCase } from "./controllers/report-test-case";
import { requireRunnerToken } from "./middleware/require-runner-token";
import {
  heartbeatSchema,
  runContextSchema,
  runInboxSchema,
  takenMessagesSchema,
  testCaseReportSchema,
  transcriptResultSchema,
} from "./response";
import { parseRunAttempt } from "./run-attempt";
import {
  claimBody,
  runAttemptHeaders,
  runEventsBody,
  runFailureBody,
  runIdParam,
  shipResultBody,
  testCaseReportBody,
  testCaseReportParams,
  transcriptBody,
} from "./schema";
import { normalizeApiServerUrl } from "../utils/openapi-spec";

// Mounted before user authentication: these routes accept only a workspace
// runner token, sent as `Authorization: Bearer kar_...`.
const tags = ["AI agent runner"];
const security = [{ runnerToken: [] }];
const runner = [requireAgentEnabled, requireRunnerToken] as const;
const json = <T>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
const authErrors = {
  401: errorResponse("AI_AGENT_RUNNER_UNAUTHORIZED"),
  404: errorResponse("AI_AGENT_DISABLED on this instance"),
};
const runErrors = {
  ...authErrors,
  404: errorResponse("AI_AGENT_RUN_NOT_FOUND, or AI_AGENT_DISABLED"),
  409: errorResponse(
    "AI_AGENT_RUN_NOT_RUNNING when the run was cancelled or expired, or another claim superseded this attempt",
  ),
};
const chatRunErrors = {
  ...runErrors,
  409: errorResponse(
    "AI_AGENT_RUN_NOT_RUNNING when the run was cancelled or expired, or another claim superseded this attempt; AI_AGENT_RUN_NOT_CHAT for a run claimed without chat",
  ),
};
const ok = { 200: jsonResponse("Recorded", okSchema) };

type Variables = BaseVariables & { runnerWorkspaceId: string };

const runRef = (
  { runId }: { runId: string },
  headers: { "x-kaneo-run-attempt"?: string },
  workspaceId: string,
): RunnerRunRef => ({
  runId,
  workspaceId,
  attempt: parseRunAttempt(headers["x-kaneo-run-attempt"]),
});

const agentRunner = apiRouter<Variables>()
  .openapi(
    createRoute({
      method: "post",
      operationId: "claimAgentRun",
      path: "/claim",
      tags,
      security,
      summary: "Claim the next agent run",
      description:
        "Takes the next due run of the given kinds in the runner's workspace, with the task context it needs. 204 when there is nothing to do. The runner must heartbeat while it works, and send `run.attempt` as X-Kaneo-Run-Attempt on every request about the run.",
      middleware: [...runner],
      request: { body: json(claimBody) },
      responses: {
        200: jsonResponse("A claimed run and its context", runContextSchema),
        204: { description: "No run is due" },
        400: errorResponse("Invalid body"),
        ...authErrors,
      },
    }),
    async (c) => {
      const { kinds, runnerVersion, canPush, canChat } = c.req.valid("json");
      const claimed = await claimRun(c.get("runnerWorkspaceId"), kinds, {
        runnerVersion,
        canPush: canPush ?? false,
        canChat: canChat ?? false,
      });
      if (!claimed) return c.body(null, 204);
      return c.json(claimed, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "heartbeatAgentRun",
      path: "/runs/{runId}/heartbeat",
      tags,
      security,
      summary: "Keep a run claimed",
      middleware: [...runner],
      request: { params: runIdParam, headers: runAttemptHeaders },
      responses: {
        200: jsonResponse("Whether to stop", heartbeatSchema),
        ...runErrors,
      },
    }),
    async (c) =>
      c.json(
        await heartbeatRun(
          runRef(
            c.req.valid("param"),
            c.req.valid("header"),
            c.get("runnerWorkspaceId"),
          ),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "appendAgentRunEvents",
      path: "/runs/{runId}/events",
      tags,
      security,
      summary: "Report run progress",
      middleware: [...runner],
      request: {
        params: runIdParam,
        headers: runAttemptHeaders,
        body: json(runEventsBody),
      },
      responses: { ...ok, 400: errorResponse("Invalid body"), ...runErrors },
    }),
    async (c) => {
      await appendRunEvents(
        runRef(
          c.req.valid("param"),
          c.req.valid("header"),
          c.get("runnerWorkspaceId"),
        ),
        c.req.valid("json").events,
      );
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "completeAgentAssessment",
      path: "/runs/{runId}/assessment",
      tags,
      security,
      summary: "Report an assessment",
      description:
        "Finishes an assess run. A 400 lists the validation issues so the runner can ask the model to correct its answer.",
      middleware: [...runner],
      request: {
        params: runIdParam,
        headers: runAttemptHeaders,
        body: json(assessmentResultSchema),
      },
      responses: {
        ...ok,
        400: errorResponse("The assessment does not match the schema"),
        ...runErrors,
      },
    }),
    async (c) => {
      await completeAssessment(
        runRef(
          c.req.valid("param"),
          c.req.valid("header"),
          c.get("runnerWorkspaceId"),
        ),
        c.req.valid("json"),
      );
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "completeAgentShip",
      path: "/runs/{runId}/ship-result",
      tags,
      security,
      summary: "Report an opened pull request",
      description:
        "Finishes a ship run, or a start run that opened a draft pull request. A follow-up Ship that changed nothing sends pushed false and no prUrl.",
      middleware: [...runner],
      request: {
        params: runIdParam,
        headers: runAttemptHeaders,
        body: json(shipResultBody),
      },
      responses: { ...ok, 400: errorResponse("Invalid body"), ...runErrors },
    }),
    async (c) => {
      const { prUrl, ...result } = c.req.valid("json");
      await completeShip(
        runRef(
          c.req.valid("param"),
          c.req.valid("header"),
          c.get("runnerWorkspaceId"),
        ),
        { ...result, prUrl: prUrl ?? null },
      );
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "reportAgentTestCase",
      path: "/runs/{runId}/test-cases/{testCaseId}/report",
      tags,
      security,
      summary: "Report a checked test case",
      description:
        "Posts Hermes Agent's report on a test case a ship run checked, as a comment on the test case with its evidence, and sets the test case's result to the last round's. Only for a test case linked to the run's bug or to its task's milestone, and before the run's ship-result. Evidence files are attached only when the instance has file storage.",
      middleware: [...runner],
      request: {
        params: testCaseReportParams,
        headers: runAttemptHeaders,
        body: json(testCaseReportBody),
      },
      responses: {
        200: jsonResponse("The posted report", testCaseReportSchema),
        400: errorResponse(
          "Invalid body, or an evidence file that isn't what its type says",
        ),
        ...runErrors,
        404: errorResponse(
          "AI_AGENT_RUN_NOT_FOUND, AI_AGENT_TEST_CASE_NOT_FOUND when the test case isn't linked to the run's bug or milestone, or AI_AGENT_DISABLED",
        ),
      },
    }),
    async (c) => {
      const { runId, testCaseId } = c.req.valid("param");
      const api = normalizeApiServerUrl(
        process.env.KANEO_API_URL || new URL(c.req.url).origin,
      );
      return c.json(
        await reportTestCase(
          runRef({ runId }, c.req.valid("header"), c.get("runnerWorkspaceId")),
          testCaseId,
          c.req.valid("json"),
          api,
        ),
        200,
      );
    },
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "failAgentRun",
      path: "/runs/{runId}/fail",
      tags,
      security,
      summary: "Report a run that could not finish",
      description:
        "Ends the run. Questions sent with it are added to the task's open questions.",
      middleware: [...runner],
      request: {
        params: runIdParam,
        headers: runAttemptHeaders,
        body: json(runFailureBody),
      },
      responses: { ...ok, 400: errorResponse("Invalid body"), ...runErrors },
    }),
    async (c) => {
      await failRun(
        runRef(
          c.req.valid("param"),
          c.req.valid("header"),
          c.get("runnerWorkspaceId"),
        ),
        c.req.valid("json"),
      );
      return c.json({ ok: true as const }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      operationId: "getAgentRunInbox",
      path: "/runs/{runId}/inbox",
      tags,
      security,
      summary: "Check for people's messages",
      description:
        "How many chat messages a take would hand this run, and whether someone asked it to stop. While the run pushes its work or stops, messages wait for the next run, so none are counted. Reads only; the runner polls it while Hermes works.",
      middleware: [...runner],
      request: { params: runIdParam, headers: runAttemptHeaders },
      responses: {
        200: jsonResponse("The run's inbox", runInboxSchema),
        ...chatRunErrors,
      },
    }),
    async (c) =>
      c.json(
        await readRunInbox(
          runRef(
            c.req.valid("param"),
            c.req.valid("header"),
            c.get("runnerWorkspaceId"),
          ),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "takeAgentRunMessages",
      path: "/runs/{runId}/messages/take",
      tags,
      security,
      summary: "Take people's messages",
      description:
        "Marks the messages waiting for this run as delivered and adds them to the thread, oldest first, at the point Hermes reads them. Returns them for his prompt.",
      middleware: [...runner],
      request: { params: runIdParam, headers: runAttemptHeaders },
      responses: {
        200: jsonResponse("The messages taken", takenMessagesSchema),
        ...chatRunErrors,
      },
    }),
    async (c) =>
      c.json(
        await takeRunMessages(
          runRef(
            c.req.valid("param"),
            c.req.valid("header"),
            c.get("runnerWorkspaceId"),
          ),
        ),
        200,
      ),
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "appendAgentRunTranscript",
      path: "/runs/{runId}/transcript",
      tags,
      security,
      summary: "Add to the chat thread",
      description:
        "Records Hermes's messages, tool calls and the runner's system lines in the task's thread. Entries are numbered per attempt, so a retried post is safe. Past the run's limits one truncated line is written and later entries are skipped.",
      middleware: [...runner],
      request: {
        params: runIdParam,
        headers: runAttemptHeaders,
        body: json(transcriptBody),
      },
      responses: {
        200: jsonResponse("Recorded", transcriptResultSchema),
        400: errorResponse("Invalid body"),
        ...chatRunErrors,
      },
    }),
    async (c) => {
      const { capped } = await appendRunTranscript(
        runRef(
          c.req.valid("param"),
          c.req.valid("header"),
          c.get("runnerWorkspaceId"),
        ),
        c.req.valid("json").entries,
      );
      return c.json({ ok: true as const, capped }, 200);
    },
  )
  .openapi(
    createRoute({
      method: "post",
      operationId: "completeAgentAsk",
      path: "/runs/{runId}/complete",
      tags,
      security,
      summary: "Finish an ask",
      description:
        "Ends an ask run once Hermes answered the messages he took. Messages still waiting for it, or sent later, start a new ask; the runner should check its inbox first.",
      middleware: [...runner],
      request: { params: runIdParam, headers: runAttemptHeaders },
      responses: { ...ok, ...chatRunErrors },
    }),
    async (c) => {
      await completeAsk(
        runRef(
          c.req.valid("param"),
          c.req.valid("header"),
          c.get("runnerWorkspaceId"),
        ),
      );
      return c.json({ ok: true as const }, 200);
    },
  );

export default agentRunner;
