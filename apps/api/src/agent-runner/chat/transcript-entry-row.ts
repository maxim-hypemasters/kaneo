import type { ChatEntryKind, ChatSystemCode } from "../../agent/agent-types";
import type { ChatEntryData } from "../../agent/chat/chat-system-data";
import type { TranscriptEntry } from "../schema";

export type TranscriptEntryRow = {
  seq: number;
  kind: ChatEntryKind;
  code: ChatSystemCode | null;
  body: string;
  data: ChatEntryData | null;
};

/**
 * How a runner's line is stored: a system line keeps its code and details,
 * and a Hermes part that continues the previous one is marked.
 */
export function transcriptEntryRow(entry: TranscriptEntry): TranscriptEntryRow {
  const { seq, kind, body } = entry;
  if (entry.kind === "system")
    return { seq, kind, body, code: entry.system.code, data: entry.system };
  if (entry.kind === "hermes" && entry.continued)
    return { seq, kind, body, code: null, data: { continued: true } };
  return { seq, kind, body, code: null, data: null };
}
