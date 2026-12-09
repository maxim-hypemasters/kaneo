import type { AgentRunKind, AgentRunStatus, ShipResult } from "../agent-types";
import type { ChatEntryData, ChatSystemData } from "./chat-system-data";

export type RunFinishedData = Extract<ChatSystemData, { code: "run_finished" }>;

/**
 * The line the thread shows when a chat run ended. `needsInput` is the run's
 * last needs_input line: a run that ended asking questions left that many in
 * the Questions card.
 */
export function toRunFinishedData(
  run: {
    kind: AgentRunKind;
    followUp: boolean;
    status: AgentRunStatus;
    errorCode: string | null;
    result: ShipResult | null;
  },
  needsInput: ChatEntryData | null,
): RunFinishedData {
  const asked =
    run.errorCode === "needs_input" &&
    needsInput !== null &&
    "code" in needsInput &&
    needsInput.code === "needs_input";
  return {
    code: "run_finished",
    kind: run.kind === "ask" ? "ask" : "ship",
    followUp: run.followUp,
    status: run.status,
    errorCode: run.errorCode,
    prUrl: run.result?.prUrl ?? null,
    // Results stored before chat have no pushed flag; they all pushed.
    pushed: run.result ? (run.result.pushed ?? true) : null,
    questions: asked ? needsInput.questions.length : 0,
  };
}
