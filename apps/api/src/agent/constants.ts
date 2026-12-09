// Edits within this window collapse into one automatic assessment.
export const AUTO_ASSESS_DELAY_MS = 30_000;
// A runner that has polled within this window counts as online.
export const RUNNER_ONLINE_WINDOW_MS = 60_000;
// lastSeenAt is written at most this often per runner.
export const RUNNER_SEEN_THROTTLE_MS = 15_000;
// A claimed run must heartbeat before its lease ends, or another poll takes it.
export const RUN_LEASE_MS = 120_000;
// Claims per run before an expired lease fails it instead.
export const MAX_RUN_ATTEMPTS = 2;
export const MAX_EVENTS_PER_RUN = 200;
export const EVENT_MESSAGE_MAX_CHARS = 500;
export const CONTEXT_COMMENT_LIMIT = 20;
// Finished assessment runs are pruned after this long; Ship runs are kept.
export const ASSESS_RUN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Chat with Hermes.
export const CHAT_MESSAGE_MAX_CHARS = 4000;
// Messages waiting for Hermes per task; more get 429.
export const CHAT_QUEUED_PER_TASK = 10;
export const CHAT_ENTRY_MAX_CHARS = 8000;
export const CHAT_TOOL_LINE_MAX_CHARS = 2000;
// What one run may write to the thread; past either, one truncated line.
export const CHAT_ENTRIES_PER_RUN = 3000;
export const CHAT_CHARS_PER_RUN = 1_500_000;
export const CHAT_TRANSCRIPT_BATCH_MAX = 100;
// The thread a new ask or Ship starts from: the newest lines, each cut.
export const CHAT_SEED_MAX_CHARS = 16_000;
export const CHAT_SEED_ENTRY_MAX_CHARS = 2000;
export const CHAT_PAGE_SIZE = 100;
// Polling after a cursor returns at most this many; more resets the page.
export const CHAT_AFTER_WINDOW = 300;
// Tool lines and settled messages are pruned after this long; people's
// and Hermes's messages stay with the task.
export const CHAT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
// Tasks whose messages one claim settles at most.
export const CHAT_SETTLE_SWEEP_LIMIT = 20;
