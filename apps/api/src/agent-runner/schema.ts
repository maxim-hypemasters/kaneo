import { AGENT_RUN_EVENT_KINDS, AGENT_RUN_KINDS } from "../agent/agent-types";
import { runnerQuestionsSchema } from "../agent/assessment-schema";
import { z } from "../openapi";

export const RUN_FAILURE_CODES = [
  "needs_input",
  "no_changes",
  "agent_failed",
  "timeout",
  "git_failed",
  "cancelled",
  "internal",
] as const;

export const runIdParam = z.object({
  runId: z
    .string()
    .min(1)
    .openapi({ param: { name: "runId", in: "path" } }),
});

// Optional to the validator so a missing header gets the same 409 as a
// superseded attempt, not a 400.
export const runAttemptHeaders = z.object({
  "x-kaneo-run-attempt": z
    .string()
    .optional()
    .openapi({
      param: { name: "x-kaneo-run-attempt", in: "header", required: true },
      description:
        "The `run.attempt` from the claim. A missing or malformed value, or one a later claim has superseded, gets 409 AI_AGENT_RUN_NOT_RUNNING.",
      example: "1",
    }),
});

export const claimBody = z
  .object({
    kinds: z.array(z.enum(AGENT_RUN_KINDS)).min(1),
    runnerVersion: z.string().trim().max(40).optional(),
    canPush: z.boolean().optional().openapi({
      description:
        "The runner holds GitHub write credentials, so it can take start runs. Omitted counts as false.",
    }),
  })
  .openapi("AgentRunnerClaimInput");

export const runEventsBody = z
  .object({
    events: z
      .array(
        z.object({
          kind: z.enum(AGENT_RUN_EVENT_KINDS),
          message: z.string().min(1).max(2000),
        }),
      )
      .min(1)
      .max(20),
  })
  .openapi("AgentRunEventsInput");

const httpsUrl = z
  .string()
  .url()
  .max(500)
  .refine((url) => url.startsWith("https://"), "Use an https URL");

export const shipResultBody = z
  .object({
    prUrl: httpsUrl,
    branch: z.string().trim().min(1).max(250),
    summary: z.string().trim().max(8000),
  })
  .openapi("AgentShipResultInput");

export const testCaseReportParams = runIdParam.extend({
  testCaseId: z
    .string()
    .min(1)
    .openapi({ param: { name: "testCaseId", in: "path" } }),
});

export const REPORT_ROUND_STATUSES = ["passed", "failed", "blocked"] as const;
// Screenshots show inline; logs download as attachments.
export const EVIDENCE_CONTENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
] as const;
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const REPORT_MAX_ROUNDS = 5;
export const REPORT_MAX_FILES = 8;

const evidenceFile = z.object({
  filename: z.string().regex(/^[\w-][\w.-]{0,99}$/, "Use a plain file name"),
  contentType: z.enum(EVIDENCE_CONTENT_TYPES),
  data: z
    .string()
    .min(1)
    .max(Math.ceil(EVIDENCE_MAX_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Use base64")
    .openapi({ description: "The file, base64-encoded; at most 5 MiB" }),
});

export const testCaseReportBody = z
  .object({
    pullRequestUrl: httpsUrl,
    branch: z.string().trim().min(1).max(250),
    rounds: z
      .array(
        z.object({
          status: z.enum(REPORT_ROUND_STATUSES),
          summary: z.string().trim().max(2000),
          evidence: z.array(evidenceFile).max(4),
        }),
      )
      .min(1)
      .max(REPORT_MAX_ROUNDS)
      .refine(
        (rounds) =>
          rounds.reduce((total, round) => total + round.evidence.length, 0) <=
          REPORT_MAX_FILES,
        `At most ${REPORT_MAX_FILES} evidence files in all`,
      )
      .openapi({
        description:
          "Each round of checking, oldest first: a fix came between two rounds. The last round's status becomes the test case's result.",
      }),
  })
  .openapi("AgentTestCaseReportInput");

export type TestCaseReportInput = z.infer<typeof testCaseReportBody>;

export const runFailureBody = z
  .object({
    code: z.enum(RUN_FAILURE_CODES),
    message: z.string().trim().max(2000),
    questions: runnerQuestionsSchema.optional(),
  })
  .openapi("AgentRunFailureInput");
