import { describe, expect, it, vi } from "vite-plus/test";
import type {
  KaneoClient,
  RunInbox,
  TakenMessage,
  TranscriptDraft,
} from "../kaneo/client";
import type { StopReason } from "../loop/run-session";
import { awaitReply } from "./await-reply";

// A reply is waiting: what comes after the wait is under test.
vi.mock("../chat/wait-for-reply", () => ({
  waitForReply: async () => "reply",
}));

function setup(taken: TakenMessage[], inbox: RunInbox) {
  const drafts: TranscriptDraft[] = [];
  const stops: StopReason[] = [];
  const kaneo = { inbox: vi.fn(async () => inbox) };
  const reply = awaitReply({
    kaneo: kaneo as unknown as KaneoClient,
    run: { id: "r1", attempt: 1 },
    session: {
      signal: new AbortController().signal,
      stop: (reason) => void stops.push(reason),
      transcript: {
        push: (...entries: TranscriptDraft[]) => void drafts.push(...entries),
        flush: async () => {},
        stop: () => {},
        stopped: () => false,
      },
    },
    conversation: {
      taking: () => true,
      takeUntil: Date.now() + 60 * 60_000,
      take: async () => taken,
    },
    waitMs: 60_000,
  });
  return { reply, drafts, stops, kaneo };
}

describe("awaitReply", () => {
  it("takes the reply and marks the resume in the thread", async () => {
    const message = { id: "m1", author: "Ada", body: "The email one." };
    const chat = setup([message], { queued: 0, cancelRequested: false });

    expect(await chat.reply).toEqual([message]);
    expect(chat.drafts).toEqual([
      { kind: "system", body: "", system: { code: "resumed" } },
    ]);
    expect(chat.kaneo.inbox).not.toHaveBeenCalled();
  });

  it("stops the run as cancelled when a cancel left nothing to take", async () => {
    const chat = setup([], { queued: 0, cancelRequested: true });

    expect(await chat.reply).toBeNull();
    expect(chat.stops).toEqual(["cancelled"]);
    expect(chat.drafts).toEqual([]);
  });

  it("gives no reply when the message was withdrawn", async () => {
    const chat = setup([], { queued: 0, cancelRequested: false });

    expect(await chat.reply).toBeNull();
    expect(chat.stops).toEqual([]);
  });
});
