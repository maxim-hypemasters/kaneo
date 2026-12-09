// An ask answers people's chat messages from the task and the code, without
// changing anything.
export const AGENT_RUN_KINDS = ["assess", "ship", "start", "ask"] as const;
export type AgentRunKind = (typeof AGENT_RUN_KINDS)[number];

// Runs that push to the task's branch; a task has at most one active.
export const WORK_RUN_KINDS = ["ship", "start"] as const;
export type WorkRunKind = (typeof WORK_RUN_KINDS)[number];

export const FIELD_SUGGESTION_KINDS = [
  "assignee",
  "priority",
  "feature",
  "milestone",
  "release",
  "estimate",
  "test_cases",
] as const;
export type FieldSuggestionKind = (typeof FIELD_SUGGESTION_KINDS)[number];

export const AGENT_RUN_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const READINESS_VERDICTS = [
  "not_ready",
  "needs_clarification",
  "ready",
] as const;
export type ReadinessVerdict = (typeof READINESS_VERDICTS)[number];

export const AGENT_RUN_EVENT_KINDS = ["step", "tool", "log"] as const;
export type AgentRunEventKind = (typeof AGENT_RUN_EVENT_KINDS)[number];

// Runs that read people's chat messages while they work.
export const CHAT_RUN_KINDS = ["ask", "ship"] as const;
export type ChatRunKind = (typeof CHAT_RUN_KINDS)[number];

// Where a running chat run stands: waiting for a reply to its questions, or
// pushing its work, after which new messages wait for the next run.
export const AGENT_RUN_PHASES = ["waiting_reply", "finishing"] as const;
export type AgentRunPhase = (typeof AGENT_RUN_PHASES)[number];

export const CHAT_ENTRY_KINDS = [
  "person",
  "hermes",
  "tool",
  "tool_failed",
  "system",
] as const;
export type ChatEntryKind = (typeof CHAT_ENTRY_KINDS)[number];

// System lines in the thread. The runner writes its own codes; the API alone
// writes the others, so a runner cannot fake a finished run.
export const RUNNER_SYSTEM_CODES = [
  "step",
  "interrupted",
  "resumed",
  "finishing",
  "needs_input",
  "waiting_reply",
  "no_reply",
  "session_restarted",
] as const;
export type RunnerSystemCode = (typeof RUNNER_SYSTEM_CODES)[number];

export const API_SYSTEM_CODES = [
  "run_started",
  "run_restarted",
  "run_finished",
  "truncated",
] as const;
export type ApiSystemCode = (typeof API_SYSTEM_CODES)[number];

export const CHAT_SYSTEM_CODES = [
  ...RUNNER_SYSTEM_CODES,
  ...API_SYSTEM_CODES,
] as const;
export type ChatSystemCode = (typeof CHAT_SYSTEM_CODES)[number];

export const CHAT_MESSAGE_STATUSES = [
  "queued",
  "delivered",
  "dropped",
] as const;
export type ChatMessageStatus = (typeof CHAT_MESSAGE_STATUSES)[number];

// What a message sent now does: starts an ask that answers it; interrupts
// the running ask or Ship; replies to the questions a Ship waits on; waits
// for a queued or finishing run; or starts follow-up work after a Ship.
export const CHAT_MODES = [
  "answer",
  "interrupt",
  "reply",
  "queued",
  "follow_up",
] as const;
export type ChatMode = (typeof CHAT_MODES)[number];

// Why a message cannot be sent now. The last three apply to follow-ups only.
export const CHAT_BLOCKERS = [
  "runner_missing",
  "runner_cannot_chat",
  "archived",
  "stopping",
  "in_triage",
  "no_repository",
  "start_in_progress",
] as const;
export type ChatBlocker = (typeof CHAT_BLOCKERS)[number];

// Why a message was dropped without Hermes reading it: its run was stopped,
// two runs ended without taking it, the agent was turned off, or a blocker
// now applies.
export const CHAT_DROP_REASONS = [
  "cancelled",
  "not_delivered",
  "agent_disabled",
  ...CHAT_BLOCKERS,
] as const;
export type ChatDropReason = (typeof CHAT_DROP_REASONS)[number];

// Options are ordered with the agent's recommendation first.
export type ReadinessQuestion = {
  id: string;
  text: string;
  options: string[];
  blocking: boolean;
};

export const SUGGESTION_KINDS = [
  "description",
  ...FIELD_SUGGESTION_KINDS,
] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

// "no-priority" is what a suggestion fills in, so never a suggestion itself.
export const SUGGESTED_PRIORITIES = [
  "low",
  "medium",
  "high",
  "urgent",
] as const;
export type SuggestedPriority = (typeof SUGGESTED_PRIORITIES)[number];

// Where test cases for the task belong: linked to the bug, to the task's
// milestone, or written into the description when neither exists.
export const TEST_CASE_TARGETS = ["bug", "milestone", "description"] as const;
export type TestCaseTarget = (typeof TEST_CASE_TARGETS)[number];

export type TestCaseDraft = {
  title: string;
  steps: string | null;
  expectedResult: string | null;
};

// Rows stored before typed suggestions have no kind; they are description
// suggestions. `origin` marks test cases written for the description, so
// dismissing them dismisses the test_cases kind.
export type DescriptionSuggestion = {
  kind?: "description";
  id: string;
  title: string;
  markdown: string;
  origin?: "test_cases";
};

type Field<K extends FieldSuggestionKind, T> = {
  kind: K;
  id: string;
  reason: string;
} & T;

export type AssigneeSuggestion = Field<"assignee", { userId: string }>;
export type PrioritySuggestion = Field<
  "priority",
  { priority: SuggestedPriority }
>;
export type FeatureSuggestion = Field<
  "feature",
  { featureId: string; milestoneId: string | null }
>;
export type MilestoneSuggestion = Field<"milestone", { milestoneId: string }>;
export type ReleaseSuggestion = Field<"release", { releaseId: string }>;
export type EstimateSuggestion = Field<"estimate", { minutes: number }>;
export type TestCasesSuggestion = Field<
  "test_cases",
  {
    target: "bug" | "milestone";
    // The task's milestone when the suggestion was made; null for a bug.
    milestoneId: string | null;
    cases: TestCaseDraft[];
  }
>;

export type FieldSuggestion =
  | AssigneeSuggestion
  | PrioritySuggestion
  | FeatureSuggestion
  | MilestoneSuggestion
  | ReleaseSuggestion
  | EstimateSuggestion
  | TestCasesSuggestion;

/** A suggestion as stored in task_agent_assessment.suggestions. */
export type ReadinessSuggestion = DescriptionSuggestion | FieldSuggestion;

export type ShipResult = {
  // Null only when a follow-up pushed nothing.
  prUrl: string | null;
  branch: string;
  summary: string;
  // False when a follow-up changed nothing, so nothing was pushed. Results
  // stored before chat have none and all pushed.
  pushed?: boolean;
};
