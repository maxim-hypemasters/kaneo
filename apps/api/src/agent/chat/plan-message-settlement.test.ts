import { describe, expect, it } from "vite-plus/test";
import {
  planMessageSettlement,
  type SettlingMessage,
} from "./plan-message-settlement";

const ended = {
  status: "succeeded" as const,
  errorCode: null,
  chat: true,
};

const message = (
  overrides: Partial<SettlingMessage> = {},
): SettlingMessage => ({
  id: "m1",
  rolledOver: false,
  run: ended,
  ...overrides,
});

const plan = (
  messages: SettlingMessage[],
  options: { agentEnabled?: boolean; blockers?: string[] } = {},
) =>
  planMessageSettlement({
    messages,
    agentEnabled: options.agentEnabled ?? true,
    blockers: (options.blockers ?? []) as never,
  });

describe("planMessageSettlement", () => {
  it("moves a message on to the next run once, marking it rolled over", () => {
    expect(plan([message()])).toEqual([
      { id: "m1", rebind: { rolledOver: true } },
    ]);
    expect(
      plan([message({ run: { ...ended, status: "failed", errorCode: "x" } })]),
    ).toEqual([{ id: "m1", rebind: { rolledOver: true } }]);
  });

  it("drops a message a second run ended without taking", () => {
    expect(plan([message({ rolledOver: true })])).toEqual([
      { id: "m1", drop: "not_delivered" },
    ]);
  });

  it("doesn't count a run without chat, which never reads messages", () => {
    const withoutChat = { ...ended, chat: false };
    expect(plan([message({ run: withoutChat })])).toEqual([
      { id: "m1", rebind: { rolledOver: false } },
    ]);
    expect(plan([message({ run: withoutChat, rolledOver: true })])).toEqual([
      { id: "m1", rebind: { rolledOver: true } },
    ]);
  });

  it("routes a message whose run is gone again without counting it", () => {
    expect(plan([message({ run: null })])).toEqual([
      { id: "m1", rebind: { rolledOver: false } },
    ]);
  });

  it("drops the messages of a stopped run", () => {
    expect(
      plan([
        message({
          run: { status: "cancelled", errorCode: "cancelled", chat: true },
        }),
      ]),
    ).toEqual([{ id: "m1", drop: "cancelled" }]);
  });

  it("drops messages once the agent is turned off for the project", () => {
    expect(
      plan([message(), message({ id: "m2", run: null })], {
        agentEnabled: false,
      }),
    ).toEqual([
      { id: "m1", drop: "agent_disabled" },
      { id: "m2", drop: "agent_disabled" },
    ]);
    expect(
      plan(
        [
          message({
            run: { status: "cancelled", errorCode: "cancelled", chat: true },
          }),
        ],
        { agentEnabled: false },
      ),
    ).toEqual([{ id: "m1", drop: "agent_disabled" }]);
  });

  it("names the agent turned off for a run it cancelled, even once it's back on", () => {
    expect(
      plan([
        message({
          run: { status: "cancelled", errorCode: "disabled", chat: false },
        }),
      ]),
    ).toEqual([{ id: "m1", drop: "agent_disabled" }]);
  });

  it("names a runner that can't chat for a run it cancelled, even once one can", () => {
    expect(
      plan([
        message({
          run: {
            status: "cancelled",
            errorCode: "runner_cannot_chat",
            chat: false,
          },
        }),
      ]),
    ).toEqual([{ id: "m1", drop: "runner_cannot_chat" }]);
  });

  it("drops with the first blocker when the route is blocked", () => {
    expect(
      plan([message(), message({ id: "m2", rolledOver: true })], {
        blockers: ["runner_cannot_chat", "archived"],
      }),
    ).toEqual([
      { id: "m1", drop: "runner_cannot_chat" },
      { id: "m2", drop: "runner_cannot_chat" },
    ]);
  });

  it("drops a stopped run's messages as cancelled even when blocked", () => {
    expect(
      plan(
        [
          message({
            run: { status: "cancelled", errorCode: "cancelled", chat: true },
          }),
        ],
        { blockers: ["archived"] },
      ),
    ).toEqual([{ id: "m1", drop: "cancelled" }]);
  });

  it("leaves messages whose run is still queued or running", () => {
    expect(
      plan([
        message({ id: "queued", run: { ...ended, status: "queued" } }),
        message({ id: "running", run: { ...ended, status: "running" } }),
        message({ id: "ended" }),
      ]),
    ).toEqual([{ id: "ended", rebind: { rolledOver: true } }]);
  });

  it("decides each message on its own, in order", () => {
    expect(
      plan([
        message({ id: "a", rolledOver: true }),
        message({ id: "b" }),
        message({ id: "c", run: { ...ended, chat: false }, rolledOver: true }),
      ]),
    ).toEqual([
      { id: "a", drop: "not_delivered" },
      { id: "b", rebind: { rolledOver: true } },
      { id: "c", rebind: { rolledOver: true } },
    ]);
  });

  it("plans nothing without messages", () => {
    expect(plan([])).toEqual([]);
  });
});
