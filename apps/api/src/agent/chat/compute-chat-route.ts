import type { AgentRunPhase, ChatBlocker, ChatMode } from "../agent-types";

type ActiveRun = {
  id: string;
  status: "queued" | "running";
  cancelRequested: boolean;
};

/** The task's runs that decide where a message goes. */
export type ChatRuns = {
  ship: (ActiveRun & { phase: AgentRunPhase | null; chat: boolean }) | null;
  startActive: boolean;
  ask: ActiveRun | null;
  // A Ship ran on the task: it started and was not refused as outdated.
  hasShipped: boolean;
};

export type ChatRouteFacts = ChatRuns & {
  archived: boolean;
  inTriage: boolean;
  repository: string | null;
  runner: { canChat: boolean } | null;
};

export type ChatRunToCreate = "ask" | "follow_up";

export type ChatRoute = {
  mode: ChatMode;
  // The active run that reads the message, or the run to queue for it.
  target: { bind: string } | { create: ChatRunToCreate };
  blockers: ChatBlocker[];
};

/**
 * What a message sent now does and which run reads it: an active Ship takes
 * it; after a Ship it starts follow-up work on the same branch; otherwise an
 * ask answers it, the active one or a new one. A route with blockers must
 * not be taken. An offline runner never blocks: messages wait for it.
 */
export function computeChatRoute(facts: ChatRouteFacts): ChatRoute {
  const { ship, ask } = facts;
  if (ship)
    return {
      mode: shipMode(ship),
      target: { bind: ship.id },
      blockers: commonBlockers(facts, ship),
    };
  if (facts.hasShipped) {
    const blockers = commonBlockers(facts, null);
    if (facts.inTriage) blockers.push("in_triage");
    if (!facts.repository) blockers.push("no_repository");
    if (facts.startActive) blockers.push("start_in_progress");
    return { mode: "follow_up", target: { create: "follow_up" }, blockers };
  }
  if (ask)
    return {
      mode: ask.status === "running" ? "interrupt" : "queued",
      target: { bind: ask.id },
      blockers: commonBlockers(facts, ask),
    };
  return {
    mode: "answer",
    target: { create: "ask" },
    blockers: commonBlockers(facts, null),
  };
}

// A Ship without chat was claimed by an older runner: it never reads
// messages, so they wait for the run after it.
function shipMode(ship: NonNullable<ChatRuns["ship"]>): ChatMode {
  if (ship.status === "queued" || !ship.chat) return "queued";
  if (ship.phase === "waiting_reply") return "reply";
  if (ship.phase === "finishing") return "queued";
  return "interrupt";
}

function commonBlockers(
  facts: ChatRouteFacts,
  bound: ActiveRun | null,
): ChatBlocker[] {
  const blockers: ChatBlocker[] = [];
  if (!facts.runner) blockers.push("runner_missing");
  else if (!facts.runner.canChat) blockers.push("runner_cannot_chat");
  if (facts.archived) blockers.push("archived");
  if (bound?.cancelRequested) blockers.push("stopping");
  return blockers;
}
