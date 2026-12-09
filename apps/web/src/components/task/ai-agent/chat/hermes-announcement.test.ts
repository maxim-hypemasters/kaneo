import { describe, expect, it } from "vite-plus/test";
import { buildChatItems } from "./build-chat-items";
import {
  failedToolEntry,
  hermesEntry,
  personEntry,
  systemEntry,
  toolEntry,
} from "./chat-fixtures";
import { hermesAnnouncement } from "./hermes-announcement";

const spokenText = (markdown: string) =>
  hermesAnnouncement(buildChatItems([hermesEntry(1, markdown)]), 0)[0]?.text;

describe("hermesAnnouncement", () => {
  it("speaks Hermes's messages and steps after the given entry, tools left out", () => {
    const items = buildChatItems([
      hermesEntry(1, "Old answer"),
      personEntry(2, "And the tests?"),
      hermesEntry(3, "Looking."),
      toolEntry(4),
      systemEntry(5, { code: "step" }, "Running  the\ntests"),
      failedToolEntry(6),
      systemEntry(7, { code: "resumed" }),
    ]);

    expect(hermesAnnouncement(items, 2)).toEqual([
      { by: "hermes", text: "Looking." },
      { by: "step", text: "Running the tests" },
    ]);
  });

  it("stays silent about what was there, and about tool calls alone", () => {
    const items = buildChatItems([
      hermesEntry(1, "Old answer"),
      toolEntry(2),
      toolEntry(3),
    ]);

    expect(hermesAnnouncement(items, 1)).toEqual([]);
    expect(hermesAnnouncement(items, 3)).toEqual([]);
  });

  it("reads only the newest three lines that arrived together", () => {
    const items = buildChatItems([
      hermesEntry(1, "One"),
      systemEntry(2, { code: "step" }, "Two"),
      hermesEntry(3, "Three"),
      systemEntry(4, { code: "step" }, "Four"),
    ]);

    expect(hermesAnnouncement(items, 0).map((line) => line.text)).toEqual([
      "Two",
      "Three",
      "Four",
    ]);
  });

  it("speaks a whole message once its next part arrives", () => {
    const items = buildChatItems([
      hermesEntry(1, "First part, "),
      hermesEntry(2, "second part.", true),
    ]);

    expect(hermesAnnouncement(items, 1)).toEqual([
      { by: "hermes", text: "First part, second part." },
    ]);
  });

  it("reads Markdown as plain text", () => {
    const markdown = [
      "## Where it lives",
      "",
      "The **export** is in `src/export.ts`, see [the docs](https://example.com).",
      "",
      "- one item",
      "1. _first_ step",
      "> quoted snake_case",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "| a | b |",
      "| --- | :---: |",
      "<b>bold</b> ![Chart](https://example.com/c.png)",
    ].join("\n");

    expect(spokenText(markdown)).toBe(
      "Where it lives The export is in src/export.ts, see the docs. one item first step quoted snake_case const x = 1; a b bold Chart",
    );
  });

  it("cuts a long line to 200 characters", () => {
    const text = spokenText("word ".repeat(100));

    expect(text).toHaveLength(200);
    expect(text?.endsWith("word…")).toBe(true);
  });

  it("reads Markdown made to stall a pattern at once", () => {
    const hostile = [
      `${"-".repeat(10_000)}x`,
      // Within the part that is read.
      `${"-".repeat(1_990)}x`,
      "[".repeat(32_000),
      "<".repeat(32_000),
      `![${"[".repeat(32_000)}`,
      `a${"_".repeat(32_000)}b`,
      `[a](${"x".repeat(32_000)}`,
    ];
    for (const markdown of hostile) {
      const started = performance.now();
      spokenText(markdown);
      expect(performance.now() - started).toBeLessThan(100);
    }
    // The start is still read.
    expect(spokenText(`Hello ${"-".repeat(10_000)}`)).toMatch(/^Hello -+…$/);
  });
});
