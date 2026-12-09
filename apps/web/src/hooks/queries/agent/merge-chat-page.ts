import type {
  ChatEntry,
  TaskAgentChat,
} from "@/fetchers/agent/get-task-agent-chat";

// In id order, each once: a page may overlap what is cached.
function joinEntries(first: ChatEntry[], second: ChatEntry[]): ChatEntry[] {
  const sorted = [...first, ...second].sort((a, b) => a.id - b.id);
  return sorted.filter(
    (entry, index) => index === 0 || sorted[index - 1].id !== entry.id,
  );
}

/**
 * Adds a page fetched after the newest cached entry. A page fetched without
 * a cursor, and a reset page (more arrived than one poll returns), replace
 * the thread. `messages` always come from this page, which is the newest
 * state of the thread.
 */
export function mergeNewerChatPage(
  cached: TaskAgentChat | undefined,
  page: TaskAgentChat,
  after: number | undefined,
): TaskAgentChat {
  if (!cached || after === undefined || page.reset) return page;
  return {
    entries: joinEntries(cached.entries, page.entries),
    messages: page.messages,
    hasMore: cached.hasMore,
    reset: false,
  };
}

/**
 * Adds a page fetched before the oldest cached entry (Show earlier). It is
 * dropped when its cursor no longer starts the thread: a reset replaced the
 * thread meanwhile, or the page is already in. `messages` stay, since they
 * go with the newest entries, which this page may predate.
 */
export function mergeEarlierChatPage(
  cached: TaskAgentChat,
  page: TaskAgentChat,
  before: number,
): TaskAgentChat {
  if (cached.entries[0]?.id !== before) return cached;
  return {
    entries: joinEntries(page.entries, cached.entries),
    messages: cached.messages,
    hasMore: page.hasMore,
    reset: false,
  };
}
