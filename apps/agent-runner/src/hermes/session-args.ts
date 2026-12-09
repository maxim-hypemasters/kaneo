/**
 * The arguments of Hermes's chat sessions, and what a resume's ending means.
 * What a spike against Hermes v0.23.4 found:
 * - `hermes chat` runs no agent itself: it attaches to a gateway daemon of
 *   its Hermes home, which runs the turn and its tools, outlives the client
 *   and exits about 80 s after the last one left. A SIGINT to the client only
 *   detaches it; a SIGTERM to the gateway stops the turn cleanly, and the
 *   client then exits 130 with its result.
 * - A resume repeats the creation flags with identical values, or leaves
 *   them out; any changed value exits 2. Each call gets its own --max-turns
 *   budget and prints only its own records.
 * - The result names the session on exits 0, 1, 3 and 130, and none when
 *   attaching failed; stderr names it earlier, in a "Session: <id>" line.
 * - A session whose gateway was killed mid-turn is paused: resuming it exits
 *   3 until it is discarded.
 * - Text deltas of whitespace alone are missing from the stream; the
 *   result's text is whole.
 */

export type SessionFlags = {
  cwd: string;
  model: string;
  provider: string;
  toolsets: string[];
  maxTurns: number;
  yolo: boolean;
};

// full repeats the creation flags; minimal leaves them to the session.
export type ResumeForm = "full" | "minimal";

// ok: the turn ran as any other; paused: discard the lost turn, then resume
// again; flag_mismatch: resume again in the minimal form; missing: there is
// no session to resume, as when it isn't found or the home's store is broken.
export type ResumeVerdict = "ok" | "paused" | "flag_mismatch" | "missing";

// The prompt comes on stdin, the records go out as stream-json.
const STREAM = ["--query-file", "-", "--format", "stream-json"];

function creationFlags(flags: SessionFlags) {
  return [
    "--source",
    "tool",
    "--in",
    flags.cwd,
    "-m",
    flags.model,
    "--provider",
    flags.provider,
    "-t",
    flags.toolsets.join(","),
    "--max-turns",
    String(flags.maxTurns),
    ...(flags.yolo ? ["--yolo"] : []),
  ];
}

/** A new session. */
export function chatArgs(flags: SessionFlags): string[] {
  return ["chat", ...STREAM, ...creationFlags(flags)];
}

/**
 * Resumes a session. The minimal form is for when Hermes refuses the full
 * one; whether it keeps --yolo wasn't determined, so it comes second.
 */
export function resumeArgs(
  sessionId: string,
  flags: SessionFlags,
  form: ResumeForm,
): string[] {
  return [
    "chat",
    "--resume",
    sessionId,
    ...STREAM,
    ...(form === "full" ? creationFlags(flags) : []),
  ];
}

/** Settles a paused session's lost turn, so it resumes again. */
export function discardArgs(sessionId: string): string[] {
  return ["sessions", "discard", sessionId, "--yes"];
}

/** What a resume's ending means, from its exit code and the session it names. */
export function classifyResume(call: {
  exitCode: number;
  sessionId: string | null;
}): ResumeVerdict {
  if (call.exitCode === 3) return "paused";
  if (call.exitCode === 2) return "flag_mismatch";
  if (!call.sessionId) return "missing";
  return "ok";
}
