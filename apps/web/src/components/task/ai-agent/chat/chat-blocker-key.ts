import type {
  ChatBlocker,
  ChatDropReason,
} from "@/fetchers/agent/get-task-agent-chat";

const BLOCKER_KEYS: Record<ChatBlocker, string> = {
  runner_missing: "tasks:aiAgent.chat.blockers.runnerMissing",
  runner_cannot_chat: "tasks:aiAgent.chat.blockers.runnerCannotChat",
  archived: "tasks:aiAgent.chat.blockers.archived",
  stopping: "tasks:aiAgent.chat.blockers.stopping",
  in_triage: "tasks:aiAgent.chat.blockers.inTriage",
  no_repository: "tasks:aiAgent.chat.blockers.noRepository",
  start_in_progress: "tasks:aiAgent.chat.blockers.startInProgress",
};

const DROP_REASON_KEYS: Record<Exclude<ChatDropReason, ChatBlocker>, string> = {
  cancelled: "tasks:aiAgent.chat.dropReason.cancelled",
  not_delivered: "tasks:aiAgent.chat.dropReason.notDelivered",
  agent_disabled: "tasks:aiAgent.chat.dropReason.agentDisabled",
};

/** Why a message can't be sent now. */
export function chatBlockerKey(blocker: ChatBlocker): string {
  return BLOCKER_KEYS[blocker];
}

/** Recognizes a blocker in a refusal's issues. */
export function isChatBlocker(value: string): value is ChatBlocker {
  return Object.hasOwn(BLOCKER_KEYS, value);
}

/** Why Hermes never read a message; a blocker says it as it does above
 * the composer. */
export function dropReasonKey(reason: ChatDropReason): string {
  return isChatBlocker(reason)
    ? BLOCKER_KEYS[reason]
    : DROP_REASON_KEYS[reason];
}
