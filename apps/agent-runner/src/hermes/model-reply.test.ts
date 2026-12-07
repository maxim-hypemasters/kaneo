import { describe, expect, it } from "vite-plus/test";
import { isModelReply, noReplyExplanation } from "./model-reply";

const ANSWER =
  "## HYP-2: Gantt bar tooltip shows the task or bug name\n\nThe bar's title is now the task name.";

describe("isModelReply", () => {
  it("takes a reply the model streamed after its last tool round", () => {
    expect(isModelReply(ANSWER, `\n\n${ANSWER}`)).toBe(true);
  });

  it("takes a reply streamed before more of the session", () => {
    // Followed by a todo_list round.
    expect(isModelReply(ANSWER, `Now the tests.${ANSWER}`)).toBe(true);
    // Restated in a later reply.
    expect(
      isModelReply(
        "The commit went through.\n\n## Summary",
        `## Summary\n\nDone.\n\nThe commit went through.\n\n## Summary`,
      ),
    ).toBe(true);
    // Repainted whole after a replay gap.
    expect(
      isModelReply(ANSWER, `Let me commit.\n[output resumed]\n${ANSWER}`),
    ).toBe(true);
  });

  it("takes a reply Hermes added a footer to", () => {
    expect(
      isModelReply(
        `${ANSWER}\n\n⚠️ File-mutation verifier: 1 file edit(s) FAILED this turn`,
        ANSWER,
      ),
    ).toBe(true);
  });

  it("refuses Hermes's own endings", () => {
    const streamed = "Now i18n, store test, and route wiring.";
    for (const text of [
      "",
      "  \n",
      "(empty)",
      "(empty)\n\n⚠️ File-mutation verifier: 1 file edit(s) FAILED this turn",
      "⚠️ No reply: the model returned no content after all retries.",
      "Now i18n, store test\n\n⚠️ No reply: the stream stopped early and only a partial response was recovered.",
      "No reply: the turn stopped while a tool result was still pending. Send `continue` to let the model summarize.",
    ])
      expect(isModelReply(text, streamed)).toBe(false);
  });

  it("refuses a reply the model never streamed", () => {
    expect(isModelReply(ANSWER, "")).toBe(false);
    expect(isModelReply(ANSWER, "Now the tests.")).toBe(false);
  });
});

describe("noReplyExplanation", () => {
  it("reads Hermes's explanation, alone or after a fragment", () => {
    expect(noReplyExplanation("⚠️ No reply: the model gave up.")).toBe(
      "the model gave up.",
    );
    expect(
      noReplyExplanation("Now i18n\n\n⚠️ No reply: the stream stopped early."),
    ).toBe("the stream stopped early.");
  });

  it("ignores the wording inside a reply", () => {
    expect(
      noReplyExplanation('Added NO_REPLY = "⚠️ No reply: " to run-hermes.ts.'),
    ).toBeNull();
  });
});
