import type { ChatEntryKind } from "../../agent/agent-types";
import type { ChatEntryData } from "../../agent/chat/chat-system-data";
import {
  CHAT_SEED_ENTRY_MAX_CHARS,
  CHAT_SEED_MAX_CHARS,
} from "../../agent/constants";
import type { ChatContext } from "../response";
import { seedSystemText } from "./seed-system-text";

/** A thread entry as the seed reads it, with its author's name. */
export type SeedEntry = {
  kind: ChatEntryKind;
  body: string;
  data: ChatEntryData | null;
  author: string | null;
};

type SeedLine = ChatContext["seed"][number];

function toLine({ kind, body, data, author }: SeedEntry): SeedLine | null {
  if (kind === "person") return { role: "person", author, text: body };
  if (kind === "hermes") return { role: "hermes", author: null, text: body };
  if (kind === "system" && data && "code" in data)
    return { role: "system", author: null, text: seedSystemText(data, body) };
  return null;
}

const cut = (text: string) =>
  text.length > CHAT_SEED_ENTRY_MAX_CHARS
    ? `${text.slice(0, CHAT_SEED_ENTRY_MAX_CHARS - 1)}…`
    : text;

/**
 * The thread a new run starts from: the newest people's, Hermes's and system
 * lines that fit in the seed, oldest first, each cut short. Tool lines are
 * left out.
 */
export function buildChatSeed(newestFirst: readonly SeedEntry[]): SeedLine[] {
  const lines: SeedLine[] = [];
  let chars = 0;
  for (const entry of newestFirst) {
    const line = toLine(entry);
    if (!line) continue;
    const text = cut(line.text);
    if (chars + text.length > CHAT_SEED_MAX_CHARS) break;
    chars += text.length;
    lines.push({ ...line, text });
  }
  return lines.reverse();
}
