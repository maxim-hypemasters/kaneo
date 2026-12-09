import { describe, expect, it } from "vite-plus/test";
import { seedSystemText } from "./seed-system-text";

const finished = {
  code: "run_finished" as const,
  kind: "ship" as const,
  followUp: false,
  status: "failed" as const,
  errorCode: "needs_input",
  prUrl: null,
  pushed: null,
  questions: 0,
};

describe("seedSystemText", () => {
  it("says how a run ended", () => {
    expect(seedSystemText(finished, "")).toBe(
      "Hermes's Ship run failed: needs_input",
    );
    expect(seedSystemText({ ...finished, questions: 2 }, "")).toBe(
      "Hermes's Ship run failed: needs_input; 2 questions open",
    );
    expect(
      seedSystemText(
        {
          ...finished,
          followUp: true,
          status: "succeeded",
          errorCode: null,
          prUrl: "https://github.com/acme/app/pull/12",
          pushed: true,
        },
        "",
      ),
    ).toBe(
      "Hermes's follow-up Ship run pushed to https://github.com/acme/app/pull/12",
    );
    expect(
      seedSystemText(
        {
          ...finished,
          followUp: true,
          status: "succeeded",
          errorCode: null,
          pushed: false,
        },
        "",
      ),
    ).toBe("Hermes's follow-up Ship run finished without changing the code");
    expect(
      seedSystemText(
        { ...finished, kind: "ask", status: "failed", errorCode: "timeout" },
        "",
      ),
    ).toBe("Hermes's answer failed: timeout");
    expect(
      seedSystemText(
        { ...finished, status: "cancelled", errorCode: "cancelled" },
        "",
      ),
    ).toBe("Hermes's Ship run was stopped");
  });

  it("says what happened during a run", () => {
    expect(seedSystemText({ code: "step" }, "Pushing hub-7")).toBe(
      "Step: Pushing hub-7",
    );
    expect(seedSystemText({ code: "interrupted", messages: 1 }, "")).toBe(
      "Hermes paused to read 1 message",
    );
    expect(
      seedSystemText(
        {
          code: "needs_input",
          questions: [
            { text: "Which endpoint?", options: [] },
            { text: "Keep the old API?", options: ["Yes", "No"] },
          ],
        },
        "",
      ),
    ).toBe("Hermes asked: Which endpoint? / Keep the old API?");
    expect(
      seedSystemText({ code: "run_started", kind: "ship", followUp: true }, ""),
    ).toBe("Hermes started follow-up work");
    expect(seedSystemText({ code: "run_restarted", attempt: 2 }, "")).toBe(
      "Hermes's run restarted (attempt 2)",
    );
  });
});
