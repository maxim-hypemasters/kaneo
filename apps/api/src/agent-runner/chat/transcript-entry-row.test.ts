import { describe, expect, it } from "vite-plus/test";
import { transcriptEntryRow } from "./transcript-entry-row";

describe("transcriptEntryRow", () => {
  it("keeps a system line's code and details", () => {
    expect(
      transcriptEntryRow({
        seq: 3,
        kind: "system",
        body: "",
        system: { code: "interrupted", messages: 2 },
      }),
    ).toEqual({
      seq: 3,
      kind: "system",
      body: "",
      code: "interrupted",
      data: { code: "interrupted", messages: 2 },
    });
  });

  it("marks a Hermes part that continues the previous one", () => {
    expect(
      transcriptEntryRow({
        seq: 4,
        kind: "hermes",
        body: "…and the rest.",
        continued: true,
      }),
    ).toMatchObject({ code: null, data: { continued: true } });
    expect(
      transcriptEntryRow({ seq: 5, kind: "hermes", body: "Done." }),
    ).toMatchObject({ code: null, data: null });
  });

  it("stores a tool line as it came", () => {
    expect(
      transcriptEntryRow({ seq: 6, kind: "tool_failed", body: "$ pnpm test" }),
    ).toEqual({
      seq: 6,
      kind: "tool_failed",
      body: "$ pnpm test",
      code: null,
      data: null,
    });
  });
});
