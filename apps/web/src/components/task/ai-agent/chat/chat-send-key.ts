export type ChatSendKey = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  /** True while an IME is composing; its Enter confirms the composition. */
  isComposing: boolean;
  /** 229 marks keys an IME handles, in browsers that end composition first. */
  keyCode?: number;
};

/**
 * Cmd+Enter or Ctrl+Enter sends; Enter alone adds a line, since messages to
 * Hermes are often several lines. Keys that belong to an IME composition
 * never send.
 */
export function isChatSendKey(event: ChatSendKey): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  return event.key === "Enter" && (event.metaKey || event.ctrlKey);
}
