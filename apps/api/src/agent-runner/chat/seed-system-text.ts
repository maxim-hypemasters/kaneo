import type { ChatRunKind } from "../../agent/agent-types";
import type { ChatSystemData } from "../../agent/chat/chat-system-data";

type RunFinished = Extract<ChatSystemData, { code: "run_finished" }>;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function runName(kind: ChatRunKind, followUp: boolean) {
  if (kind === "ask") return "answer";
  return followUp ? "follow-up Ship run" : "Ship run";
}

function finishedText(line: RunFinished) {
  const run = `Hermes's ${runName(line.kind, line.followUp)}`;
  const questions = line.questions
    ? `; ${count(line.questions, "question")} open`
    : "";
  if (line.status === "succeeded") {
    if (line.kind === "ask") return `${run} finished`;
    if (line.pushed === false)
      return `${run} finished without changing the code`;
    return line.prUrl ? `${run} pushed to ${line.prUrl}` : `${run} pushed`;
  }
  if (line.status === "cancelled") return `${run} was stopped${questions}`;
  return `${run} failed: ${line.errorCode ?? "unknown error"}${questions}`;
}

/** A system line of the thread in plain English, for a later run's prompt. */
export function seedSystemText(line: ChatSystemData, body: string): string {
  switch (line.code) {
    case "step":
      return `Step: ${body}`;
    case "interrupted":
      return `Hermes paused to read ${count(line.messages, "message")}`;
    case "resumed":
      return "Hermes continued";
    case "finishing":
      return "Hermes started pushing his work";
    case "needs_input":
      return `Hermes asked: ${line.questions.map((question) => question.text).join(" / ")}`;
    case "waiting_reply":
      return "Hermes waited for a reply";
    case "no_reply":
      return "Hermes gave no reply";
    case "session_restarted":
      return "Hermes's session restarted";
    case "run_started":
      if (line.kind === "ask") return "Hermes started answering";
      return line.followUp
        ? "Hermes started follow-up work"
        : "Hermes started a Ship run";
    case "run_restarted":
      return `Hermes's run restarted (attempt ${line.attempt})`;
    case "run_finished":
      return finishedText(line);
    case "truncated":
      return "Hermes's run wrote too much; the rest of it is not in the thread";
  }
}
