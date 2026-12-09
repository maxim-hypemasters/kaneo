import type { ChatEntryKind, ChatSystemCode } from "../agent-types";
import type { ChatEntry } from "./chat-response";
import {
  type ChatEntryData,
  type ChatSystemData,
  chatSystemDataSchema,
} from "./chat-system-data";

export type ChatEntryRow = {
  id: number;
  kind: ChatEntryKind;
  code: ChatSystemCode | null;
  body: string;
  data: ChatEntryData | null;
  clientId: string | null;
  runId: string | null;
  createdAt: Date;
  // Null for Hermes's lines, and once a person's account is gone.
  authorId: string | null;
  authorName: string | null;
};

export function toChatEntry(row: ChatEntryRow): ChatEntry {
  return {
    id: row.id,
    kind: row.kind,
    body: row.body,
    continued:
      row.kind === "hermes" &&
      row.data !== null &&
      "continued" in row.data &&
      row.data.continued === true,
    system: row.kind === "system" ? toSystemLine(row) : null,
    author:
      row.authorId !== null && row.authorName !== null
        ? { id: row.authorId, name: row.authorName }
        : null,
    clientId: row.clientId,
    runId: row.runId,
    createdAt: row.createdAt,
  };
}

// A line whose code carries no details may be stored without data. Data that
// doesn't fit its schema is left out rather than passed on.
function toSystemLine(row: ChatEntryRow): ChatSystemData | null {
  const parsed = chatSystemDataSchema.safeParse(row.data ?? { code: row.code });
  return parsed.success ? parsed.data : null;
}
