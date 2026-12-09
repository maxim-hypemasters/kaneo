import type {
  ChatEntry,
  ChatSystemData,
} from "@/fetchers/agent/get-task-agent-chat";

/**
 * One row of the thread. `id` is its last entry's, which stays when Show
 * earlier adds entries to the row's start: React keeps the row, and an open
 * tool group stays open.
 */
export type ChatItem =
  | { kind: "person"; id: number; entry: ChatEntry }
  | { kind: "hermes"; id: number; body: string }
  | {
      kind: "tools";
      id: number;
      tools: ChatEntry[];
      /** The newest group of tool calls, which never folds. */
      latest: boolean;
    }
  | { kind: "system"; id: number; system: ChatSystemData; body: string };

/**
 * The runner writes a tool line when a call starts, and a tool_failed entry
 * starting with the same line when it fails. Each failure replaces the
 * nearest earlier line of its call that no other failure took, so a failed
 * call shows once; with none to replace, both stay.
 */
function withoutFailedStarts(entries: readonly ChatEntry[]): ChatEntry[] {
  const replaced = new Set<number>();
  entries.forEach((entry, index) => {
    if (entry.kind !== "tool_failed") return;
    const call = entry.body.split("\n", 1)[0];
    for (let earlier = index - 1; earlier >= 0; earlier -= 1) {
      const start = entries[earlier];
      if (
        start.kind === "tool" &&
        start.runId === entry.runId &&
        start.body === call &&
        !replaced.has(start.id)
      ) {
        replaced.add(start.id);
        return;
      }
    }
  });
  return entries.filter((entry) => !replaced.has(entry.id));
}

/**
 * The thread as people read it: the parts of a long Hermes message join
 * back into one message, consecutive tool calls form one group, and the
 * newest group is marked. A system line whose details didn't come through
 * is left out.
 */
export function buildChatItems(entries: readonly ChatEntry[]): ChatItem[] {
  const items: ChatItem[] = [];
  for (const entry of withoutFailedStarts(entries)) {
    const last = items.at(-1);
    if (entry.kind === "hermes") {
      // The runner splits without dropping a character.
      if (entry.continued && last?.kind === "hermes") {
        last.body += entry.body;
        last.id = entry.id;
      } else items.push({ kind: "hermes", id: entry.id, body: entry.body });
    } else if (entry.kind === "tool" || entry.kind === "tool_failed") {
      if (last?.kind === "tools") {
        last.tools.push(entry);
        last.id = entry.id;
      } else
        items.push({
          kind: "tools",
          id: entry.id,
          tools: [entry],
          latest: false,
        });
    } else if (entry.kind === "person") {
      items.push({ kind: "person", id: entry.id, entry });
    } else if (entry.system) {
      items.push({
        kind: "system",
        id: entry.id,
        system: entry.system,
        body: entry.body,
      });
    }
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.kind !== "tools") continue;
    item.latest = true;
    break;
  }
  return items;
}
