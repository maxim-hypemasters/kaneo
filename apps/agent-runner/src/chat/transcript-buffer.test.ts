import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { KaneoError, type TranscriptEntry } from "../kaneo/client";
import { createTranscriptBuffer } from "./transcript-buffer";

afterEach(() => vi.useRealTimers());

function buffer(
  reply: (call: number) => Promise<{ capped: boolean }> = async () => ({
    capped: false,
  }),
) {
  const sent: TranscriptEntry[][] = [];
  const log = vi.fn();
  const transcript = createTranscriptBuffer(
    async (entries) => {
      sent.push(entries);
      return reply(sent.length);
    },
    { redact: (text) => text.replaceAll("secret", "[redacted]"), log },
  );
  return { transcript, sent, log };
}

const tool = (body: string) => ({ kind: "tool" as const, body });
const seqs = (batches: TranscriptEntry[][]) =>
  batches.map((batch) => batch.map((entry) => entry.seq));

describe("createTranscriptBuffer", () => {
  it("numbers entries from 0 and posts them together after a moment", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer();
    transcript.push(
      { kind: "hermes", body: "Looking at the secret form." },
      tool("read_file: a.ts"),
    );
    transcript.push(tool("   "), {
      kind: "system",
      system: { code: "no_reply" },
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual([
      [
        { seq: 0, kind: "hermes", body: "Looking at the [redacted] form." },
        { seq: 1, kind: "tool", body: "read_file: a.ts" },
        { seq: 2, kind: "system", body: "", system: { code: "no_reply" } },
      ],
    ]);
  });

  it("cuts bodies to HypeHub's limits", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer();
    transcript.push(
      { kind: "hermes", body: "x".repeat(9000) },
      tool("y".repeat(3000)),
      { kind: "system", body: "z".repeat(3000), system: { code: "step" } },
    );
    await transcript.flush();
    expect(sent[0]!.map((entry) => entry.body?.length)).toEqual([
      8000, 2000, 2000,
    ]);
  });

  it("flushes at once, in order, in batches of at most 100", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer();
    expect(await transcript.flush()).toBeUndefined();
    for (let index = 0; index < 250; index++)
      transcript.push(tool(`t${index}`));
    let flushed = false;
    void transcript.flush().then(() => {
      flushed = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(flushed).toBe(true);
    expect(sent.map((batch) => batch.length)).toEqual([100, 100, 50]);
    expect(seqs(sent).flat()).toEqual(
      Array.from({ length: 250 }, (_, index) => index),
    );
  });

  it("sends what arrives during a post in the next one", async () => {
    vi.useFakeTimers();
    let release = () => {};
    const { transcript, sent } = buffer((call) =>
      call === 1
        ? new Promise((resolve) => {
            release = () => resolve({ capped: false });
          })
        : Promise.resolve({ capped: false }),
    );
    transcript.push(tool("a"));
    await vi.advanceTimersByTimeAsync(1000);
    transcript.push(tool("b"), tool("c"));
    release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(seqs(sent)).toEqual([[0], [1, 2]]);
  });

  it("retries a failed post with backoff, dropping and reordering nothing", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer(async (call) => {
      if (call === 1) throw new TypeError("fetch failed");
      if (call === 2) throw new KaneoError(503, "{}");
      return { capped: false };
    });
    transcript.push(tool("a"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(seqs(sent)).toEqual([[0]]);
    transcript.push(tool("b"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(seqs(sent)).toEqual([[0], [0, 1]]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(seqs(sent)).toEqual([[0], [0, 1], [0, 1]]);
    expect(await transcript.flush()).toBeUndefined();
    expect(transcript.stopped()).toBe(false);
  });

  it("retries at once when flushed during a backoff", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer(async (call) => {
      if (call === 1) throw new TypeError("fetch failed");
      return { capped: false };
    });
    transcript.push(tool("a"));
    await vi.advanceTimersByTimeAsync(1000);
    const flushed = transcript.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    await flushed;
  });

  it("stops for good when HypeHub refuses the attempt", async () => {
    vi.useFakeTimers();
    for (const status of [401, 404, 409, 400]) {
      const { transcript, sent, log } = buffer(async () => {
        throw new KaneoError(status, "{}");
      });
      transcript.push(tool("a"));
      await transcript.flush();
      expect(transcript.stopped()).toBe(true);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(`HypeHub answered ${status}`),
      );
      transcript.push(tool("b"));
      await transcript.flush();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sent).toHaveLength(1);
    }
  });

  it("posts only the phase lines once the run reached its thread limit", async () => {
    vi.useFakeTimers();
    let release = () => {};
    const { transcript, sent } = buffer((call) =>
      call === 1
        ? new Promise((resolve) => {
            release = () => resolve({ capped: true });
          })
        : Promise.resolve({ capped: true }),
    );
    const line = (code: "finishing" | "resumed" | "no_reply") => ({
      kind: "system" as const,
      system: { code },
    });
    transcript.push(tool("a"));
    await vi.advanceTimersByTimeAsync(1000);
    // Queued while the capped post was on its way.
    transcript.push(tool("b"), line("resumed"));
    release();
    await transcript.flush();
    transcript.push(
      { kind: "hermes", body: "More." },
      line("no_reply"),
      {
        kind: "system",
        system: { code: "waiting_reply", until: "2026-12-07T12:10:00.000Z" },
      },
      line("finishing"),
    );
    await transcript.flush();
    expect(sent).toEqual([
      [{ seq: 0, kind: "tool", body: "a" }],
      [{ seq: 2, kind: "system", body: "", system: { code: "resumed" } }],
      [
        {
          seq: 3,
          kind: "system",
          body: "",
          system: { code: "waiting_reply", until: "2026-12-07T12:10:00.000Z" },
        },
        { seq: 4, kind: "system", body: "", system: { code: "finishing" } },
      ],
    ]);
    expect(transcript.stopped()).toBe(false);
  });

  it("ends a waiting flush on stop, as when the claim is lost", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer(async () => {
      throw new TypeError("fetch failed");
    });
    transcript.push(tool("a"));
    let flushed = false;
    void transcript.flush().then(() => {
      flushed = true;
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(flushed).toBe(false);
    transcript.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(flushed).toBe(true);
    const attempts = sent.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(attempts);
  });

  it("drops NUL characters, which HypeHub can't store, before redacting", async () => {
    vi.useFakeTimers();
    const { transcript, sent } = buffer(async (call) => {
      const batch = sent[call - 1]!;
      if (JSON.stringify(batch).includes("\\u0000"))
        throw new KaneoError(500, "invalid byte sequence 0x00");
      return { capped: false };
    });
    transcript.push(
      { kind: "tool_failed", body: "terminal: cat build.bin\nPK\u0000\u0003" },
      { kind: "hermes", body: "The sec\u0000ret is out." },
      {
        kind: "system",
        body: "",
        system: {
          code: "needs_input",
          questions: [{ text: "Keep\u0000 it?", options: ["Y\u0000es"] }],
        },
      },
    );
    await transcript.flush();
    expect(sent).toEqual([
      [
        {
          seq: 0,
          kind: "tool_failed",
          body: "terminal: cat build.bin\nPK\u0003",
        },
        { seq: 1, kind: "hermes", body: "The [redacted] is out." },
        {
          seq: 2,
          kind: "system",
          body: "",
          system: {
            code: "needs_input",
            questions: [{ text: "Keep it?", options: ["Yes"] }],
          },
        },
      ],
    ]);
  });

  it("ends a flush given a longest wait then, the entries still on their way", async () => {
    vi.useFakeTimers();
    // Posts fail at 0, 1, 3, 7, 15 and 31 s, and go through at 61 s.
    const { transcript, sent } = buffer(async (call) => {
      if (call < 7) throw new KaneoError(500, "{}");
      return { capped: false };
    });
    transcript.push(tool("a"));
    let flushed = false;
    void transcript.flush(30_000).then(() => {
      flushed = true;
    });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(flushed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(flushed).toBe(true);
    expect(transcript.stopped()).toBe(false);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sent).toHaveLength(7);
    expect(seqs(sent).at(-1)).toEqual([0]);
  });

  it("gives up after 5 minutes of failures", async () => {
    vi.useFakeTimers();
    const { transcript, log } = buffer(async () => {
      throw new KaneoError(502, "Bad gateway");
    });
    transcript.push(tool("a"));
    let flushed = false;
    void transcript.flush().then(() => {
      flushed = true;
    });
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(flushed).toBe(false);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(flushed).toBe(true);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("posting failed for 5 minutes"),
    );
  });
});
