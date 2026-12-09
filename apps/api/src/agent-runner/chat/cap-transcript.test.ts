import { describe, expect, it } from "vite-plus/test";
import {
  CHAT_CHARS_PER_RUN,
  CHAT_ENTRIES_PER_RUN,
} from "../../agent/constants";
import type { TranscriptEntry } from "../schema";
import { capTranscript } from "./cap-transcript";

const tool = (seq: number, body = "Read src/app.ts"): TranscriptEntry => ({
  seq,
  kind: "tool",
  body,
});

const seqs = (entries: TranscriptEntry[]) => entries.map((entry) => entry.seq);

describe("capTranscript", () => {
  it("writes new entries in order, once each", () => {
    const result = capTranscript({
      used: { entries: 0, chars: 0 },
      recorded: new Set([1]),
      entries: [tool(0), tool(1), tool(2), tool(2), tool(3)],
    });
    expect(seqs(result.write)).toEqual([0, 2, 3]);
    expect(result).toMatchObject({ capped: false, truncate: false });
  });

  it("records the entry that reaches the entry limit, then truncates once", () => {
    const result = capTranscript({
      used: { entries: CHAT_ENTRIES_PER_RUN - 2, chars: 0 },
      recorded: new Set(),
      entries: [tool(0), tool(1), tool(2), tool(3)],
    });
    expect(seqs(result.write)).toEqual([0, 1]);
    expect(result).toMatchObject({ capped: true, truncate: true });
  });

  it("records the entry that reaches the character limit, then truncates", () => {
    const result = capTranscript({
      used: { entries: 10, chars: CHAT_CHARS_PER_RUN - 5 },
      recorded: new Set(),
      entries: [tool(0, "a".repeat(20)), tool(1, "b")],
    });
    expect(seqs(result.write)).toEqual([0]);
    expect(result).toMatchObject({ capped: true, truncate: true });
  });

  it("writes nothing more for a full run and does not truncate again", () => {
    const result = capTranscript({
      used: { entries: CHAT_ENTRIES_PER_RUN, chars: 0 },
      recorded: new Set(),
      entries: [tool(7, "x")],
    });
    expect(result).toEqual({ write: [], capped: true, truncate: false });
  });

  it("skips a retried batch that already filled the run", () => {
    const result = capTranscript({
      used: { entries: CHAT_ENTRIES_PER_RUN, chars: 0 },
      recorded: new Set([4, 5]),
      entries: [tool(4), tool(5)],
    });
    expect(result).toEqual({ write: [], capped: true, truncate: false });
  });
});
