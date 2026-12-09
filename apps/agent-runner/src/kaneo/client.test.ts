import { describe, expect, it } from "vite-plus/test";
import { RUNNER_VERSION } from "../version";
import { createKaneoClient, KaneoError } from "./client";

function recordingFetch(status: number, body: unknown) {
  const requests: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return status === 204
      ? new Response(null, { status })
      : Response.json(body, { status });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

const client = (
  fetch: typeof globalThis.fetch,
  options: { canPush?: boolean; canChat?: boolean } = {},
) =>
  createKaneoClient("http://kaneo/api", "kar_x", {
    canPush: options.canPush ?? false,
    canChat: options.canChat ?? false,
    fetch,
  });

describe("createKaneoClient", () => {
  it("names the claim's attempt on every request about the run", async () => {
    const { fetch, requests } = recordingFetch(200, { cancelRequested: false });
    const kaneo = client(fetch);
    const ref = { id: "run-1", attempt: 2 };
    await kaneo.heartbeat(ref);
    await kaneo.events(ref, [{ kind: "step", message: "Cloning" }]);
    await kaneo.shipResult(ref, {
      prUrl: "https://x/pull/1",
      branch: "b",
      summary: "",
    });
    await kaneo.fail(ref, { code: "internal", message: "boom" });
    await kaneo.inbox(ref);
    await kaneo.completeAsk(ref);
    expect(
      requests.map(
        (request) => `${request.method} ${new URL(request.url).pathname}`,
      ),
    ).toEqual([
      "POST /api/agent-runner/runs/run-1/heartbeat",
      "POST /api/agent-runner/runs/run-1/events",
      "POST /api/agent-runner/runs/run-1/ship-result",
      "POST /api/agent-runner/runs/run-1/fail",
      "GET /api/agent-runner/runs/run-1/inbox",
      "POST /api/agent-runner/runs/run-1/complete",
    ]);
    for (const request of requests) {
      expect(request.headers.get("x-kaneo-run-attempt")).toBe("2");
      expect(request.headers.get("authorization")).toBe("Bearer kar_x");
    }
  });

  it("says on every claim whether the runner can push and chat", async () => {
    for (const [canPush, canChat] of [
      [true, false],
      [false, true],
    ] as const) {
      const { fetch, requests } = recordingFetch(204, null);
      const kaneo = client(fetch, { canPush, canChat });
      expect(await kaneo.claim(["start"])).toBeNull();
      expect(new URL(requests[0]!.url).pathname).toBe(
        "/api/agent-runner/claim",
      );
      expect(await requests[0]!.json()).toEqual({
        kinds: ["start"],
        runnerVersion: RUNNER_VERSION,
        canPush,
        canChat,
      });
    }
  });

  it("reads the inbox and takes the waiting messages", async () => {
    const ref = { id: "run-1", attempt: 1 };
    const inbox = recordingFetch(200, { queued: 2, cancelRequested: false });
    expect(await client(inbox.fetch).inbox(ref)).toEqual({
      queued: 2,
      cancelRequested: false,
    });

    const messages = [{ id: "m1", author: "Mo", body: "Also add a test" }];
    const take = recordingFetch(200, { messages });
    expect(await client(take.fetch).takeMessages(ref)).toEqual(messages);
    expect(take.requests[0]!.method).toBe("POST");
    expect(new URL(take.requests[0]!.url).pathname).toBe(
      "/api/agent-runner/runs/run-1/messages/take",
    );
  });

  it("posts transcript entries and says when the run is capped", async () => {
    const { fetch, requests } = recordingFetch(200, { ok: true, capped: true });
    const entries = [
      { seq: 0, kind: "hermes" as const, body: "Looking." },
      {
        seq: 1,
        kind: "system" as const,
        body: "",
        system: { code: "no_reply" as const },
      },
    ];
    expect(
      await client(fetch).appendTranscript(
        { id: "run-1", attempt: 3 },
        entries,
      ),
    ).toEqual({ capped: true });
    expect(new URL(requests[0]!.url).pathname).toBe(
      "/api/agent-runner/runs/run-1/transcript",
    );
    expect(requests[0]!.headers.get("x-kaneo-run-attempt")).toBe("3");
    expect(await requests[0]!.json()).toEqual({ entries });
  });

  it("sends a follow-up's result that pushed nothing without a link", async () => {
    const { fetch, requests } = recordingFetch(200, { ok: true });
    await client(fetch).shipResult(
      { id: "run-1", attempt: 1 },
      { branch: "hub-7", summary: "Nothing to change.", pushed: false },
    );
    expect(await requests[0]!.json()).toEqual({
      branch: "hub-7",
      summary: "Nothing to change.",
      pushed: false,
    });
  });

  it("throws the status of a refused request", async () => {
    const { fetch } = recordingFetch(409, { code: "AI_AGENT_RUN_NOT_RUNNING" });
    const kaneo = client(fetch);
    for (const request of [
      () => kaneo.heartbeat({ id: "run-1", attempt: 1 }),
      () => kaneo.takeMessages({ id: "run-1", attempt: 1 }),
    ]) {
      const error = await request().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(KaneoError);
      expect((error as KaneoError).status).toBe(409);
    }
  });
});
