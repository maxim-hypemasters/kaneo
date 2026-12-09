import type { AgentRunPhase, RunnerSystemCode } from "../../agent/agent-types";
import type { TranscriptEntry } from "../schema";

function phaseOf(code: RunnerSystemCode): AgentRunPhase | null | undefined {
  switch (code) {
    case "waiting_reply":
      return "waiting_reply";
    case "finishing":
      return "finishing";
    case "resumed":
      return null;
    default:
      return undefined;
  }
}

/**
 * The phase a batch of the runner's lines leaves its run in, set by the last
 * waiting_reply, finishing or resumed line; undefined when it has none. Read
 * from every line posted, even past the run's thread limits, since it drives
 * what a message sent now does.
 */
export function transcriptPhase(
  entries: readonly TranscriptEntry[],
): AgentRunPhase | null | undefined {
  let phase: AgentRunPhase | null | undefined;
  for (const entry of entries) {
    if (entry.kind !== "system") continue;
    const next = phaseOf(entry.system.code);
    if (next !== undefined) phase = next;
  }
  return phase;
}
