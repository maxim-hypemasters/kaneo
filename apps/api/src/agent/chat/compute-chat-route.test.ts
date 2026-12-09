import { describe, expect, it } from "vite-plus/test";
import { type ChatRouteFacts, computeChatRoute } from "./compute-chat-route";

const idle: ChatRouteFacts = {
  ship: null,
  startActive: false,
  ask: null,
  hasShipped: false,
  archived: false,
  inTriage: false,
  repository: "acme/app",
  runner: { canChat: true },
};

const ship: NonNullable<ChatRouteFacts["ship"]> = {
  id: "ship-1",
  status: "running",
  phase: null,
  chat: true,
  cancelRequested: false,
};

const ask: NonNullable<ChatRouteFacts["ask"]> = {
  id: "ask-1",
  status: "running",
  cancelRequested: false,
};

describe("computeChatRoute", () => {
  it("starts an ask that answers before any Ship", () => {
    expect(computeChatRoute(idle)).toEqual({
      mode: "answer",
      target: { create: "ask" },
      blockers: [],
    });
  });

  it("interrupts a running ask, or waits for a queued one", () => {
    expect(computeChatRoute({ ...idle, ask })).toEqual({
      mode: "interrupt",
      target: { bind: "ask-1" },
      blockers: [],
    });
    expect(
      computeChatRoute({ ...idle, ask: { ...ask, status: "queued" } }),
    ).toMatchObject({ mode: "queued", target: { bind: "ask-1" } });
  });

  it("binds to the active Ship in the mode its phase allows", () => {
    expect(computeChatRoute({ ...idle, ship })).toEqual({
      mode: "interrupt",
      target: { bind: "ship-1" },
      blockers: [],
    });
    const mode = (overrides: Partial<typeof ship>) =>
      computeChatRoute({ ...idle, ship: { ...ship, ...overrides } }).mode;
    expect(mode({ phase: "waiting_reply" })).toBe("reply");
    expect(mode({ phase: "finishing" })).toBe("queued");
    expect(mode({ status: "queued" })).toBe("queued");
  });

  it("lets a message wait out a Ship an older runner claimed without chat", () => {
    expect(
      computeChatRoute({ ...idle, ship: { ...ship, chat: false } }),
    ).toMatchObject({ mode: "queued", target: { bind: "ship-1" } });
  });

  it("prefers the active Ship over an ask and over follow-ups", () => {
    expect(
      computeChatRoute({ ...idle, ship, ask, hasShipped: true }).target,
    ).toEqual({ bind: "ship-1" });
  });

  it("starts follow-up work once the task shipped, even beside an ask", () => {
    expect(computeChatRoute({ ...idle, hasShipped: true, ask })).toEqual({
      mode: "follow_up",
      target: { create: "follow_up" },
      blockers: [],
    });
  });

  it("answers next to a Start before the task shipped", () => {
    expect(computeChatRoute({ ...idle, startActive: true })).toMatchObject({
      mode: "answer",
      blockers: [],
    });
  });

  it("blocks a follow-up while a Start runs, in Triage or without a repository", () => {
    expect(
      computeChatRoute({
        ...idle,
        hasShipped: true,
        startActive: true,
        inTriage: true,
        repository: null,
      }),
    ).toEqual({
      mode: "follow_up",
      target: { create: "follow_up" },
      blockers: ["in_triage", "no_repository", "start_in_progress"],
    });
  });

  it("allows asks in Triage and without a repository", () => {
    expect(
      computeChatRoute({ ...idle, inTriage: true, repository: null }).blockers,
    ).toEqual([]);
  });

  it("always blocks without a runner that can chat, or on an archived task", () => {
    expect(
      computeChatRoute({ ...idle, runner: null, archived: true }).blockers,
    ).toEqual(["runner_missing", "archived"]);
    expect(
      computeChatRoute({ ...idle, ship, runner: { canChat: false } }).blockers,
    ).toEqual(["runner_cannot_chat"]);
  });

  it("blocks binding to a run that is stopping", () => {
    expect(
      computeChatRoute({ ...idle, ship: { ...ship, cancelRequested: true } })
        .blockers,
    ).toEqual(["stopping"]);
    expect(
      computeChatRoute({ ...idle, ask: { ...ask, cancelRequested: true } })
        .blockers,
    ).toEqual(["stopping"]);
  });

  it("lists the blockers in a fixed order", () => {
    expect(
      computeChatRoute({
        ...idle,
        hasShipped: true,
        startActive: true,
        inTriage: true,
        repository: null,
        archived: true,
        runner: { canChat: false },
      }).blockers,
    ).toEqual([
      "runner_cannot_chat",
      "archived",
      "in_triage",
      "no_repository",
      "start_in_progress",
    ]);
  });
});
