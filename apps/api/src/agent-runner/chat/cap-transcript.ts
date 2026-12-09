import {
  CHAT_CHARS_PER_RUN,
  CHAT_ENTRIES_PER_RUN,
} from "../../agent/constants";
import type { TranscriptEntry } from "../schema";

/** What a run has written to the thread so far, over all its attempts. */
export type TranscriptUsage = { entries: number; chars: number };

const isFull = (used: TranscriptUsage) =>
  used.entries >= CHAT_ENTRIES_PER_RUN || used.chars >= CHAT_CHARS_PER_RUN;

/**
 * Which entries of a batch to record: those not recorded yet, in order,
 * while the run is under its limits. The entry that reaches a limit is still
 * recorded, so fullness only grows and `truncate` is true for exactly one
 * batch per run: the one that filled it, which writes the truncated line.
 */
export function capTranscript(input: {
  used: TranscriptUsage;
  // Seqs of this attempt already in the thread.
  recorded: ReadonlySet<number>;
  entries: readonly TranscriptEntry[];
}) {
  const seen = new Set(input.recorded);
  const used = { ...input.used };
  const wasFull = isFull(used);
  const write: TranscriptEntry[] = [];
  for (const entry of input.entries) {
    if (seen.has(entry.seq)) continue;
    if (isFull(used)) break;
    seen.add(entry.seq);
    write.push(entry);
    used.entries += 1;
    used.chars += entry.body.length;
  }
  const capped = isFull(used);
  return { write, capped, truncate: capped && !wasFull };
}
