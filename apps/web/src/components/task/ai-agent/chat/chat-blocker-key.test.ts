import { describe, expect, it } from "vite-plus/test";
import {
  chatBlockerKey,
  dropReasonKey,
  isChatBlocker,
} from "./chat-blocker-key";

describe("chatBlockerKey", () => {
  it("explains each blocker", () => {
    expect(chatBlockerKey("runner_cannot_chat")).toBe(
      "tasks:aiAgent.chat.blockers.runnerCannotChat",
    );
    expect(chatBlockerKey("start_in_progress")).toBe(
      "tasks:aiAgent.chat.blockers.startInProgress",
    );
  });
});

describe("isChatBlocker", () => {
  it("recognizes only blockers", () => {
    expect(isChatBlocker("stopping")).toBe(true);
    expect(isChatBlocker("not_delivered")).toBe(false);
    expect(isChatBlocker("toString")).toBe(false);
  });
});

describe("dropReasonKey", () => {
  it("says why Hermes never read a message", () => {
    expect(dropReasonKey("cancelled")).toBe(
      "tasks:aiAgent.chat.dropReason.cancelled",
    );
    expect(dropReasonKey("not_delivered")).toBe(
      "tasks:aiAgent.chat.dropReason.notDelivered",
    );
  });

  it("says a blocker the way the composer does", () => {
    expect(dropReasonKey("archived")).toBe(
      "tasks:aiAgent.chat.blockers.archived",
    );
  });
});
