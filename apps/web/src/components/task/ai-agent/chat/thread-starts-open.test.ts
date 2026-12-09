import { describe, expect, it } from "vite-plus/test";
import { chatAgent, shipRun } from "./chat-fixtures";
import { threadStartsOpen } from "./thread-starts-open";

describe("threadStartsOpen", () => {
  it("stays closed with nothing running", () => {
    expect(threadStartsOpen(chatAgent())).toBe(false);
  });

  it("opens while an ask is queued or answering", () => {
    expect(threadStartsOpen(chatAgent({ chat: { answering: "queued" } }))).toBe(
      true,
    );
    expect(
      threadStartsOpen(chatAgent({ chat: { answering: "running" } })),
    ).toBe(true);
  });

  it("opens while a Ship is queued, working or waiting for a reply", () => {
    expect(
      threadStartsOpen(chatAgent({ activeRun: shipRun({ status: "queued" }) })),
    ).toBe(true);
    expect(threadStartsOpen(chatAgent({ activeRun: shipRun() }))).toBe(true);
    expect(
      threadStartsOpen(
        chatAgent({ activeRun: shipRun({ phase: "waiting_reply" }) }),
      ),
    ).toBe(true);
  });

  it("stays closed for a Start, and for a Ship that keeps the progress log", () => {
    expect(
      threadStartsOpen(chatAgent({ activeRun: shipRun({ kind: "start" }) })),
    ).toBe(false);
    expect(
      threadStartsOpen(chatAgent({ activeRun: shipRun(), canChat: false })),
    ).toBe(false);
  });
});
