import { describe, expect, it } from "vite-plus/test";
import type { HermesRecord } from "../hermes/parse-stream-json";
import { createRedactor } from "../redact";
import { createTranscriptAssembler } from "./transcript-assembler";

const TOKEN = "ghp_abcdefghijklmnopqrstuvwxyz0123";

function assembler() {
  return createTranscriptAssembler(createRedactor(["hunter2-secret"]));
}

const feed = (
  assembled: ReturnType<typeof assembler>,
  records: HermesRecord[],
) => records.flatMap((record) => assembled.push(record));

describe("createTranscriptAssembler", () => {
  it("joins Hermes's text until a tool call, then writes the call's line", () => {
    const assembled = assembler();
    expect(
      feed(assembled, [
        { type: "system", subtype: "init" },
        { type: "text", text: "Let me " },
        { type: "text", text: "look at the form." },
      ]),
    ).toEqual([]);
    expect(
      assembled.push({
        type: "tool_use",
        name: "read_file",
        input: { path: "src/login.tsx" },
      }),
    ).toEqual([
      { kind: "hermes", body: "Let me look at the form." },
      { kind: "tool", body: "read_file: src/login.tsx" },
    ]);
    expect(
      assembled.push({ type: "tool_result", name: "read_file", output: "ok" }),
    ).toEqual([]);
    expect(
      assembled.push({ type: "tool_use", name: "todo_list", input: {} }),
    ).toEqual([]);
  });

  it("redacts a whole message, also a secret split across records", () => {
    const assembled = assembler();
    feed(assembled, [
      { type: "text", text: `The token is ${TOKEN.slice(0, 12)}` },
      { type: "text", text: `${TOKEN.slice(12)} and hunter2-` },
      { type: "text", text: "secret is the password." },
    ]);
    expect(assembled.end({ interrupted: false }).drafts).toEqual([
      {
        kind: "hermes",
        body: "The token is [redacted] and [redacted] is the password.",
      },
    ]);
  });

  it("redacts tool lines", () => {
    expect(
      assembler().push({
        type: "tool_use",
        name: "terminal",
        input: { command: `GH_TOKEN=${TOKEN}   gh pr list` },
      }),
    ).toEqual([
      { kind: "tool", body: "terminal: GH_TOKEN=[redacted] gh pr list" },
    ]);
  });

  it("splits a long message into continued parts", () => {
    const paragraph = "A paragraph about the change, long enough. ".repeat(40);
    const text = Array.from({ length: 5 }, () => paragraph.trim()).join("\n\n");
    const assembled = assembler();
    assembled.push({ type: "text", text: `\n${text}\n` });
    const { drafts } = assembled.end({ interrupted: false });
    expect(drafts.length).toBeGreaterThan(1);
    expect(
      drafts.map((draft) => draft.kind === "hermes" && draft.continued),
    ).toEqual([undefined, ...drafts.slice(1).map(() => true)]);
    expect(drafts.map((draft) => draft.body).join("")).toBe(text);
  });

  it("writes a failed tool's call and the start of its output, redacted", () => {
    const assembled = assembler();
    assembled.push({
      type: "tool_use",
      name: "terminal",
      input: { command: "pnpm test" },
    });
    const output = [
      "",
      `Error: 2 tests failed with ${TOKEN}`,
      ...Array.from({ length: 12 }, (_, index) => `  at line ${index}   `),
    ].join("\n");
    expect(
      assembled.push({
        type: "tool_result",
        name: "terminal",
        output,
        is_error: true,
      }),
    ).toEqual([
      {
        kind: "tool_failed",
        body: [
          "terminal: pnpm test",
          "Error: 2 tests failed with [redacted]",
          ...Array.from({ length: 7 }, (_, index) => `  at line ${index}`),
        ].join("\n"),
      },
    ]);
  });

  it("keeps a failed tool's output to 1000 characters, and its call alone without output", () => {
    const assembled = assembler();
    assembled.push({
      type: "tool_use",
      name: "terminal",
      input: { command: "a" },
    });
    assembled.push({
      type: "tool_use",
      name: "terminal",
      input: { command: "b" },
    });
    const [first] = assembled.push({
      type: "tool_result",
      name: "terminal",
      output: "x".repeat(5000),
      is_error: true,
    });
    expect(first?.body).toBe(`terminal: a\n${"x".repeat(1000)}`);
    expect(
      assembled.push({ type: "tool_result", name: "terminal", is_error: true }),
    ).toEqual([{ kind: "tool_failed", body: "terminal: b" }]);
    expect(
      assembled.push({ type: "tool_result", name: "patch", is_error: true }),
    ).toEqual([{ kind: "tool_failed", body: "patch" }]);
  });

  it("turns a trailing needs_input block into a system entry with its questions", () => {
    const assembled = assembler();
    feed(assembled, [
      { type: "tool_use", name: "search_files", input: { pattern: "login" } },
      { type: "tool_result", name: "search_files", output: "2 files" },
      { type: "text", text: "I found two login forms.\n```json\n" },
      {
        type: "text",
        text: '{"needs_input": [{"text": "Which form?", "options": ["Both", "Modal"], "blocking": true}]}\n```',
      },
    ]);
    expect(assembled.end({ interrupted: false })).toEqual({
      drafts: [
        { kind: "hermes", body: "I found two login forms." },
        {
          kind: "system",
          body: "",
          system: {
            code: "needs_input",
            questions: [{ text: "Which form?", options: ["Both", "Modal"] }],
          },
        },
      ],
      questions: [
        { text: "Which form?", options: ["Both", "Modal"], blocking: true },
      ],
    });
  });

  it("writes no_reply when a call ends without text after its last tool call", () => {
    const assembled = assembler();
    feed(assembled, [
      { type: "text", text: "Let me check." },
      { type: "tool_use", name: "read_file", input: { path: "a.ts" } },
      { type: "tool_result", name: "read_file", output: "ok" },
      { type: "text", text: "  \n" },
      { type: "result", exit_code: 1, text: "" },
    ]);
    expect(assembled.end({ interrupted: false })).toEqual({
      drafts: [{ kind: "system", body: "", system: { code: "no_reply" } }],
      questions: [],
    });
    expect(assembler().end({ interrupted: false }).drafts).toEqual([
      { kind: "system", body: "", system: { code: "no_reply" } },
    ]);
  });

  it("keeps what an interrupted call said and adds nothing else", () => {
    const assembled = assembler();
    assembled.push({ type: "text", text: "Half a thou" });
    expect(assembled.end({ interrupted: true })).toEqual({
      drafts: [{ kind: "hermes", body: "Half a thou" }],
      questions: [],
    });
    expect(assembled.end({ interrupted: true })).toEqual({
      drafts: [],
      questions: [],
    });
  });

  it("takes the call's last message from its result, which keeps the whitespace the stream lost", () => {
    const assembled = assembler();
    feed(assembled, [
      { type: "tool_use", name: "terminal", input: { command: "sleep 1" } },
      { type: "tool_result", name: "terminal", output: "ok" },
      { type: "text", text: "slept-ok" },
      { type: "text", text: "DONE" },
      { type: "result", exit_code: 0, text: "slept-ok\nDONE" },
    ]);
    expect(assembled.end({ interrupted: false }).drafts).toEqual([
      { kind: "hermes", body: "slept-ok\nDONE" },
    ]);
  });

  it("writes a reply streamed before a later tool call once", () => {
    const assembled = assembler();
    const reply = "## HUB-7\n\nThe form submits again.";
    expect(
      feed(assembled, [
        { type: "text", text: "## HUB-7The form submits again." },
        { type: "tool_use", name: "todo_list", input: {} },
        { type: "tool_result", name: "todo_list", output: "ok" },
        { type: "result", exit_code: 0, text: reply },
      ]),
    ).toEqual([{ kind: "hermes", body: "## HUB-7The form submits again." }]);
    expect(assembled.end({ interrupted: false }).drafts).toEqual([]);
  });

  it("writes no_reply after what was streamed when the result holds Hermes's notice instead of a reply", () => {
    const assembled = assembler();
    feed(assembled, [
      { type: "text", text: "Now i18n, store test" },
      {
        type: "result",
        exit_code: 0,
        text: "Now i18n, store test\n\n⚠️ No reply: the stream stopped early.",
      },
    ]);
    expect(assembled.end({ interrupted: false }).drafts).toEqual([
      { kind: "hermes", body: "Now i18n, store test" },
      { kind: "system", body: "", system: { code: "no_reply" } },
    ]);
  });

  it("counts no tool as failed that the runner's own interrupt stopped", () => {
    const interrupted = {
      type: "tool_result" as const,
      name: "terminal",
      output:
        '{"output": "[Command interrupted]", "exit_code": 130, "error": null}',
      is_error: true,
    };
    const call = {
      type: "tool_use" as const,
      name: "terminal",
      input: { command: "sleep 60" },
    };
    const ours = assembler();
    ours.push(call);
    ours.stopping();
    expect(ours.push(interrupted)).toEqual([]);
    expect(ours.end({ interrupted: true }).drafts).toEqual([]);
    // Interrupted by anything else, it failed.
    const theirs = assembler();
    theirs.push(call);
    expect(theirs.push(interrupted)).toEqual([
      {
        kind: "tool_failed",
        body: `terminal: sleep 60\n${interrupted.output}`,
      },
    ]);
  });

  it("keeps test case results out of the thread", () => {
    const assembled = assembler();
    const reply =
      'Fixed the form.\n\n```kaneo-test-results\n{"test_results": [{"id": "tc1", "rounds": []}]}\n```';
    feed(assembled, [
      { type: "text", text: reply },
      { type: "result", exit_code: 0, text: reply },
    ]);
    expect(assembled.end({ interrupted: false }).drafts).toEqual([
      { kind: "hermes", body: "Fixed the form." },
    ]);
  });

  it("keeps a results block an interrupt cut off out of the thread", () => {
    const assembled = assembler();
    feed(assembled, [
      {
        type: "text",
        text: 'Fixed the form.\n\n```kaneo-test-results\n{"test_results": [{"id": "tc1", "rounds": [{"status": "passed", "summary": "Open /login as admin@',
      },
    ]);
    expect(assembled.end({ interrupted: true }).drafts).toEqual([
      { kind: "hermes", body: "Fixed the form." },
    ]);
  });

  it("starts the next call afresh", () => {
    const assembled = assembler();
    assembled.push({
      type: "tool_use",
      name: "terminal",
      input: { command: "a" },
    });
    assembled.end({ interrupted: true });
    expect(
      assembled.push({ type: "tool_result", name: "terminal", is_error: true }),
    ).toEqual([{ kind: "tool_failed", body: "terminal" }]);
  });
});
