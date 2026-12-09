import { isModelReply } from "../hermes/model-reply";
import {
  type HermesRecord,
  toProgressEvent,
} from "../hermes/parse-stream-json";
import type { QuestionInput, TranscriptDraft } from "../kaneo/client";
import type { Redact } from "../redact";
import { parseNeedsInput } from "../ship/parse-needs-input";
import { parseTestResults } from "../ship/parse-test-results";
import { splitMessage } from "./split-message";

const FAILED_OUTPUT_LINES = 8;
const FAILED_OUTPUT_CHARS = 1000;
// Of what the model streamed in a call, the end is kept: the reply is near it.
const STREAMED_TAIL = 200_000;
// What the gateway answers for a tool its shutdown stopped.
const INTERRUPTED_TOOL = "[Command interrupted]";
const NO_TEST_CASES = new Set<string>();

type Result = Extract<HermesRecord, { type: "result" }>;

export type CallEnd = {
  drafts: TranscriptDraft[];
  // From a trailing needs_input block, as the fail request takes them.
  questions: QuestionInput[];
};

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
// Compares texts the stream may have lost whitespace of.
const squash = (text: string) => text.replace(/\s+/g, "");

/**
 * Turns one Hermes call's stream-json records into thread entries: his
 * messages, a line per tool call, and the start of a failed tool's output.
 * Text is held until the next tool record or the end of the call, so each
 * message is redacted whole, a secret split across records included, before
 * it is split into parts. The call's last message comes from its result,
 * which is whole: the stream misses deltas of whitespace alone. Test case
 * results stay out of the thread, since not everyone who reads the task may
 * read its test cases.
 */
export function createTranscriptAssembler(redact: Redact) {
  let text = "";
  let streamed = "";
  // The last message written in this call, before it was cut into parts.
  let written = "";
  let result: Result | null = null;
  let stopping = false;
  // The lines of calls whose result hasn't come, per tool.
  const calls = new Map<string, string[]>();

  const message = (body: string): TranscriptDraft[] => {
    const shown = parseTestResults(body, NO_TEST_CASES).text;
    if (shown) written = body;
    return splitMessage(shown)
      .filter((part) => part.trim())
      .map((part, index) =>
        index
          ? { kind: "hermes", body: part, continued: true }
          : { kind: "hermes", body: part },
      );
  };
  const takeText = () => {
    const whole = redact(text);
    text = "";
    return whole;
  };

  return {
    /** The entries a record completes, oldest first. */
    push(record: HermesRecord): TranscriptDraft[] {
      if (record.type === "result") result = record;
      if (record.type === "text") {
        text += record.text;
        streamed += record.text;
        if (streamed.length > 2 * STREAMED_TAIL)
          streamed = streamed.slice(-STREAMED_TAIL);
        return [];
      }
      if (record.type !== "tool_use" && record.type !== "tool_result")
        return [];
      const drafts = message(takeText().trim());
      if (record.type === "tool_use") {
        const line = toProgressEvent(record, redact)?.message ?? null;
        calls.set(record.name, [
          ...(calls.get(record.name) ?? []),
          line ?? record.name,
        ]);
        const body = line && oneLine(redact(line));
        if (body) drafts.push({ kind: "tool", body });
      } else if (
        record.is_error &&
        !(stopping && record.output?.includes(INTERRUPTED_TOOL))
      ) {
        const call = calls.get(record.name)?.shift() ?? record.name;
        const output = redact(record.output ?? "")
          .trim()
          .split("\n")
          .slice(0, FAILED_OUTPUT_LINES)
          .map((line) => line.trimEnd())
          .join("\n")
          .slice(0, FAILED_OUTPUT_CHARS)
          .trimEnd();
        const head = oneLine(redact(call));
        drafts.push({
          kind: "tool_failed",
          body: output ? `${head}\n${output}` : head,
        });
      } else calls.get(record.name)?.shift();
      return drafts;
    },

    /**
     * The runner is interrupting this call: the tool it stops then answers
     * "[Command interrupted]", which is no failure.
     */
    stopping() {
      stopping = true;
    },

    /**
     * Ends a call. One the runner stopped (to deliver messages, or because
     * the run is stopping) keeps what Hermes said and adds nothing else.
     * Otherwise a trailing needs_input block becomes a system entry with its
     * questions, and an ending without the model's reply becomes no_reply.
     */
    end(options: { interrupted: boolean }): CallEnd {
      const tail = takeText().trim();
      const final = result;
      const reply =
        final && isModelReply(final.text.trim(), streamed)
          ? redact(final.text).trim()
          : null;
      const before = written;
      calls.clear();
      streamed = "";
      written = "";
      result = null;
      stopping = false;
      if (options.interrupted) return { drafts: message(tail), questions: [] };
      const { summary, questions } = parseNeedsInput(reply ?? tail);
      // The model may have streamed its reply before a later tool call, so
      // it is written already.
      const repeated =
        reply !== null && !tail && squash(before) === squash(reply);
      const drafts = repeated ? [] : message(summary);
      if (questions.length)
        drafts.push({
          kind: "system",
          body: "",
          system: {
            code: "needs_input",
            questions: questions.map(({ text, options }) => ({
              text,
              options,
            })),
          },
        });
      // Without the model's reply: a result that holds Hermes's own notice
      // instead, or no text after the last tool call.
      else if (reply === null && (final !== null || !drafts.length))
        drafts.push({ kind: "system", body: "", system: { code: "no_reply" } });
      return { drafts, questions };
    },
  };
}

export type TranscriptAssembler = ReturnType<typeof createTranscriptAssembler>;
