import { describe, expect, it } from "vite-plus/test";
import { toRunFinishedData } from "./to-run-finished-data";

const ship = {
  kind: "ship" as const,
  followUp: false,
  status: "succeeded" as const,
  errorCode: null,
  result: {
    prUrl: "https://github.com/acme/app/pull/12",
    branch: "bug/hub-7-login",
    summary: "Fixed the redirect",
    pushed: true,
  },
};

const questions = {
  code: "needs_input" as const,
  questions: [
    { text: "Which browser versions?", options: ["All", "Latest"] },
    { text: "Keep the old flow?", options: [] },
  ],
};

describe("toRunFinishedData", () => {
  it("describes a Ship that pushed", () => {
    expect(toRunFinishedData(ship, null)).toEqual({
      code: "run_finished",
      kind: "ship",
      followUp: false,
      status: "succeeded",
      errorCode: null,
      prUrl: "https://github.com/acme/app/pull/12",
      pushed: true,
      questions: 0,
    });
  });

  it("says a follow-up that changed nothing pushed nothing", () => {
    expect(
      toRunFinishedData(
        {
          ...ship,
          followUp: true,
          result: { ...ship.result, prUrl: null, pushed: false },
        },
        null,
      ),
    ).toMatchObject({ followUp: true, prUrl: null, pushed: false });
  });

  it("counts a result stored before chat as pushed", () => {
    const { pushed: _, ...result } = ship.result;
    expect(toRunFinishedData({ ...ship, result }, null).pushed).toBe(true);
  });

  it("counts the questions a run ended with", () => {
    expect(
      toRunFinishedData(
        {
          ...ship,
          status: "failed",
          errorCode: "needs_input",
          result: null,
        },
        questions,
      ),
    ).toMatchObject({
      status: "failed",
      errorCode: "needs_input",
      prUrl: null,
      pushed: null,
      questions: 2,
    });
  });

  it("counts no questions without a needs_input line, or for another failure", () => {
    const failed = { ...ship, status: "failed" as const, result: null };
    expect(
      toRunFinishedData({ ...failed, errorCode: "needs_input" }, null)
        .questions,
    ).toBe(0);
    expect(
      toRunFinishedData({ ...failed, errorCode: "timeout" }, questions)
        .questions,
    ).toBe(0);
  });

  it("describes an ask that failed", () => {
    expect(
      toRunFinishedData(
        {
          kind: "ask",
          followUp: false,
          status: "failed",
          errorCode: "timeout",
          result: null,
        },
        null,
      ),
    ).toEqual({
      code: "run_finished",
      kind: "ask",
      followUp: false,
      status: "failed",
      errorCode: "timeout",
      prUrl: null,
      pushed: null,
      questions: 0,
    });
  });
});
