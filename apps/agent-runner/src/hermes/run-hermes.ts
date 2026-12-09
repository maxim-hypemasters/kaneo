import path from "node:path";
import type { RunnerConfig } from "../config";
import { killUserProcesses } from "../isolation/end-user-processes";
import type { HermesUser } from "../isolation/hermes-user";
import { stopHermesGateway } from "../isolation/stop-hermes-gateway";
import type { ProgressEvent } from "../kaneo/client";
import { runCommand } from "../process/run-command";
import type { Redact } from "../redact";
import { hermesEnv } from "./child-env";
import { hermesHomeDir, hermesRuntimeDir, hermesTmpDir } from "./hermes-config";
import { isModelReply, noReplyExplanation } from "./model-reply";
import {
  type HermesRecord,
  parseRecord,
  toProgressEvent,
} from "./parse-stream-json";
import {
  chatArgs,
  discardArgs,
  type ResumeForm,
  resumeArgs,
} from "./session-args";

// Of what the model streamed, the end is kept: the reply is near it.
const STREAMED_TAIL = 200_000;
// Hermes names the session it attached to on stderr, before its first tool.
const SESSION_LINE = /^Session:\s+(\S+)/;

export type HermesOutcome = {
  // A completed turn with a real answer. `hermes chat` (not -z) exits 0 for
  // any turn that didn't fail or stop partway, also when the model gave no
  // reply and Hermes ended the turn with text of its own. So a real answer
  // is also the model's own reply (isModelReply). Exit 1 is a turn stopped
  // partway, its turn limit included, or failed; 130 an interrupted one. A
  // killed client writes no result at all.
  finished: boolean;
  // An answer worth reading even if the work stopped, as Hermes's summary
  // at its turn limit (exit code 1): a real answer from a turn that wasn't
  // interrupted and has no error.
  answered: boolean;
  exitCode: number;
  // The final answer, from the result record. Never what Hermes said along
  // the way, which is narration.
  text: string;
  // Why it didn't finish; null when it did.
  error: string | null;
  // The session the call ran in: the one its result names, or without a
  // result the one stderr named. Null when it never attached to one.
  sessionId: string | null;
  // Hermes ended the turn as interrupted (exit code 130).
  interrupted: boolean;
};

// Where Hermes runs: the same for every call in one Hermes home, so a
// gateway any of them starts keeps the same environment.
type HermesPlace = { cwd: string; hermesHome: string; writeRoot: string };

export type HermesCall = HermesPlace & {
  prompt: string;
  toolsets: string[];
  maxTurns: number;
  yolo: boolean;
  signal: AbortSignal;
  onEvent?: (event: ProgressEvent) => void;
  // Masks secrets in onEvent's lines before they are cut short.
  redact?: Redact;
  // Every record of the stream, as it comes.
  onRecord?: (record: HermesRecord) => void;
  // The session's id, as soon as Hermes names it.
  onSessionId?: (id: string) => void;
  // Resumes this session instead of starting one.
  resume?: { sessionId: string; form: ResumeForm };
  // Leaves the gateway running for the next call in the same home; the
  // caller ends Hermes with endHermes.
  keepGateway?: boolean;
};

/**
 * One non-interactive Hermes call in `cwd`, prompt on stdin, progress from
 * its stream-json records, served from the run's own Hermes home. It starts
 * a session, or resumes one. File-tool writes are confined to writeRoot.
 * With HERMES_UID set it runs as the slot's own user, so it can't read the
 * runner's environment or files, and when it exits every process of that
 * user is killed, its gateway included. Without it, Hermes runs as the
 * runner's own user and only the gateway its Hermes home records is stopped.
 */
export async function runHermes(
  config: RunnerConfig,
  input: HermesCall,
): Promise<HermesOutcome> {
  // Filled from the output callbacks while the process runs: the result,
  // what the model streamed, and the session stderr named.
  const seen: {
    result: Extract<HermesRecord, { type: "result" }> | null;
    streamed: string;
    session: string | null;
  } = { result: null, streamed: "", session: null };
  const named = (id: string | undefined) => {
    if (!id || id === seen.session) return;
    seen.session = id;
    input.onSessionId?.(id);
  };
  const flags = {
    cwd: input.cwd,
    model: config.hermesModel,
    provider: config.hermesProvider,
    toolsets: input.toolsets,
    maxTurns: input.maxTurns,
    yolo: input.yolo,
  };
  const args = input.resume
    ? resumeArgs(input.resume.sessionId, flags, input.resume.form)
    : chatArgs(flags);
  const command = await runCommand(config.hermesBin, args, {
    cwd: input.cwd,
    input: input.prompt,
    signal: input.signal,
    user: config.hermesUser ?? undefined,
    killGroupOnExit: true,
    env: hermesCommandEnv(config, input),
    onStdoutLine: (line: string) => {
      const record = parseRecord(line);
      if (!record) return;
      input.onRecord?.(record);
      if (record.type === "result") {
        seen.result = record;
        named(record.session_id);
      } else if (record.type === "text") {
        seen.streamed += record.text;
        if (seen.streamed.length > 2 * STREAMED_TAIL)
          seen.streamed = seen.streamed.slice(-STREAMED_TAIL);
      } else {
        const event = toProgressEvent(record, input.redact);
        if (event) input.onEvent?.(event);
      }
    },
    onStderrLine: (line: string) => named(SESSION_LINE.exec(line)?.[1]),
    // Cleanup never replaces Hermes's outcome; removeRunDir ends the user's
    // processes again.
  }).finally(() =>
    input.keepGateway
      ? undefined
      : endHermes(config, input.hermesHome).catch(() => {}),
  );
  const final = seen.result;
  const exitCode = final?.exit_code ?? command.code;
  const text = (final?.text ?? "").trim();
  const real = isModelReply(text, seen.streamed);
  const finished = final !== null && final.exit_code === 0 && real;
  return {
    finished,
    answered: final !== null && final.exit_code !== 130 && !final.error && real,
    exitCode,
    text,
    error: finished ? null : whyUnfinished(final, text, command),
    // An empty id in the result means attaching failed, whatever stderr said.
    sessionId: final ? final.session_id || null : seen.session,
    interrupted: final?.exit_code === 130,
  };
}

/**
 * Settles the turn a paused session lost (`hermes sessions discard`), so it
 * resumes again. It may start the home's gateway, so it runs where the
 * session's calls run.
 */
export async function discardHermesSession(
  config: RunnerConfig,
  input: HermesPlace & { sessionId: string; signal: AbortSignal },
) {
  await runCommand(config.hermesBin, discardArgs(input.sessionId), {
    cwd: input.cwd,
    signal: input.signal,
    user: config.hermesUser ?? undefined,
    killGroupOnExit: true,
    env: hermesCommandEnv(config, input),
  });
}

// Hermes's environment, every call of a home the same: its gateway keeps the
// environment of the call that started it.
function hermesCommandEnv(config: RunnerConfig, place: HermesPlace) {
  const home = hermesHomeDir(place.hermesHome);
  return hermesEnv(process.env, {
    HOME: home,
    // Tools Hermes installs for itself come last, so they never stand in
    // for the image's, and are never on the runner's own PATH.
    PATH: [process.env.PATH, path.join(home, ".local", "bin")]
      .filter(Boolean)
      .join(":"),
    HERMES_HOME: place.hermesHome,
    // English, with its explainer on, so an abnormal ending carries the
    // NO_REPLY paragraph.
    HERMES_LANGUAGE: "en",
    HERMES_TURN_COMPLETION_EXPLAINER: "1",
    // The image's runtime directory belongs to its own hermes user.
    XDG_RUNTIME_DIR: hermesRuntimeDir(place.hermesHome),
    TMPDIR: hermesTmpDir(place.hermesHome),
    TMP: hermesTmpDir(place.hermesHome),
    TEMP: hermesTmpDir(place.hermesHome),
    HERMES_WRITE_SAFE_ROOT: place.writeRoot,
    GIT_AUTHOR_NAME: config.gitAuthorName,
    GIT_AUTHOR_EMAIL: config.gitAuthorEmail,
    GIT_COMMITTER_NAME: config.gitAuthorName,
    GIT_COMMITTER_EMAIL: config.gitAuthorEmail,
  });
}

// Hermes's own error when it gave one; otherwise what its ending means.
function whyUnfinished(
  final: Extract<HermesRecord, { type: "result" }> | null,
  text: string,
  command: { code: number; stderr: string },
) {
  if (final?.error) return final.error;
  if (final?.exit_code === 130) return "Hermes was interrupted (exit code 130)";
  if (final?.exit_code === 1)
    return "Hermes stopped before finishing its turn, for example at its turn limit (exit code 1)";
  if (final?.exit_code === 0) {
    // Hermes's explanation if it gave one, else the start of its own text.
    const detail = noReplyExplanation(text) ?? text.split("\n")[0];
    return `Hermes ended its turn without a final answer from the model${detail ? `: ${detail.slice(0, 300)}` : ""}`;
  }
  if (final) return `Hermes ended with exit code ${final.exit_code}`;
  const stderr = command.stderr.trim().split("\n").slice(-3).join(" ");
  return `Hermes's session ended before its result, with exit code ${command.code}${stderr ? `: ${stderr}` : ""}`;
}

/**
 * Ends what Hermes left running for a home: with an isolated slot, every
 * process of its user; otherwise the gateway Hermes started in a session of
 * its own.
 */
export async function endHermes(config: RunnerConfig, hermesHome: string) {
  if (config.hermesUser) await killUserProcesses(config.hermesUser);
  else {
    const user = currentUser();
    if (user) await stopHermesGateway(user, hermesHome);
  }
}

/**
 * Interrupts the turn a home's gateway is running. Its SIGTERM stops the
 * turn's tool at once and settles the turn, so the session resumes as it
 * is; the attached client then exits 130 with its result. A SIGINT to the
 * client would only detach it, and a kill would leave the session paused.
 */
export async function interruptHermes(
  config: RunnerConfig,
  hermesHome: string,
) {
  const user = config.hermesUser ?? currentUser();
  if (user) await stopHermesGateway(user, hermesHome);
}

function currentUser(): HermesUser | null {
  return process.getuid && process.getgid
    ? { uid: process.getuid(), gid: process.getgid() }
    : null;
}
