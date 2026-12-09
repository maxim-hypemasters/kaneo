import { describe, expect, it } from "vite-plus/test";
import { buildChatItems } from "./build-chat-items";
import {
  failedToolEntry,
  hermesEntry,
  personEntry,
  systemEntry,
  toolEntry,
} from "./chat-fixtures";

const toolIds = (items: ReturnType<typeof buildChatItems>) =>
  items.flatMap((item) =>
    item.kind === "tools" ? [item.tools.map((tool) => tool.id)] : [],
  );

describe("buildChatItems", () => {
  it("joins the parts of a long Hermes message exactly", () => {
    const items = buildChatItems([
      hermesEntry(1, "First part, "),
      hermesEntry(2, "second part.\n\n", true),
      hermesEntry(3, "Third part.", true),
      hermesEntry(4, "Another message."),
    ]);

    expect(items).toEqual([
      {
        kind: "hermes",
        id: 3,
        body: "First part, second part.\n\nThird part.",
      },
      { kind: "hermes", id: 4, body: "Another message." },
    ]);
  });

  it("keeps a row's id when Show earlier adds entries to its start", () => {
    const rows = (entries: Parameters<typeof buildChatItems>[0]) =>
      buildChatItems(entries).map(({ kind, id }) => [kind, id]);

    // The page starts inside a tool group.
    const tools = [toolEntry(3), toolEntry(4), hermesEntry(5)];
    expect(rows(tools)).toEqual([
      ["tools", 4],
      ["hermes", 5],
    ]);
    expect(rows([hermesEntry(1), toolEntry(2), ...tools])).toEqual([
      ["hermes", 1],
      ["tools", 4],
      ["hermes", 5],
    ]);

    // The page starts inside a message split in parts.
    const parts = [hermesEntry(3, "the rest.", true), toolEntry(4)];
    expect(rows(parts)).toEqual([
      ["hermes", 3],
      ["tools", 4],
    ]);
    expect(rows([hermesEntry(2, "The start, "), ...parts])).toEqual([
      ["hermes", 3],
      ["tools", 4],
    ]);
  });

  it("starts a message with a part whose start is not loaded", () => {
    const items = buildChatItems([
      toolEntry(1),
      hermesEntry(2, "…the rest.", true),
    ]);

    expect(items[1]).toEqual({ kind: "hermes", id: 2, body: "…the rest." });
  });

  it("groups consecutive tool calls and marks only the newest group", () => {
    const items = buildChatItems([
      toolEntry(1),
      toolEntry(2),
      hermesEntry(3),
      toolEntry(4),
      failedToolEntry(5, "pnpm lint\nerror: unused variable"),
      personEntry(6, "Also add a test"),
    ]);

    expect(items.map((item) => item.kind)).toEqual([
      "tools",
      "hermes",
      "tools",
      "person",
    ]);
    expect(toolIds(items)).toEqual([
      [1, 2],
      [4, 5],
    ]);
    expect(
      items.flatMap((item) => (item.kind === "tools" ? [item.latest] : [])),
    ).toEqual([false, true]);
  });

  it("shows a failed call once, in place of the line its start wrote", () => {
    const items = buildChatItems([
      toolEntry(1, "pnpm test"),
      toolEntry(2, "read src/export.ts"),
      failedToolEntry(3, "pnpm test\nError: 2 tests failed"),
    ]);

    expect(toolIds(items)).toEqual([[2, 3]]);
  });

  it("matches each failure to its own start, nearest first", () => {
    const items = buildChatItems([
      toolEntry(1, "pnpm test"),
      failedToolEntry(2, "pnpm test\nfirst failure"),
      toolEntry(3, "pnpm test"),
      toolEntry(4, "pnpm test"),
      failedToolEntry(5, "pnpm test\nsecond failure"),
      failedToolEntry(6, "pnpm test\nthird failure"),
    ]);

    expect(toolIds(items)).toEqual([[2, 5, 6]]);
  });

  it("keeps a start whose failure belongs to another call or run", () => {
    const items = buildChatItems([
      toolEntry(1, "pnpm test"),
      { ...toolEntry(2, "pnpm lint"), runId: "run-2" },
      failedToolEntry(3, "pnpm lint\nerror"),
      failedToolEntry(4, "pnpm build\nerror"),
    ]);

    expect(toolIds(items)).toEqual([[1, 2, 3, 4]]);
  });

  it("counts a group after folding its failed starts", () => {
    const items = buildChatItems([
      toolEntry(1, "pnpm test"),
      failedToolEntry(2, "pnpm test\nError"),
      toolEntry(3),
      toolEntry(4),
      hermesEntry(5),
    ]);

    expect(toolIds(items)).toEqual([[2, 3, 4]]);
  });

  it("shows system lines and leaves out those without details", () => {
    const items = buildChatItems([
      systemEntry(1, { code: "finishing" }),
      { ...systemEntry(2, { code: "resumed" }), system: null },
      systemEntry(3, { code: "step" }, "Cloning acme/web"),
    ]);

    expect(items).toEqual([
      { kind: "system", id: 1, system: { code: "finishing" }, body: "" },
      {
        kind: "system",
        id: 3,
        system: { code: "step" },
        body: "Cloning acme/web",
      },
    ]);
  });
});
