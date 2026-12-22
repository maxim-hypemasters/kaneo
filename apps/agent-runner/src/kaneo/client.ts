import type { AgentRunnerAppType } from "@kaneo/api";
import { hc, type InferRequestType, type InferResponseType } from "hono/client";
import { RUNNER_VERSION } from "../version";

export class KaneoError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HypeHub answered ${status}: ${body.slice(0, 300)}`);
  }
}

function createHonoClient(
  apiUrl: string,
  token: string,
  fetch?: typeof globalThis.fetch,
) {
  return hc<AgentRunnerAppType>(apiUrl, {
    headers: { authorization: `Bearer ${token}` },
    fetch,
  });
}

type Hono = ReturnType<typeof createHonoClient>;
type RunRoutes = Hono["agent-runner"]["runs"][":runId"];
export type RunClaim = InferResponseType<
  Hono["agent-runner"]["claim"]["$post"],
  200
>;
export type RunContext = RunClaim["context"];
// Present when the run writes the chat thread and takes people's messages.
export type ChatContext = NonNullable<RunContext["chat"]>;
export type AgentRunKind = RunClaim["run"]["kind"];
// The claim a run-scoped request speaks for.
export type RunRef = Pick<RunClaim["run"], "id" | "attempt">;
export type ProgressEvent = { kind: "step" | "tool" | "log"; message: string };
type ReportRoute =
  Hono["agent-runner"]["runs"][":runId"]["test-cases"][":testCaseId"]["report"]["$post"];
export type TestCaseReport = InferRequestType<ReportRoute>["json"];
export type QuestionInput = {
  text: string;
  options: string[];
  blocking: boolean;
};
export type FailureCode =
  | "needs_input"
  | "no_changes"
  | "agent_failed"
  | "timeout"
  | "git_failed"
  | "cancelled"
  | "internal";
export type ShipResultInput =
  | { prUrl: string; branch: string; summary: string; pushed?: true }
  // A follow-up that changed nothing: no push and no pull request link.
  | { branch: string; summary: string; pushed: false };
export type RunInbox = InferResponseType<RunRoutes["inbox"]["$get"], 200>;
export type TakenMessage = InferResponseType<
  RunRoutes["messages"]["take"]["$post"],
  200
>["messages"][number];
export type TranscriptEntry = InferRequestType<
  RunRoutes["transcript"]["$post"]
>["json"]["entries"][number];
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;
// An entry before the transcript buffer numbers it.
export type TranscriptDraft = DistributiveOmit<TranscriptEntry, "seq">;
export type RunnerSystemData = Extract<
  TranscriptDraft,
  { kind: "system" }
>["system"];

type AnyResponse = { ok: boolean; status: number; text(): Promise<string> };

async function ok<T extends AnyResponse>(response: T): Promise<T> {
  if (response.ok) return response;
  throw new KaneoError(response.status, await response.text());
}

/**
 * The runner's side of /api/agent-runner. Every request about a run names
 * the claim's attempt, so Kaneo refuses one a later claim superseded. Every
 * claim says whether the runner can push, which decides whether Kaneo queues
 * start runs at all, and whether it can chat, which decides whether it gets
 * asks and follow-up Ships, and whether its runs write the chat thread.
 */
export function createKaneoClient(
  apiUrl: string,
  token: string,
  options: {
    canPush: boolean;
    canChat: boolean;
    fetch?: typeof globalThis.fetch;
  },
) {
  const runner = createHonoClient(apiUrl, token, options.fetch)["agent-runner"];
  const run = runner.runs[":runId"];
  const scope = (ref: RunRef) => ({
    param: { runId: ref.id },
    header: { "x-kaneo-run-attempt": String(ref.attempt) },
  });

  return {
    async claim(kinds: AgentRunKind[]): Promise<RunClaim | null> {
      const response = await ok(
        await runner.claim.$post({
          json: {
            kinds,
            runnerVersion: RUNNER_VERSION,
            canPush: options.canPush,
            canChat: options.canChat,
          },
        }),
      );
      if (response.status === 204) return null;
      return (await response.json()) as RunClaim;
    },
    async heartbeat(ref: RunRef): Promise<{ cancelRequested: boolean }> {
      const response = await ok(await run.heartbeat.$post(scope(ref)));
      return (await response.json()) as { cancelRequested: boolean };
    },
    async events(ref: RunRef, events: ProgressEvent[]) {
      await ok(await run.events.$post({ ...scope(ref), json: { events } }));
    },
    /** Returns the validation error text on a 400 so the model can fix it. */
    async assessment(ref: RunRef, result: unknown): Promise<string | null> {
      const response = await run.assessment.$post({
        ...scope(ref),
        json: result as never,
      });
      if (response.status === 400) return response.text();
      await ok(response);
      return null;
    },
    async shipResult(ref: RunRef, result: ShipResultInput) {
      await ok(await run["ship-result"].$post({ ...scope(ref), json: result }));
    },
    /** One checked test case's report, sent before the run's ship result. */
    async testCaseReport(
      ref: RunRef,
      testCaseId: string,
      report: TestCaseReport,
    ): Promise<{ commentId: string; attached: number }> {
      const response = await ok(
        await run["test-cases"][":testCaseId"].report.$post({
          param: { runId: ref.id, testCaseId },
          header: { "x-kaneo-run-attempt": String(ref.attempt) },
          json: report,
        }),
      );
      return (await response.json()) as { commentId: string; attached: number };
    },
    async fail(
      ref: RunRef,
      failure: {
        code: FailureCode;
        message: string;
        questions?: QuestionInput[];
      },
    ) {
      await ok(await run.fail.$post({ ...scope(ref), json: failure }));
    },
    /** How many messages wait for the run, and whether to stop. */
    async inbox(ref: RunRef): Promise<RunInbox> {
      const response = await ok(await run.inbox.$get(scope(ref)));
      return (await response.json()) as RunInbox;
    },
    /** Takes the waiting messages, oldest first; Kaneo adds them to the thread. */
    async takeMessages(ref: RunRef): Promise<TakenMessage[]> {
      const response = await ok(await run.messages.take.$post(scope(ref)));
      const { messages } = (await response.json()) as {
        messages: TakenMessage[];
      };
      return messages;
    },
    /** capped: the run reached its thread limit, so later entries are dropped. */
    async appendTranscript(
      ref: RunRef,
      entries: TranscriptEntry[],
    ): Promise<{ capped: boolean }> {
      const response = await ok(
        await run.transcript.$post({ ...scope(ref), json: { entries } }),
      );
      const { capped } = (await response.json()) as { capped: boolean };
      return { capped };
    },
    /** Ends an ask once Hermes answered and no message waits for it. */
    async completeAsk(ref: RunRef) {
      await ok(await run.complete.$post(scope(ref)));
    },
  };
}

export type KaneoClient = ReturnType<typeof createKaneoClient>;
