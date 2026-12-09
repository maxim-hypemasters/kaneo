import { describe, expect, it } from "vite-plus/test";
import { chatComposerHint } from "./chat-composer-hint";

const none = { openQuestions: false };

describe("chatComposerHint", () => {
  it("says what a message does in each mode", () => {
    expect(chatComposerHint("answer", none)).toBe(
      "tasks:aiAgent.chat.hint.answer",
    );
    expect(chatComposerHint("interrupt", none)).toBe(
      "tasks:aiAgent.chat.hint.interrupt",
    );
    expect(chatComposerHint("reply", none)).toBe(
      "tasks:aiAgent.chat.hint.reply",
    );
    expect(chatComposerHint("queued", none)).toBe(
      "tasks:aiAgent.chat.hint.queued",
    );
    expect(chatComposerHint("follow_up", none)).toBe(
      "tasks:aiAgent.chat.hint.followUp",
    );
  });

  it("says follow-up work leaves open questions unanswered", () => {
    expect(chatComposerHint("follow_up", { openQuestions: true })).toBe(
      "tasks:aiAgent.chat.hint.followUpOpenQuestions",
    );
    expect(chatComposerHint("answer", { openQuestions: true })).toBe(
      "tasks:aiAgent.chat.hint.answer",
    );
  });
});
