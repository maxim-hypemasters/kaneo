import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { HermesCall, HermesOutcome } from "../hermes/run-hermes";
import {
  KaneoError,
  type KaneoClient,
  type TakenMessage,
  type TranscriptDraft,
} from "../kaneo/client";
import type { StopReason } from "../loop/run-session";
import { type HermesControl, startConversation } from "./converse";

type PollerInput = {
  onMessages: (queued: number) => void;
  onCancel: () => void;
  wantsMessages?: () => boolean;
};
const pollers = vi.hoisted(
  () => [] as Array<PollerInput & { state: "polling" | "paused" | "stopped" }>,
);
vi.mock("./inbox-poller", () => ({
  startInboxPoller: (input: PollerInput) => {
    const poller: (typeof pollers)[number] = { ...input, state: "polling" };
    pollers.push(poller);
    return {
      pause: () => void (poller.state = "paused"),
      resume: () => void (poller.state = "polling"),
      stop: () => void (poller.state = "stopped"),
    };
  },
}));

afterEach(() => {
  pollers.length = 0;
  vi.useRealTimers();
});

const HOME = "/work/runs/r1-1/hermes";
const HOUR = 60 * 60_000;

// What the inbox poller signals, as it would: only while it polls.
function signal(queued: number) {
  const poller = pollers.at(-1);
  expect(poller?.state).toBe("polling");
  poller!.onMessages(queued);
}

const outcome = (over: Partial<HermesOutcome> = {}): HermesOutcome => ({
  finished: true,
  answered: true,
  exitCode: 0,
  text: "Done.",
  error: null,
  sessionId: "s1",
  interrupted: false,
  ...over,
});

// One Hermes call: what it streams, and how it ends. stopped resolves once
// the runner stopped the gateway.
type Turn = (
  call: HermesCall,
  stopped: Promise<void>,
) => Promise<HermesOutcome>;

const answers =
  (text: string, after?: () => void): Turn =>
  async (call) => {
    const sessionId = call.resume?.sessionId ?? "s1";
    call.onSessionId?.(sessionId);
    call.onRecord?.({ type: "text", text });
    call.onRecord?.({
      type: "result",
      exit_code: 0,
      text,
      session_id: sessionId,
    });
    after?.();
    return outcome({ text, sessionId });
  };

// Runs a tool until the runner stops the gateway, then ends as interrupted.
const worksUntilStopped =
  (whileWorking: () => void): Turn =>
  async (call, stopped) => {
    const sessionId = call.resume?.sessionId ?? "s1";
    call.onSessionId?.(sessionId);
    call.onRecord?.({
      type: "tool_use",
      name: "terminal",
      input: { command: "pnpm test" },
    });
    whileWorking();
    await stopped;
    call.onRecord?.({
      type: "tool_result",
      name: "terminal",
      output: "[Command interrupted]",
      is_error: true,
    });
    call.onRecord?.({
      type: "result",
      exit_code: 130,
      text: "",
      session_id: sessionId,
    });
    return outcome({
      finished: false,
      answered: false,
      exitCode: 130,
      text: "",
      error: "Hermes was interrupted (exit code 130)",
      sessionId,
      interrupted: true,
    });
  };

// A resume Hermes refuses with this exit code; the result names the session
// only on exit 3.
const refuses =
  (exitCode: number): Turn =>
  async (call) =>
    outcome({
      finished: false,
      answered: false,
      exitCode,
      text: "",
      error: `Hermes ended with exit code ${exitCode}`,
      sessionId: exitCode === 3 ? (call.resume?.sessionId ?? null) : null,
    });

function setup(
  turns: Turn[],
  options: {
    deadline?: number;
    timeoutMs?: number;
    // Resolves when a stopped gateway is gone: at once by default.
    gatewayGone?: Promise<void>;
    ending?: string;
  } = {},
) {
  // What happened, in order: thread entries, flushes, takes and calls.
  const events: string[] = [];
  const drafts: TranscriptDraft[] = [];
  const queue: TakenMessage[] = [];
  let cancelRequested = false;
  let sent = 0;
  const kaneo = {
    inbox: vi.fn(async () => ({
      queued: cancelRequested ? 0 : queue.length,
      cancelRequested,
    })),
    takeMessages: vi.fn(async () => {
      events.push("take");
      return cancelRequested ? [] : queue.splice(0);
    }),
  };

  const controller = new AbortController();
  let reason: StopReason | null = null;
  const session = {
    signal: controller.signal,
    stop: (why: StopReason) => {
      reason ??= why;
      controller.abort();
    },
    stopReason: () => reason,
    deadline: options.deadline ?? Date.now() + HOUR,
    transcript: {
      push: (...entries: TranscriptDraft[]) => {
        drafts.push(...entries);
        for (const entry of entries)
          events.push(
            entry.kind === "system"
              ? `system ${entry.system.code}`
              : `${entry.kind}: ${entry.body}`,
          );
      },
      flush: async () => void events.push("flush"),
      stop: () => {},
      stopped: () => false,
    },
  };

  const calls: HermesCall[] = [];
  let stopGateway: (() => void) | null = null;
  const control: HermesControl = {
    async run(call) {
      calls.push(call);
      events.push(
        call.resume
          ? `resume ${call.resume.sessionId} ${call.resume.form} in ${call.hermesHome}`
          : `start in ${call.hermesHome}`,
      );
      const stopped = new Promise<void>((resolve) => {
        stopGateway = resolve;
      });
      const next = turns.shift();
      if (!next) throw new Error("No turn left");
      return next(call, stopped);
    },
    async interrupt(home) {
      events.push(`interrupt ${home}`);
      stopGateway?.();
      await options.gatewayGone;
    },
    async discard(input) {
      events.push(`discard ${input.sessionId} in ${input.hermesHome}`);
    },
    async end(home) {
      events.push(`end ${home}`);
    },
    async prepareHome(home) {
      events.push(`prepare ${home}`);
    },
  };

  const conversation = startConversation({
    kaneo: kaneo as unknown as KaneoClient,
    run: { id: "r1", attempt: 1 },
    session,
    redact: (text) => text,
    log: () => {},
    kind: "ship",
    timeoutMs: options.timeoutMs ?? HOUR,
    hermes: {
      cwd: "/work/runs/r1-1/repo",
      hermesHome: HOME,
      toolsets: ["file", "terminal"],
      maxTurns: 5,
      yolo: true,
      writeRoot: "/work/runs/r1-1",
    },
    control,
    ending: options.ending,
  });
  return {
    conversation,
    events,
    drafts,
    calls,
    kaneo,
    session,
    send(body: string) {
      sent += 1;
      queue.push({ id: `m${sent}`, author: "Ada", body });
    },
    cancel() {
      cancelRequested = true;
    },
  };
}

describe("startConversation", () => {
  it("starts a session and keeps its gateway until the end", async () => {
    const chat = setup([answers("Done.")]);
    const ending = await chat.conversation.start("Base prompt");

    expect(ending).toMatchObject({ finished: true, text: "Done." });
    expect(chat.calls).toEqual([
      expect.objectContaining({
        prompt: "Base prompt",
        resume: undefined,
        keepGateway: true,
        hermesHome: HOME,
      }),
    ]);
    expect(chat.events).toEqual([`start in ${HOME}`, "hermes: Done."]);
    await chat.conversation.end();
    await chat.conversation.end();
    expect(chat.events.filter((event) => event.startsWith("end"))).toEqual([
      `end ${HOME}`,
    ]);
  });

  it("interrupts a turn for messages, then takes them after the thread and resumes the session", async () => {
    const chat = setup([
      worksUntilStopped(() => {
        chat.send("Use the validator.");
        signal(1);
      }),
      answers("Used the validator."),
    ]);
    await chat.conversation.start("Base prompt");

    expect(chat.events).toEqual([
      `start in ${HOME}`,
      "tool: terminal: pnpm test",
      `interrupt ${HOME}`,
      "system interrupted",
      "flush",
      "take",
      `resume s1 full in ${HOME}`,
      "hermes: Used the validator.",
    ]);
    expect(chat.drafts).toContainEqual({
      kind: "system",
      body: "",
      system: { code: "interrupted", messages: 1 },
    });
    expect(chat.calls[1]?.prompt).toContain(
      "The runner interrupted you because people sent new messages.",
    );
    expect(chat.calls[1]?.prompt).toContain("Use the validator.");
    expect(
      chat.conversation.outcomes().map((ending) => ending.exitCode),
    ).toEqual([130, 0]);
  });

  it("resumes only once the gateway it stopped is gone", async () => {
    let gone = () => {};
    const gatewayGone = new Promise<void>((resolve) => {
      gone = resolve;
    });
    const chat = setup(
      [
        worksUntilStopped(() => {
          chat.send("Use the validator.");
          signal(1);
        }),
        answers("Used the validator."),
      ],
      { gatewayGone },
    );
    const ending = chat.conversation.start("Base prompt");
    await new Promise((resolve) => setTimeout(resolve, 20));
    // The client exited, but the gateway is still on its way out.
    expect(chat.events).toContain(`interrupt ${HOME}`);
    expect(chat.events).not.toContain("take");
    expect(chat.calls).toHaveLength(1);
    chat.events.push("gateway gone");
    gone();
    await ending;

    expect(chat.events.slice(chat.events.indexOf("gateway gone"))).toEqual([
      "gateway gone",
      "system interrupted",
      "flush",
      "take",
      `resume s1 full in ${HOME}`,
      "hermes: Used the validator.",
    ]);
  });

  it("says how the final reply must end in each prompt that resumes the work", async () => {
    const ending = "End with the summary of all your work.";
    const chat = setup(
      [
        worksUntilStopped(() => signal(1)),
        answers("Carried on.", () => chat.send("And this?")),
        answers("Done."),
      ],
      { ending },
    );
    await chat.conversation.start("Base prompt");

    expect(chat.calls[0]?.prompt).toBe("Base prompt");
    expect(chat.calls[1]?.prompt).toContain("they were withdrawn");
    expect(chat.calls[2]?.prompt).toContain("And this?");
    for (const call of chat.calls.slice(1))
      expect(call.prompt).toContain(ending);
  });

  it("interrupts only once Hermes named the session and began the turn", async () => {
    const chat = setup([
      async (call, stopped) => {
        signal(2);
        call.onSessionId?.("s1");
        expect(chat.events).toEqual([`start in ${HOME}`]);
        call.onRecord?.({ type: "text", text: "Looking." });
        expect(chat.events).toEqual([`start in ${HOME}`, `interrupt ${HOME}`]);
        await stopped;
        return outcome({ exitCode: 130, finished: false, interrupted: true });
      },
      answers("Read them."),
    ]);
    chat.send("One.");
    chat.send("Two.");
    await chat.conversation.start("Base prompt");

    expect(chat.drafts).toContainEqual({
      kind: "system",
      body: "",
      system: { code: "interrupted", messages: 2 },
    });
    // The text Hermes said before the stop stays in the thread.
    expect(chat.events).toContain("hermes: Looking.");
    expect(chat.calls).toHaveLength(2);
  });

  it("resumes a finished turn for messages that wait after it, without an interrupt", async () => {
    const chat = setup([
      answers("First.", () => chat.send("And this?")),
      answers("Second."),
    ]);
    await chat.conversation.start("Base prompt");

    expect(chat.events).toEqual([
      `start in ${HOME}`,
      "hermes: First.",
      "flush",
      "take",
      `resume s1 full in ${HOME}`,
      "hermes: Second.",
    ]);
    expect(chat.calls[1]?.prompt).toContain(
      "People sent new messages after your last reply.",
    );
  });

  it("carries on when the messages it stopped Hermes for were withdrawn", async () => {
    const chat = setup([worksUntilStopped(() => signal(1)), answers("Done.")]);
    await chat.conversation.start("Base prompt");

    expect(chat.calls[1]?.prompt).toContain("they were withdrawn");
    expect(chat.calls).toHaveLength(2);
  });

  it("retries a resume Hermes refuses for its flags in the minimal form", async () => {
    const chat = setup([
      worksUntilStopped(() => {
        chat.send("Use the validator.");
        signal(1);
      }),
      refuses(2),
      answers("Done."),
    ]);
    await chat.conversation.start("Base prompt");

    expect(chat.events.filter((event) => event.startsWith("resume"))).toEqual([
      `resume s1 full in ${HOME}`,
      `resume s1 minimal in ${HOME}`,
    ]);
    expect(chat.calls[2]?.prompt).toBe(chat.calls[1]?.prompt);
  });

  it("discards a paused turn once, then resumes again", async () => {
    const chat = setup([
      worksUntilStopped(() => {
        chat.send("Use the validator.");
        signal(1);
      }),
      refuses(3),
      answers("Done."),
    ]);
    await chat.conversation.start("Base prompt");

    expect(chat.events.slice(-4)).toEqual([
      `resume s1 full in ${HOME}`,
      `discard s1 in ${HOME}`,
      `resume s1 full in ${HOME}`,
      "hermes: Done.",
    ]);
  });

  it("starts a new session in a fresh home with the run's prompt and the messages since, when the session is gone", async () => {
    const chat = setup([
      worksUntilStopped(() => {
        chat.send("Use the validator.");
        signal(1);
      }),
      refuses(1),
      answers("Started over."),
    ]);
    await chat.conversation.start("Base prompt");

    const fresh = `${HOME}-restart-1`;
    expect(chat.events.slice(-6)).toEqual([
      `resume s1 full in ${HOME}`,
      `end ${HOME}`,
      `prepare ${fresh}`,
      "system session_restarted",
      `start in ${fresh}`,
      "hermes: Started over.",
    ]);
    const prompt = chat.calls[2]?.prompt ?? "";
    expect(prompt.startsWith("Base prompt\n\n")).toBe(true);
    expect(prompt).toContain("this is a new session in the same checkout");
    expect(prompt).toContain("Use the validator.");
    // The run's last home is the one ended.
    await chat.conversation.end();
    expect(chat.events.at(-1)).toBe(`end ${fresh}`);
  });

  it("aborts a client that hasn't exited 30 seconds after its gateway stopped", async () => {
    vi.useFakeTimers();
    const chat = setup([
      async (call) => {
        call.onSessionId?.("s1");
        call.onRecord?.({ type: "tool_use", name: "terminal", input: {} });
        chat.send("Stop.");
        signal(1);
        await new Promise((resolve) =>
          call.signal.addEventListener("abort", resolve, { once: true }),
        );
        // Killed: no result, so no session from it but stderr's.
        return outcome({ exitCode: 143, finished: false, sessionId: "s1" });
      },
      answers("Stopped."),
    ]);
    const ending = chat.conversation.start("Base prompt");
    await vi.advanceTimersByTimeAsync(29_000);
    expect(chat.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await ending).text).toBe("Stopped.");
    expect(chat.events).toContain("system interrupted");
    expect(chat.session.stopReason()).toBeNull();
  });

  it("takes no message once the run is finishing", async () => {
    const chat = setup([answers("Done.")]);
    await chat.conversation.start("Base prompt");
    chat.conversation.stopTaking();

    expect(chat.conversation.taking()).toBe(false);
    expect(pollers.at(-1)?.state).toBe("stopped");
  });

  it("takes no message with less than 10 minutes, or a fifth of the run, left", async () => {
    const chat = setup([answers("Done.", () => chat.send("Too late."))], {
      deadline: Date.now() + 11 * 60_000,
    });
    await chat.conversation.start("Base prompt");

    expect(chat.conversation.taking()).toBe(false);
    expect(chat.kaneo.takeMessages).not.toHaveBeenCalled();
    expect(pollers.map((poller) => poller.wantsMessages?.())).toEqual([false]);
    expect(chat.calls).toHaveLength(1);
  });

  it("still watches for a cancel once it takes no more messages", async () => {
    const chat = setup(
      [
        async (call) => {
          pollers.at(-1)!.onCancel();
          expect(call.signal.aborted).toBe(true);
          return outcome({ exitCode: 143, finished: false });
        },
      ],
      { deadline: Date.now() + 11 * 60_000 },
    );
    await chat.conversation.start("Base prompt");

    expect(chat.session.stopReason()).toBe("cancelled");
  });

  it("retries a take HypeHub couldn't answer for a moment", async () => {
    vi.useFakeTimers();
    const chat = setup([
      answers("First.", () => chat.send("And this?")),
      answers("Second."),
    ]);
    chat.kaneo.takeMessages.mockRejectedValueOnce(
      new KaneoError(503, "Unavailable"),
    );
    const ending = chat.conversation.start("Base prompt");
    await vi.advanceTimersByTimeAsync(1_000);

    expect((await ending).text).toBe("Second.");
    expect(chat.kaneo.takeMessages).toHaveBeenCalledTimes(2);
    expect(chat.calls[1]?.prompt).toContain("And this?");
  });

  it("delivers messages 20 times in a run at most", async () => {
    const more = () => chatRef.send("More.");
    const chatRef = setup(
      Array.from({ length: 22 }, (_, index) =>
        answers(`Reply ${index}.`, more),
      ),
    );
    await chatRef.conversation.start("Base prompt");

    expect(chatRef.calls).toHaveLength(21);
    expect(chatRef.kaneo.takeMessages).toHaveBeenCalledTimes(20);
    expect(chatRef.conversation.taking()).toBe(false);
  });

  it("stops the run when HypeHub asks to cancel after a turn", async () => {
    const chat = setup([answers("Done.", () => chat.cancel())]);
    await chat.conversation.start("Base prompt");

    expect(chat.session.stopReason()).toBe("cancelled");
    expect(chat.kaneo.takeMessages).not.toHaveBeenCalled();
    expect(chat.calls).toHaveLength(1);
  });

  it("stops the run when the inbox poller sees a cancel", async () => {
    const chat = setup([
      async (call) => {
        pollers.at(-1)!.onCancel();
        expect(call.signal.aborted).toBe(true);
        return outcome({ exitCode: 143, finished: false });
      },
    ]);
    await chat.conversation.start("Base prompt");

    expect(chat.session.stopReason()).toBe("cancelled");
    expect(chat.calls).toHaveLength(1);
  });

  it("ends Hermes as soon as the run stops, and starts no call after that", async () => {
    const chat = setup([
      async (call) => {
        call.onSessionId?.("s1");
        chat.session.stop("timeout");
        // The gateway and its tools end before the client returns.
        expect(chat.events).toContain(`end ${HOME}`);
        return outcome({ exitCode: 143, finished: false });
      },
    ]);
    await chat.conversation.start("Base prompt");
    const reply = await chat.conversation.resume("The reply");
    await chat.conversation.end();

    expect(reply).toMatchObject({ finished: false });
    expect(chat.calls).toHaveLength(1);
    expect(chat.events.filter((event) => event.startsWith("end"))).toEqual([
      `end ${HOME}`,
    ]);
  });
});
