import { describe, expect, it } from "vite-plus/test";
import { chatMessage, chatPage, entryIds } from "./chat-page-fixtures";
import { mergeEarlierChatPage, mergeNewerChatPage } from "./merge-chat-page";

describe("mergeNewerChatPage", () => {
  it("takes a page fetched without a cursor as the thread", () => {
    const page = chatPage([1, 2], { hasMore: true });

    expect(mergeNewerChatPage(undefined, page, undefined)).toBe(page);
    expect(mergeNewerChatPage(chatPage([]), page, undefined)).toBe(page);
  });

  it("appends entries once each, in id order, with the page's messages", () => {
    const cached = chatPage([1, 2, 3], {
      hasMore: true,
      messages: [chatMessage("m1")],
    });
    const page = chatPage([5, 3, 4], { messages: [chatMessage("m2")] });

    const merged = mergeNewerChatPage(cached, page, 3);

    expect(entryIds(merged)).toEqual([1, 2, 3, 4, 5]);
    expect(merged.entries[2]).toBe(cached.entries[2]);
    expect(merged.messages).toEqual([chatMessage("m2")]);
    expect(merged.hasMore).toBe(true);
    expect(merged.reset).toBe(false);
  });

  it("replaces messages even when no entry arrived", () => {
    const cached = chatPage([1], { messages: [chatMessage("m1")] });

    const merged = mergeNewerChatPage(cached, chatPage([]), 1);

    expect(entryIds(merged)).toEqual([1]);
    expect(merged.messages).toEqual([]);
  });

  it("replaces the thread, earlier pages included, with a reset page", () => {
    const page = chatPage([400, 401], { reset: true, hasMore: true });

    expect(mergeNewerChatPage(chatPage([1, 2, 3]), page, 3)).toBe(page);
  });
});

describe("mergeEarlierChatPage", () => {
  it("prepends the page and takes its hasMore, keeping messages", () => {
    const cached = chatPage([3, 4], {
      hasMore: true,
      messages: [chatMessage("m1")],
    });
    const page = chatPage([1, 2], { messages: [chatMessage("m0")] });

    const merged = mergeEarlierChatPage(cached, page, 3);

    expect(entryIds(merged)).toEqual([1, 2, 3, 4]);
    expect(merged.hasMore).toBe(false);
    expect(merged.messages).toEqual([chatMessage("m1")]);
  });

  it("stops offering earlier entries after an empty page", () => {
    const merged = mergeEarlierChatPage(
      chatPage([1, 2], { hasMore: true }),
      chatPage([]),
      1,
    );

    expect(entryIds(merged)).toEqual([1, 2]);
    expect(merged.hasMore).toBe(false);
  });

  it("drops a page whose cursor no longer starts the thread", () => {
    const reset = chatPage([400, 401], { hasMore: true });
    const prepended = chatPage([1, 2, 3, 4]);
    const page = chatPage([1, 2]);

    expect(mergeEarlierChatPage(reset, page, 3)).toBe(reset);
    expect(mergeEarlierChatPage(prepended, page, 3)).toBe(prepended);
  });
});
