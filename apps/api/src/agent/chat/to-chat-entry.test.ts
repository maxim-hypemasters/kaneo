import { describe, expect, it } from "vite-plus/test";
import { type ChatEntryRow, toChatEntry } from "./to-chat-entry";

const createdAt = new Date("2026-12-07T10:00:00Z");

const row = (overrides: Partial<ChatEntryRow>): ChatEntryRow => ({
  id: 1,
  kind: "hermes",
  code: null,
  body: "Found it in auth.ts.",
  data: null,
  clientId: null,
  runId: "run-1",
  createdAt,
  authorId: null,
  authorName: null,
  ...overrides,
});

describe("toChatEntry", () => {
  it("maps a Hermes message", () => {
    expect(toChatEntry(row({}))).toEqual({
      id: 1,
      kind: "hermes",
      body: "Found it in auth.ts.",
      continued: false,
      system: null,
      author: null,
      clientId: null,
      runId: "run-1",
      createdAt,
    });
  });

  it("marks a Hermes part that continues the one before", () => {
    expect(toChatEntry(row({ data: { continued: true } })).continued).toBe(
      true,
    );
  });

  it("maps a person's message with its author and clientId", () => {
    expect(
      toChatEntry(
        row({
          kind: "person",
          body: "Where is login handled?",
          clientId: "client-123",
          authorId: "user-1",
          authorName: "Ada",
        }),
      ),
    ).toMatchObject({
      kind: "person",
      author: { id: "user-1", name: "Ada" },
      clientId: "client-123",
      continued: false,
      system: null,
    });
  });

  it("leaves out an author whose account is gone", () => {
    expect(
      toChatEntry(row({ kind: "person", authorId: null, authorName: null }))
        .author,
    ).toBeNull();
  });

  it("reads a system line's details from its data", () => {
    const data = {
      code: "run_finished" as const,
      kind: "ship" as const,
      followUp: true,
      status: "succeeded" as const,
      errorCode: null,
      prUrl: "https://github.com/acme/app/pull/12",
      pushed: true,
      questions: 0,
    };
    expect(
      toChatEntry(row({ kind: "system", code: "run_finished", data })).system,
    ).toEqual(data);
  });

  it("falls back to the code for a system line stored without data", () => {
    expect(
      toChatEntry(row({ kind: "system", code: "truncated", body: "" })).system,
    ).toEqual({ code: "truncated" });
  });

  it("drops system data that doesn't fit its code", () => {
    expect(
      toChatEntry(
        row({
          kind: "system",
          code: "needs_input",
          data: { continued: true },
        }),
      ).system,
    ).toBeNull();
  });

  it("strips keys the system line schema doesn't know", () => {
    expect(
      toChatEntry(
        row({
          kind: "system",
          code: "interrupted",
          data: {
            code: "interrupted",
            messages: 2,
            secret: "x",
          } as unknown as ChatEntryRow["data"],
        }),
      ).system,
    ).toEqual({ code: "interrupted", messages: 2 });
  });

  it("never reads system details or continuation into other kinds", () => {
    const entry = toChatEntry(
      row({
        kind: "tool",
        body: "read_file auth.ts",
        data: { continued: true },
      }),
    );
    expect(entry.system).toBeNull();
    expect(entry.continued).toBe(false);
  });
});
