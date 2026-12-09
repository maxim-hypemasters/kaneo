import type { ChatMode } from "@/fetchers/agent/get-task-agent-chat";

const HINT_KEYS: Record<ChatMode, string> = {
  answer: "tasks:aiAgent.chat.hint.answer",
  interrupt: "tasks:aiAgent.chat.hint.interrupt",
  reply: "tasks:aiAgent.chat.hint.reply",
  queued: "tasks:aiAgent.chat.hint.queued",
  follow_up: "tasks:aiAgent.chat.hint.followUp",
};

/**
 * What a message sent now does. Follow-up work doesn't answer the questions
 * left in the Questions card, such as those of a Ship whose reply wait ran
 * out, so the hint says so while any are open.
 */
export function chatComposerHint(
  mode: ChatMode,
  { openQuestions }: { openQuestions: boolean },
): string {
  if (mode === "follow_up" && openQuestions)
    return "tasks:aiAgent.chat.hint.followUpOpenQuestions";
  return HINT_KEYS[mode];
}
