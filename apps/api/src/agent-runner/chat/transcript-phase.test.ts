import { describe, expect, it } from "vite-plus/test";
import type { TranscriptEntry } from "../schema";
import { transcriptPhase } from "./transcript-phase";

let seq = 0;
const line = (system: Extract<TranscriptEntry, { kind: "system" }>["system"]) =>
  ({ seq: seq++, kind: "system", body: "", system }) as TranscriptEntry;

describe("transcriptPhase", () => {
  it("leaves the phase alone without a phase line", () => {
    expect(
      transcriptPhase([
        { seq: seq++, kind: "hermes", body: "Looking at the form." },
        line({ code: "step" }),
        line({ code: "interrupted", messages: 2 }),
        line({ code: "no_reply" }),
      ]),
    ).toBeUndefined();
  });

  it("follows the last phase line of the batch", () => {
    const until = "2026-12-07T12:00:00.000Z";
    expect(transcriptPhase([line({ code: "waiting_reply", until })])).toBe(
      "waiting_reply",
    );
    expect(
      transcriptPhase([
        line({ code: "waiting_reply", until }),
        line({ code: "resumed" }),
      ]),
    ).toBeNull();
    expect(
      transcriptPhase([
        line({ code: "resumed" }),
        line({ code: "finishing" }),
        line({ code: "step" }),
      ]),
    ).toBe("finishing");
  });
});
