import { describe, expect, it } from "vite-plus/test";
import {
  CHAT_SEED_ENTRY_MAX_CHARS,
  CHAT_SEED_MAX_CHARS,
} from "../../agent/constants";
import { buildChatSeed, type SeedEntry } from "./build-chat-seed";

const person = (body: string, author: string | null = "Mo"): SeedEntry => ({
  kind: "person",
  body,
  data: null,
  author,
});
const hermes = (body: string): SeedEntry => ({
  kind: "hermes",
  body,
  data: null,
  author: null,
});

describe("buildChatSeed", () => {
  it("returns people's, Hermes's and system lines oldest first, without tool lines", () => {
    expect(
      buildChatSeed([
        hermes("It is in src/login.ts."),
        { kind: "tool", body: "Read src/login.ts", data: null, author: null },
        {
          kind: "tool_failed",
          body: "$ cat missing\nNo such file",
          data: null,
          author: null,
        },
        {
          kind: "system",
          body: "",
          data: { code: "run_started", kind: "ask", followUp: false },
          author: null,
        },
        person("Where is the login form?"),
        person("Anyone?", null),
      ]),
    ).toEqual([
      { role: "person", author: null, text: "Anyone?" },
      { role: "person", author: "Mo", text: "Where is the login form?" },
      { role: "system", author: null, text: "Hermes started answering" },
      { role: "hermes", author: null, text: "It is in src/login.ts." },
    ]);
  });

  it("cuts each line short", () => {
    const [line] = buildChatSeed([hermes("x".repeat(5000))]);
    expect(line!.text).toHaveLength(CHAT_SEED_ENTRY_MAX_CHARS);
    expect(line!.text.endsWith("…")).toBe(true);
  });

  it("keeps the newest lines that fit", () => {
    const lines = Array.from({ length: 20 }, (_, index) =>
      hermes(`${index}`.padEnd(CHAT_SEED_ENTRY_MAX_CHARS, ".")),
    );
    const seed = buildChatSeed(lines);
    const fit = Math.floor(CHAT_SEED_MAX_CHARS / CHAT_SEED_ENTRY_MAX_CHARS);
    expect(seed).toHaveLength(fit);
    expect(seed.at(-1)!.text.startsWith("0")).toBe(true);
    expect(seed[0]!.text.startsWith(`${fit - 1}`)).toBe(true);
  });
});
