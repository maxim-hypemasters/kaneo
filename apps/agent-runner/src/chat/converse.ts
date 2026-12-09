import type { RunnerConfig } from "../config";
import { prepareHermesHome } from "../hermes/hermes-config";
import {
  discardHermesSession,
  endHermes,
  type HermesCall,
  type HermesOutcome,
  interruptHermes,
  runHermes,
} from "../hermes/run-hermes";
import { classifyResume, type ResumeForm } from "../hermes/session-args";
import type { KaneoClient, RunRef, TakenMessage } from "../kaneo/client";
import type { RunSession } from "../loop/run-session";
import type { Redact } from "../redact";
import {
  buildCarryOnPrompt,
  buildRestartPrompt,
  buildResumePrompt,
} from "./chat-prompts";
import { type InboxPoller, startInboxPoller } from "./inbox-poller";
import { takeMessages } from "./take-messages";
import { createTranscriptAssembler } from "./transcript-assembler";

// A run delivers messages this many times at most; later ones wait for the
// next run.
const MAX_RESUMES = 20;
// No message is taken with less time left than the larger of these, so
// Hermes can still work on it.
const MIN_TIME_LEFT_MS = 10 * 60_000;
const MIN_TIME_LEFT_SHARE = 0.2;
// How long the client may take to exit once its gateway was stopped.
const INTERRUPT_GRACE_MS = 30_000;

/** What converse does with Hermes's processes; tests pass fakes. */
export type HermesControl = {
  run(call: HermesCall): Promise<HermesOutcome>;
  interrupt(hermesHome: string): Promise<void>;
  discard(input: {
    cwd: string;
    hermesHome: string;
    writeRoot: string;
    sessionId: string;
    signal: AbortSignal;
  }): Promise<void>;
  end(hermesHome: string): Promise<void>;
  prepareHome(hermesHome: string): Promise<void>;
};

export function hermesControl(config: RunnerConfig): HermesControl {
  return {
    run: (call) => runHermes(config, call),
    interrupt: (home) => interruptHermes(config, home),
    discard: (input) => discardHermesSession(config, input),
    end: (home) => endHermes(config, home),
    prepareHome: (home) => prepareHermesHome(home, config.hermesUser),
  };
}

export type ConverseInput = {
  kaneo: KaneoClient;
  run: RunRef;
  session: Pick<
    RunSession,
    "signal" | "stop" | "stopReason" | "transcript" | "deadline"
  >;
  redact: Redact;
  log: (message: string) => void;
  kind: "ask" | "ship";
  timeoutMs: number;
  // Where and how Hermes works, the same for every call of the run.
  hermes: {
    cwd: string;
    hermesHome: string;
    toolsets: string[];
    maxTurns: number;
    yolo: boolean;
    writeRoot: string;
  };
  control: HermesControl;
  // How Hermes's final reply must end, said again in each prompt that
  // resumes his work, since the first prompt's rules are far back by then.
  ending?: string;
};

// One Hermes call: its outcome, whether the runner interrupted it, and how
// many messages were waiting when it learned of them.
type Call = { outcome: HermesOutcome; interrupted: boolean; waiting: number };

export type Conversation = ReturnType<typeof startConversation>;

/**
 * A run's session with Hermes, which people's chat messages reach while he
 * works. While a call runs it watches the run's inbox: messages stop the
 * turn (once Hermes named the session and began it, so the turn exists to
 * resume), and the session resumes with them once the gateway is gone; so
 * do messages that wait when a turn ends. Once it takes no more messages it
 * still watches for a cancel. Each delivery flushes the thread first, so
 * his words, the interruption and the people's messages stay in order. A
 * resume Hermes refuses is retried in the minimal form, or after discarding
 * a paused turn; one that still fails starts a new session in a fresh
 * Hermes home and the same checkout. The gateway stays up between calls and
 * ends once per home: in end(), or as soon as the run stops, after which no
 * call starts.
 */
export function startConversation(input: ConverseInput) {
  const { kaneo, run, session, control, log } = input;
  const transcript = session.transcript;
  const assembler = createTranscriptAssembler(input.redact);
  const takeUntil =
    session.deadline -
    Math.max(MIN_TIME_LEFT_MS, MIN_TIME_LEFT_SHARE * input.timeoutMs);
  let home = input.hermes.hermesHome;
  let sessionId: string | null = null;
  let resumes = 0;
  let restarts = 0;
  let finishing = false;
  // The run's first prompt, and every message taken after it: what a new
  // session needs to pick up the work.
  let base: string | null = null;
  const since: TakenMessage[] = [];
  const outcomes: HermesOutcome[] = [];
  let poller: InboxPoller | null = null;
  let onMessages: ((queued: number) => void) | null = null;
  // Each Hermes home's end, which happens once.
  const ends = new Map<string, Promise<void>>();

  const taking = () =>
    !finishing &&
    resumes < MAX_RESUMES &&
    Date.now() < takeUntil &&
    !session.stopReason();

  const endHome = (dir: string) => {
    let ended = ends.get(dir);
    if (!ended) {
      ended = control.end(dir).catch(() => {});
      ends.set(dir, ended);
    }
    return ended;
  };
  // A stopped run ends Hermes at once, his gateway and its tools included,
  // so nothing goes on in the checkout while the stop is reported.
  const onStop = () => void endHome(home);
  session.signal.addEventListener("abort", onStop, { once: true });

  const listen = () => {
    if (poller) poller.resume();
    else
      poller = startInboxPoller({
        inbox: () => kaneo.inbox(run),
        onMessages: (queued) => onMessages?.(queued),
        onCancel: () => session.stop("cancelled"),
        wantsMessages: taking,
      });
  };

  async function take(): Promise<TakenMessage[]> {
    const messages = await takeMessages(kaneo, run, {
      deadline: session.deadline,
      signal: session.signal,
    });
    if (base !== null) since.push(...messages);
    return messages;
  }

  // What a call gives once the run stopped: none starts, since Hermes was
  // ended.
  const notRun = (): Call => ({
    outcome: {
      finished: false,
      answered: false,
      exitCode: 1,
      text: "",
      error: "The run stopped before Hermes went on",
      sessionId,
      interrupted: false,
    },
    interrupted: false,
    waiting: 0,
  });

  // Messages waiting once a turn ended; none when the inbox can't be read.
  async function waitingNow(): Promise<number> {
    try {
      const inbox = await kaneo.inbox(run);
      if (inbox.cancelRequested) session.stop("cancelled");
      return inbox.cancelRequested ? 0 : inbox.queued;
    } catch {
      return 0;
    }
  }

  async function call(
    prompt: string,
    resume: { sessionId: string; form: ResumeForm } | null,
  ): Promise<Call> {
    if (session.stopReason()) return notRun();
    const abort = new AbortController();
    let waiting = 0;
    let requested = false;
    let named = false;
    let begun = false;
    let grace: ReturnType<typeof setTimeout> | undefined;
    // The gateway's stop, which the call waits for before it returns: the
    // client may exit first, and the next call must not attach to a gateway
    // on its way out.
    let stopping: Promise<void> = Promise.resolve();
    const interrupt = () => {
      if (requested || !waiting || !named || !begun || !taking()) return;
      requested = true;
      assembler.stopping();
      grace = setTimeout(() => abort.abort(), INTERRUPT_GRACE_MS);
      stopping = control.interrupt(home).catch((error: Error) => {
        log(
          `Run ${run.id}: couldn't stop Hermes's gateway: ${input.redact(error.message)}`,
        );
      });
    };
    onMessages = (queued) => {
      waiting = queued;
      interrupt();
    };
    listen();
    let outcome: HermesOutcome;
    try {
      outcome = await control.run({
        prompt,
        cwd: input.hermes.cwd,
        hermesHome: home,
        toolsets: input.hermes.toolsets,
        maxTurns: input.hermes.maxTurns,
        yolo: input.hermes.yolo,
        writeRoot: input.hermes.writeRoot,
        signal: AbortSignal.any([session.signal, abort.signal]),
        resume: resume ?? undefined,
        keepGateway: true,
        onRecord: (record) => {
          if (
            record.type === "text" ||
            record.type === "tool_use" ||
            record.type === "tool_result"
          ) {
            begun = true;
            interrupt();
          }
          transcript.push(...assembler.push(record));
        },
        onSessionId: () => {
          named = true;
          interrupt();
        },
      });
    } finally {
      clearTimeout(grace);
      onMessages = null;
      poller?.pause();
      await stopping;
    }
    outcomes.push(outcome);
    if (outcome.sessionId) sessionId = outcome.sessionId;
    // A turn that completed before the stop landed wasn't interrupted.
    const interrupted = requested && outcome.exitCode !== 0;
    const refused = resume !== null && classifyResume(outcome) !== "ok";
    transcript.push(
      ...assembler.end({
        interrupted: interrupted || refused || session.stopReason() !== null,
      }).drafts,
    );
    return { outcome, interrupted, waiting };
  }

  async function restart(): Promise<Call> {
    if (session.stopReason()) return notRun();
    log(
      `Run ${run.id}: Hermes's session couldn't be resumed; starting a new one`,
    );
    await endHome(home);
    restarts += 1;
    // A home whose store broke can't start a gateway at all.
    home = `${input.hermes.hermesHome}-restart-${restarts}`;
    await control.prepareHome(home);
    sessionId = null;
    transcript.push({
      kind: "system",
      body: "",
      system: { code: "session_restarted" },
    });
    return call(
      buildRestartPrompt({
        base: base ?? "",
        messages: since,
        kind: input.kind,
      }),
      null,
    );
  }

  async function resumeCall(prompt: string): Promise<Call> {
    let form: ResumeForm = "full";
    let discarded = false;
    while (sessionId) {
      const resumed = await call(prompt, { sessionId, form });
      if (session.stopReason() || resumed.interrupted) return resumed;
      const verdict = classifyResume(resumed.outcome);
      if (verdict === "ok") return resumed;
      log(
        `Run ${run.id}: Hermes refused to resume its session (${verdict}, exit code ${resumed.outcome.exitCode})`,
      );
      if (verdict === "flag_mismatch" && form === "full") form = "minimal";
      else if (verdict === "paused" && !discarded) {
        discarded = true;
        await control.discard({
          cwd: input.hermes.cwd,
          hermesHome: home,
          writeRoot: input.hermes.writeRoot,
          sessionId,
          signal: session.signal,
        });
      } else break;
    }
    return restart();
  }

  // Delivers messages until a turn ends with none waiting, or the run stops
  // taking them.
  async function converse(first: Call): Promise<HermesOutcome> {
    let latest = first;
    for (;;) {
      if (session.stopReason()) return latest.outcome;
      const { interrupted } = latest;
      // A stopped turn must go on; a finished one only for messages.
      let waiting = latest.waiting;
      if (!interrupted) {
        if (!taking() || !sessionId) return latest.outcome;
        waiting ||= await waitingNow();
        if (!waiting) return latest.outcome;
      }
      if (interrupted)
        transcript.push({
          kind: "system",
          body: "",
          system: {
            code: "interrupted",
            messages: Math.min(100, Math.max(1, waiting)),
          },
        });
      await transcript.flush();
      const messages = await take();
      // Kaneo hands out nothing once a cancel was asked for.
      if (!messages.length) await waitingNow();
      if (session.stopReason()) return latest.outcome;
      if (!messages.length && !interrupted) return latest.outcome;
      resumes += 1;
      latest = await resumeCall(
        messages.length
          ? buildResumePrompt(messages, { interrupted, ending: input.ending })
          : buildCarryOnPrompt({ ending: input.ending }),
      );
    }
  }

  return {
    /** Takes the messages waiting for the run. */
    take,
    /**
     * Starts the session with the run's first prompt, then delivers the
     * messages that come until a turn ends with none waiting.
     */
    async start(prompt: string): Promise<HermesOutcome> {
      base = prompt;
      return converse(await call(prompt, null));
    },
    /** Resumes the session with a prompt, as a reply, then goes on as start does. */
    async resume(prompt: string): Promise<HermesOutcome> {
      resumes += 1;
      return converse(await resumeCall(prompt));
    },
    /** Whether a message sent now still reaches Hermes in this run. */
    taking,
    // After this, epoch milliseconds, no message is taken.
    takeUntil,
    /** The outcome of every Hermes call so far, oldest first. */
    outcomes: (): HermesOutcome[] => [...outcomes],
    /** No more messages: the run is finishing its work. */
    stopTaking() {
      finishing = true;
      poller?.stop();
    },
    /** Ends Hermes's processes, once; resolves when they are gone. */
    async end() {
      poller?.stop();
      session.signal.removeEventListener("abort", onStop);
      await endHome(home);
    },
  };
}
