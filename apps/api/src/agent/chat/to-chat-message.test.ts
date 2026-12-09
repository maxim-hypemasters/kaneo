import { describe, expect, it } from "vite-plus/test";
import { type ChatMessageRow, toChatMessage } from "./to-chat-message";

const createdAt = new Date("2026-12-07T10:00:00Z");

const row: ChatMessageRow = {
  id: "message-1",
  body: "Also add a test",
  status: "dropped",
  dropReason: "not_delivered",
  clientId: "client-123",
  runId: "run-1",
  createdAt,
  authorId: "user-1",
  authorName: "Ada",
};

describe("toChatMessage", () => {
  it("maps a message with its author", () => {
    expect(toChatMessage(row)).toEqual({
      id: "message-1",
      body: "Also add a test",
      status: "dropped",
      dropReason: "not_delivered",
      author: { id: "user-1", name: "Ada" },
      clientId: "client-123",
      runId: "run-1",
      createdAt,
    });
  });

  it("leaves out an author whose account is gone", () => {
    expect(
      toChatMessage({ ...row, authorId: null, authorName: null }).author,
    ).toBeNull();
  });
});
