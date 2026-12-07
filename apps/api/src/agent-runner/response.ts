import { AGENT_RUN_KINDS, FIELD_SUGGESTION_KINDS } from "../agent/agent-types";
import { z } from "../openapi";
import { TEST_CASE_STATUSES } from "../test-case/test-case-status";

export const planningContextSchema = z
  .object({
    missing: z.array(z.enum(FIELD_SUGGESTION_KINDS)).openapi({
      description: "The fields the agent may recommend a value for",
    }),
    estimateDayMinutes: z.number().int().openapi({
      description: "Working minutes in one day of the project's estimates",
    }),
    people: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        openTasks: z.number().int(),
      }),
    ),
    features: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        milestones: z.array(z.object({ id: z.string(), title: z.string() })),
      }),
    ),
    releases: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        submissionDate: z.string(),
      }),
    ),
    testCaseTarget: z.enum(["bug", "milestone", "description"]).nullable(),
  })
  .openapi("AgentPlanningContext");

export type PlanningContext = z.infer<typeof planningContextSchema>;

export const shipTestCasesSchema = z
  .object({
    source: z.enum(["bug", "milestone"]).openapi({
      description:
        "bug: the test cases linked to the bug, all to be checked. milestone: the test cases of the task's milestone, of which only those the change affects are checked.",
    }),
    milestoneTitle: z.string().nullable(),
    total: z.number().int().openapi({
      description: "How many test cases the source has; at most 50 are listed",
    }),
    cases: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        preconditions: z.string(),
        steps: z.string(),
        expectedResult: z.string(),
        status: z.enum(TEST_CASE_STATUSES),
      }),
    ),
  })
  .openapi("AgentShipTestCases");

export const runContextSchema = z
  .object({
    run: z.object({
      id: z.string(),
      kind: z.enum(AGENT_RUN_KINDS),
      attempt: z.number().int().openapi({
        description:
          "Send as X-Kaneo-Run-Attempt on every request about this run; a later claim of the same run supersedes it",
      }),
    }),
    context: z.object({
      task: z.object({
        id: z.string(),
        ticketId: z.string(),
        type: z.string(),
        title: z.string(),
        description: z.string(),
        priority: z.string().nullable(),
        status: z.string().nullable(),
        labels: z.array(z.string()),
        url: z.string(),
      }),
      comments: z.array(
        z.object({
          author: z.string(),
          content: z.string(),
          createdAt: z.string(),
        }),
      ),
      clarifications: z.array(
        z.object({ question: z.string(), answer: z.string() }),
      ),
      relatedTasks: z.array(
        z.object({
          ticketId: z.string(),
          title: z.string(),
          relation: z.string(),
        }),
      ),
      project: z.object({
        name: z.string(),
        repository: z.string().nullable(),
        baseBranch: z.string(),
        instructions: z.string(),
      }),
      branchName: z.string(),
      resultSchema: z.record(z.string(), z.unknown()).nullable().openapi({
        description:
          "For assess runs, the JSON Schema the assessment must match",
      }),
      planning: planningContextSchema.nullable().openapi({
        description:
          "For assess runs, the candidates for the task's empty fields; null otherwise",
      }),
      testCases: shipTestCasesSchema.nullable().openapi({
        description:
          "For ship runs, the test cases to check after the work and report on; null otherwise, or when there are none",
      }),
    }),
  })
  .openapi("AgentRunClaim");

export const heartbeatSchema = z.object({ cancelRequested: z.boolean() });

export const testCaseReportSchema = z
  .object({
    commentId: z.string(),
    attached: z.number().int().openapi({
      description:
        "Evidence files attached to the report; none when the instance has no file storage",
    }),
  })
  .openapi("AgentTestCaseReport");
