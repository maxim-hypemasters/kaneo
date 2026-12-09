import { describe, expect, it } from "vite-plus/test";
import { type ChatSendKey, isChatSendKey } from "./chat-send-key";

const key = (overrides: Partial<ChatSendKey>): ChatSendKey => ({
  key: "Enter",
  metaKey: false,
  ctrlKey: false,
  isComposing: false,
  ...overrides,
});

describe("isChatSendKey", () => {
  it("sends on Cmd+Enter and Ctrl+Enter", () => {
    expect(isChatSendKey(key({ metaKey: true }))).toBe(true);
    expect(isChatSendKey(key({ ctrlKey: true }))).toBe(true);
  });

  it("leaves Enter alone to add a line", () => {
    expect(isChatSendKey(key({}))).toBe(false);
  });

  it("leaves keys to an IME that is composing", () => {
    expect(isChatSendKey(key({ ctrlKey: true, isComposing: true }))).toBe(
      false,
    );
    expect(isChatSendKey(key({ ctrlKey: true, keyCode: 229 }))).toBe(false);
  });

  it("ignores other keys", () => {
    expect(isChatSendKey(key({ key: "s", ctrlKey: true }))).toBe(false);
  });
});
