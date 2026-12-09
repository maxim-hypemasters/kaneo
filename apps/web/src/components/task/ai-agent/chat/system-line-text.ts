import type { ChatSystemData } from "@/fetchers/agent/get-task-agent-chat";

/** A translation key with its values, or the runner's own words for a step. */
export type SystemLineText =
  | { key: string; values?: Record<string, string | number> }
  | { text: string };

type RunFinished = Extract<ChatSystemData, { code: "run_finished" }>;

const PULL_REQUEST_NUMBER = /\/pull\/(\d+)/;

function runFinishedText(line: RunFinished): SystemLineText {
  if (line.status === "succeeded") {
    if (line.kind === "ask")
      return { key: "tasks:aiAgent.chat.system.answered" };
    if (line.pushed === false)
      return { key: "tasks:aiAgent.chat.system.repliedWithoutChanges" };
    const number = line.prUrl?.match(PULL_REQUEST_NUMBER)?.[1];
    if (!number) return { key: "tasks:aiAgent.chat.system.pushed" };
    return {
      key: line.followUp
        ? "tasks:aiAgent.chat.system.pullRequestUpdated"
        : "tasks:aiAgent.chat.system.pullRequestOpened",
      values: { number },
    };
  }
  if (line.questions > 0)
    return {
      key: "tasks:aiAgent.chat.system.stoppedWithQuestions",
      values: { count: line.questions },
    };
  if (line.status === "cancelled")
    return {
      key:
        line.kind === "ask"
          ? "tasks:aiAgent.chat.system.askCancelled"
          : "tasks:aiAgent.chat.system.cancelled",
    };
  return {
    key:
      line.kind === "ask"
        ? "tasks:aiAgent.chat.system.askFailed"
        : "tasks:aiAgent.chat.system.failed",
  };
}

/** What a system line in the thread says. */
export function systemLineText(
  system: ChatSystemData,
  body: string,
  formatTime: (iso: string) => string,
): SystemLineText {
  switch (system.code) {
    case "step":
      return { text: body };
    case "interrupted":
      return {
        key: "tasks:aiAgent.chat.system.interrupted",
        values: { count: system.messages },
      };
    case "resumed":
      return { key: "tasks:aiAgent.chat.system.resumed" };
    case "finishing":
      return { key: "tasks:aiAgent.chat.system.finishing" };
    case "needs_input":
      return {
        key: "tasks:aiAgent.chat.system.needsInput",
        values: { count: system.questions.length },
      };
    case "waiting_reply":
      return {
        key: "tasks:aiAgent.chat.system.waitingReply",
        values: { time: formatTime(system.until) },
      };
    case "no_reply":
      return { key: "tasks:aiAgent.chat.system.noReply" };
    case "session_restarted":
      return { key: "tasks:aiAgent.chat.system.sessionRestarted" };
    case "run_started":
      if (system.kind === "ask")
        return { key: "tasks:aiAgent.chat.system.runStartedAsk" };
      return {
        key: system.followUp
          ? "tasks:aiAgent.chat.system.runStartedFollowUp"
          : "tasks:aiAgent.chat.system.runStartedShip",
      };
    case "run_restarted":
      return {
        key: "tasks:aiAgent.chat.system.runRestarted",
        values: { attempt: system.attempt },
      };
    case "run_finished":
      return runFinishedText(system);
    case "truncated":
      return { key: "tasks:aiAgent.chat.system.truncated" };
  }
}
