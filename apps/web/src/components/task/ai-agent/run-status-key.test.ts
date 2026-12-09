import { describe, expect, it } from "vite-plus/test";
import type { AgentRun } from "@/fetchers/agent/get-task-agent";
import { runStatusKey } from "./run-status-key";

const run = (
  overrides: Partial<AgentRun> & Pick<AgentRun, "status">,
): Pick<
  AgentRun,
  "kind" | "status" | "followUp" | "phase" | "errorCode" | "result"
> => ({
  kind: "ship",
  followUp: false,
  phase: null,
  errorCode: null,
  result: null,
  ...overrides,
});

const result = (pushed: boolean) => ({
  prUrl: pushed ? "https://github.com/acme/web/pull/12" : null,
  branch: "hermes/web-12-exports",
  summary: "Added the export",
  pushed,
});

describe("runStatusKey", () => {
  it("speaks of Hermes for a Ship run", () => {
    expect(runStatusKey(run({ status: "queued" }))).toBe(
      "tasks:aiAgent.run.queued",
    );
    expect(runStatusKey(run({ status: "running" }))).toBe(
      "tasks:aiAgent.run.working",
    );
    expect(
      runStatusKey(run({ status: "succeeded", result: result(true) })),
    ).toBe("tasks:aiAgent.run.succeeded");
    expect(runStatusKey(run({ status: "failed" }))).toBe(
      "tasks:aiAgent.run.failed",
    );
    expect(runStatusKey(run({ status: "cancelled" }))).toBe(
      "tasks:aiAgent.run.cancelled",
    );
  });

  it("speaks of continuing the work for a follow-up", () => {
    expect(runStatusKey(run({ status: "queued", followUp: true }))).toBe(
      "tasks:aiAgent.run.followUpQueued",
    );
    expect(runStatusKey(run({ status: "running", followUp: true }))).toBe(
      "tasks:aiAgent.run.continuing",
    );
    expect(
      runStatusKey(
        run({ status: "succeeded", followUp: true, result: result(true) }),
      ),
    ).toBe("tasks:aiAgent.run.followUpSucceeded");
  });

  it("says when Hermes waits for a reply or pushes the work", () => {
    expect(
      runStatusKey(
        run({ status: "running", followUp: true, phase: "waiting_reply" }),
      ),
    ).toBe("tasks:aiAgent.run.waitingReply");
    expect(runStatusKey(run({ status: "running", phase: "finishing" }))).toBe(
      "tasks:aiAgent.run.finishing",
    );
  });

  it("says when a run stopped with questions", () => {
    expect(
      runStatusKey(run({ status: "failed", errorCode: "needs_input" })),
    ).toBe("tasks:aiAgent.run.needsInput");
  });

  it("says when a follow-up replied without changing the code", () => {
    expect(
      runStatusKey(
        run({ status: "succeeded", followUp: true, result: result(false) }),
      ),
    ).toBe("tasks:aiAgent.run.noChanges");
  });

  it("speaks of the draft pull request for a Start run", () => {
    const start = (status: AgentRun["status"]) =>
      runStatusKey(run({ kind: "start", status }));
    expect(start("queued")).toBe("tasks:aiAgent.run.startQueued");
    expect(start("running")).toBe("tasks:aiAgent.run.starting");
    expect(start("succeeded")).toBe("tasks:aiAgent.run.startSucceeded");
    expect(start("failed")).toBe("tasks:aiAgent.run.startFailed");
    expect(start("cancelled")).toBe("tasks:aiAgent.run.startCancelled");
  });
});
