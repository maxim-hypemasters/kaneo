import { describe, expect, it } from "vite-plus/test";
import type { ChatSystemData } from "@/fetchers/agent/get-task-agent-chat";
import { systemLineText } from "./system-line-text";

const formatTime = (iso: string) => `time(${iso})`;
const text = (system: ChatSystemData, body = "") =>
  systemLineText(system, body, formatTime);

const finished = (
  overrides: Partial<Extract<ChatSystemData, { code: "run_finished" }>>,
): ChatSystemData => ({
  code: "run_finished",
  kind: "ship",
  followUp: false,
  status: "succeeded",
  errorCode: null,
  prUrl: "https://github.com/acme/web/pull/12",
  pushed: true,
  questions: 0,
  ...overrides,
});

describe("systemLineText", () => {
  it("shows a step in the runner's words", () => {
    expect(text({ code: "step" }, "Cloning acme/web")).toEqual({
      text: "Cloning acme/web",
    });
  });

  it("counts the messages Hermes paused to read", () => {
    expect(text({ code: "interrupted", messages: 2 })).toEqual({
      key: "tasks:aiAgent.chat.system.interrupted",
      values: { count: 2 },
    });
  });

  it("says when Hermes is pushing and until when he waits for a reply", () => {
    expect(text({ code: "finishing" })).toEqual({
      key: "tasks:aiAgent.chat.system.finishing",
    });
    expect(
      text({ code: "waiting_reply", until: "2026-12-07T10:10:00.000Z" }),
    ).toEqual({
      key: "tasks:aiAgent.chat.system.waitingReply",
      values: { time: "time(2026-12-07T10:10:00.000Z)" },
    });
  });

  it("introduces the questions Hermes asks", () => {
    expect(
      text({
        code: "needs_input",
        questions: [{ text: "CSV or JSON?", options: ["CSV", "JSON"] }],
      }),
    ).toEqual({
      key: "tasks:aiAgent.chat.system.needsInput",
      values: { count: 1 },
    });
  });

  it("says which kind of run started", () => {
    expect(text({ code: "run_started", kind: "ask", followUp: false })).toEqual(
      { key: "tasks:aiAgent.chat.system.runStartedAsk" },
    );
    expect(text({ code: "run_started", kind: "ship", followUp: true })).toEqual(
      { key: "tasks:aiAgent.chat.system.runStartedFollowUp" },
    );
    expect(
      text({ code: "run_started", kind: "ship", followUp: false }),
    ).toEqual({ key: "tasks:aiAgent.chat.system.runStartedShip" });
  });

  it("names the pull request a Ship opened or a follow-up updated", () => {
    expect(text(finished({}))).toEqual({
      key: "tasks:aiAgent.chat.system.pullRequestOpened",
      values: { number: "12" },
    });
    expect(text(finished({ followUp: true }))).toEqual({
      key: "tasks:aiAgent.chat.system.pullRequestUpdated",
      values: { number: "12" },
    });
    expect(text(finished({ prUrl: null }))).toEqual({
      key: "tasks:aiAgent.chat.system.pushed",
    });
  });

  it("says when a follow-up only replied", () => {
    expect(
      text(finished({ followUp: true, pushed: false, prUrl: null })),
    ).toEqual({ key: "tasks:aiAgent.chat.system.repliedWithoutChanges" });
  });

  it("points to the questions a run stopped with", () => {
    expect(
      text(
        finished({
          status: "failed",
          errorCode: "needs_input",
          prUrl: null,
          pushed: null,
          questions: 3,
        }),
      ),
    ).toEqual({
      key: "tasks:aiAgent.chat.system.stoppedWithQuestions",
      values: { count: 3 },
    });
  });

  it("says when an answer or a Ship failed or stopped", () => {
    const failed = { status: "failed" as const, prUrl: null, pushed: null };
    expect(text(finished({ ...failed, kind: "ask" }))).toEqual({
      key: "tasks:aiAgent.chat.system.askFailed",
    });
    expect(text(finished(failed))).toEqual({
      key: "tasks:aiAgent.chat.system.failed",
    });
    expect(text(finished({ ...failed, status: "cancelled" }))).toEqual({
      key: "tasks:aiAgent.chat.system.cancelled",
    });
  });

  it("says when the thread left out the rest of a run", () => {
    expect(text({ code: "truncated" })).toEqual({
      key: "tasks:aiAgent.chat.system.truncated",
    });
  });
});
