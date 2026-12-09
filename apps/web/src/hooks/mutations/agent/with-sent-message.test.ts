import { describe, expect, it } from "vite-plus/test";
import {
  chatMessage,
  chatPage,
} from "@/hooks/queries/agent/chat-page-fixtures";
import { withSentMessage } from "./with-sent-message";

describe("withSentMessage", () => {
  it("adds the message after those the thread lists", () => {
    const waiting = chatMessage("m1");
    const sent = chatMessage("m2");

    expect(
      withSentMessage(chatPage([1], { messages: [waiting] }), sent),
    ).toEqual(chatPage([1], { messages: [waiting, sent] }));
  });

  it("keeps a listed message as listed, which may be newer", () => {
    const delivered = { ...chatMessage("m1"), status: "delivered" as const };

    expect(
      withSentMessage(
        chatPage([1], { messages: [delivered] }),
        chatMessage("m1"),
      ).messages,
    ).toEqual([delivered]);
  });

  it("takes out the message it sent again", () => {
    const dropped = {
      ...chatMessage("m1"),
      status: "dropped" as const,
      dropReason: "not_delivered" as const,
    };
    const retry = chatMessage("m2");

    expect(
      withSentMessage(chatPage([], { messages: [dropped] }), retry, "m1")
        .messages,
    ).toEqual([retry]);
  });
});
