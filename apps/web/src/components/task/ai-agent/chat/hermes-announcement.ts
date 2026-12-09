import type { ChatItem } from "./build-chat-items";

// What screen readers hear of one line.
const MAX_CHARS = 200;
// Only a message's start is read, so only its start is stripped.
const MAX_MARKDOWN_CHARS = 2_000;
// Lines that arrive together; the newest are read.
const MAX_LINES = 3;

// Fence lines and table rules carry no words.
const isFence = (line: string) => /^[ \t]*(?:`{3,}|~{3,})/.test(line);
const isTableRule = (line: string) =>
  line.includes("---") && /^[ \t|:-]+$/.test(line);

/**
 * Markdown as it reads aloud: the text, without its marks. Messages are
 * untrusted, so every pattern runs in linear time: none can scan past the
 * next bracket, angle bracket or underscore it started on.
 */
function plainText(markdown: string): string {
  return (
    markdown
      .slice(0, MAX_MARKDOWN_CHARS)
      .split("\n")
      .filter((line) => !isFence(line) && !isTableRule(line))
      .join("\n")
      .replace(/!\[([^[\]]*)\]\([^()]*\)/g, "$1")
      .replace(/\[([^[\]]*)\]\([^()]*\)/g, "$1")
      .replace(/<[^<>]+>/g, "")
      .replace(/^[ \t]*(?:#{1,6}|>+|[-*+]|\d+[.)])[ \t]+/gm, "")
      .replace(/[*`|]|~~/g, "")
      // An underscore marks emphasis only at the edge of a word.
      .replace(/(^|\W)_+(?=\w)/g, "$1")
      .replace(/([^\W_])_+(?=\W|$)/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
  );
}

const shortened = (text: string) =>
  text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS - 1).trimEnd()}…` : text;

export type AnnouncedLine = { by: "hermes" | "step"; text: string };

/**
 * What screen readers hear about the items after `afterId`: Hermes's
 * messages as plain text and the steps of his work as the thread shows
 * them, the newest three at most, each up to 200 characters. Tool calls and
 * other lines stay silent.
 */
export function hermesAnnouncement(
  items: readonly ChatItem[],
  afterId: number,
): AnnouncedLine[] {
  const lines: AnnouncedLine[] = [];
  for (
    let index = items.length - 1;
    index >= 0 && lines.length < MAX_LINES;
    index -= 1
  ) {
    const item = items[index];
    if (item.id <= afterId) break;
    const line: AnnouncedLine | null =
      item.kind === "hermes"
        ? { by: "hermes", text: plainText(item.body) }
        : item.kind === "system" && item.system.code === "step"
          ? { by: "step", text: item.body.replace(/\s+/g, " ").trim() }
          : null;
    if (line?.text) lines.unshift({ ...line, text: shortened(line.text) });
  }
  return lines;
}
