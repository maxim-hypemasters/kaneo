import type { agentRunTable } from "../../database/schema";
import type { WorkRunKind } from "../agent-types";

type RunRow = typeof agentRunTable.$inferSelect & {
  kind: WorkRunKind;
  requestedByName: string | null;
};

export function toAgentRun(run: RunRow) {
  return {
    id: run.id,
    kind: run.kind,
    status: run.status,
    followUp: run.followUp,
    phase: run.phase,
    requestedBy:
      run.requestedByUserId && run.requestedByName
        ? { id: run.requestedByUserId, name: run.requestedByName }
        : null,
    cancelRequested: run.cancelRequestedAt !== null,
    // Results stored before chat have no pushed flag; they all pushed.
    result: run.result
      ? { ...run.result, pushed: run.result.pushed ?? true }
      : null,
    errorCode: run.errorCode,
    error: run.error,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  };
}
