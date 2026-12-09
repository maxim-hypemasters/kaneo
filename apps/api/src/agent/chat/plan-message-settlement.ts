import type {
  AgentRunStatus,
  ChatBlocker,
  ChatDropReason,
} from "../agent-types";

export type SettlingMessage = {
  id: string;
  rolledOver: boolean;
  // The run the message waits for; null once that run is gone.
  run: {
    status: AgentRunStatus;
    errorCode: string | null;
    chat: boolean;
  } | null;
};

export type MessageSettlement =
  | { id: string; drop: ChatDropReason }
  | { id: string; rebind: { rolledOver: boolean } };

/**
 * What becomes of queued messages whose run ended without taking them: a
 * stopped run or a turned-off agent drops them, saying why; otherwise they
 * move to the run a message sent now would go to, unless that route is
 * blocked. A message moves on once; when a second run ends without taking
 * it, it is dropped. A run without chat never read messages, so waiting for
 * one (or for a run that is gone) doesn't count. Messages whose run is still
 * queued or running are left alone.
 */
export function planMessageSettlement(input: {
  messages: readonly SettlingMessage[];
  agentEnabled: boolean;
  // Why the route a message sent now would take is blocked, if it is.
  blockers: readonly ChatBlocker[];
}): MessageSettlement[] {
  return input.messages.flatMap((message): MessageSettlement[] => {
    const { id, run } = message;
    if (run?.status === "queued" || run?.status === "running") return [];
    const stopped = run?.status === "cancelled";
    // Turning the agent off cancels the project's queued runs as "disabled".
    if (!input.agentEnabled || (stopped && run.errorCode === "disabled"))
      return [{ id, drop: "agent_disabled" }];
    // A runner that can't chat cancels the asks and follow-ups it won't take.
    if (stopped && run.errorCode === "runner_cannot_chat")
      return [{ id, drop: "runner_cannot_chat" }];
    if (stopped) return [{ id, drop: "cancelled" }];
    const [blocker] = input.blockers;
    if (blocker) return [{ id, drop: blocker }];
    const counts = run !== null && run.chat;
    if (counts && message.rolledOver) return [{ id, drop: "not_delivered" }];
    return [{ id, rebind: { rolledOver: message.rolledOver || counts } }];
  });
}
