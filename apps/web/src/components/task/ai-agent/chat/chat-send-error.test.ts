import { describe, expect, it } from "vite-plus/test";
import { HttpError } from "@/lib/http-error";
import { chatSendError } from "./chat-send-error";

describe("chatSendError", () => {
  it("names the first blocker of a refusal", () => {
    const refusal = new HttpError(409, "Hermes can't take messages", {
      code: "AI_AGENT_CHAT_BLOCKED",
      issues: [
        { path: "chat", message: "something_new" },
        { path: "chat", message: "stopping" },
      ],
    });

    expect(chatSendError(refusal)).toEqual({
      key: "tasks:aiAgent.chat.errors.blocked",
      descriptionKey: "tasks:aiAgent.chat.blockers.stopping",
    });
  });

  it("refuses without a reason when the refusal lists none it knows", () => {
    const refusal = new HttpError(409, "Hermes can't take messages", {
      code: "AI_AGENT_CHAT_BLOCKED",
    });

    expect(chatSendError(refusal)).toEqual({
      key: "tasks:aiAgent.chat.errors.blocked",
      descriptionKey: null,
    });
  });

  it("says when too many messages wait", () => {
    const full = new HttpError(429, "Too many", {
      code: "AI_AGENT_CHAT_QUEUE_FULL",
    });

    expect(chatSendError(full).key).toBe("tasks:aiAgent.chat.errors.queueFull");
  });

  it("falls back to a failed send for anything else", () => {
    expect(chatSendError(new TypeError("Failed to fetch")).key).toBe(
      "tasks:aiAgent.chat.errors.send",
    );
    expect(
      chatSendError(new HttpError(409, "Off", { code: "AI_AGENT_NOT_ENABLED" }))
        .key,
    ).toBe("tasks:aiAgent.chat.errors.send");
  });
});
