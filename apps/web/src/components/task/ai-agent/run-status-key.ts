import type { AgentRun } from "@/fetchers/agent/get-task-agent";

const RUN_STATUS_KEYS: Record<
  AgentRun["kind"],
  Record<AgentRun["status"], string>
> = {
  ship: {
    queued: "tasks:aiAgent.run.queued",
    running: "tasks:aiAgent.run.working",
    succeeded: "tasks:aiAgent.run.succeeded",
    failed: "tasks:aiAgent.run.failed",
    cancelled: "tasks:aiAgent.run.cancelled",
  },
  start: {
    queued: "tasks:aiAgent.run.startQueued",
    running: "tasks:aiAgent.run.starting",
    succeeded: "tasks:aiAgent.run.startSucceeded",
    failed: "tasks:aiAgent.run.startFailed",
    cancelled: "tasks:aiAgent.run.startCancelled",
  },
};

type StatusRun = Pick<
  AgentRun,
  "kind" | "status" | "followUp" | "phase" | "errorCode" | "result"
>;

// What a Ship that chats says beyond its status: follow-up work, a wait for
// a reply, the push, questions, and a follow-up that only replied.
function chatShipKey(run: StatusRun): string | null {
  switch (run.status) {
    case "queued":
      return run.followUp ? "tasks:aiAgent.run.followUpQueued" : null;
    case "running":
      if (run.phase === "waiting_reply")
        return "tasks:aiAgent.run.waitingReply";
      if (run.phase === "finishing") return "tasks:aiAgent.run.finishing";
      return run.followUp ? "tasks:aiAgent.run.continuing" : null;
    case "succeeded":
      if (run.result?.pushed === false) return "tasks:aiAgent.run.noChanges";
      return run.followUp ? "tasks:aiAgent.run.followUpSucceeded" : null;
    case "failed":
      return run.errorCode === "needs_input"
        ? "tasks:aiAgent.run.needsInput"
        : null;
    case "cancelled":
      return null;
  }
}

/** What the run status says: Ship runs Hermes, Start only opens a draft PR. */
export function runStatusKey(run: StatusRun): string {
  return (
    (run.kind === "ship" ? chatShipKey(run) : null) ??
    RUN_STATUS_KEYS[run.kind][run.status]
  );
}
