import { describe, expect, it } from "vite-plus/test";
import {
  chatArgs,
  classifyResume,
  discardArgs,
  resumeArgs,
  type SessionFlags,
} from "./session-args";

const flags: SessionFlags = {
  cwd: "/work/runs/r1/repo",
  model: "anthropic/claude-sonnet-5.5",
  provider: "openrouter",
  toolsets: ["file", "terminal"],
  maxTurns: 200,
  yolo: true,
};

const CREATION = [
  "--source",
  "tool",
  "--in",
  "/work/runs/r1/repo",
  "-m",
  "anthropic/claude-sonnet-5.5",
  "--provider",
  "openrouter",
  "-t",
  "file,terminal",
  "--max-turns",
  "200",
  "--yolo",
];

describe("session args", () => {
  it("starts a session with the prompt on stdin and the creation flags", () => {
    expect(chatArgs(flags)).toEqual([
      "chat",
      "--query-file",
      "-",
      "--format",
      "stream-json",
      ...CREATION,
    ]);
    expect(chatArgs({ ...flags, yolo: false })).not.toContain("--yolo");
  });

  it("resumes with the identical flags, or with none", () => {
    expect(resumeArgs("local-abc", flags, "full")).toEqual([
      "chat",
      "--resume",
      "local-abc",
      "--query-file",
      "-",
      "--format",
      "stream-json",
      ...CREATION,
    ]);
    expect(resumeArgs("local-abc", flags, "minimal")).toEqual([
      "chat",
      "--resume",
      "local-abc",
      "--query-file",
      "-",
      "--format",
      "stream-json",
    ]);
  });

  it("discards a paused turn without asking", () => {
    expect(discardArgs("local-abc")).toEqual([
      "sessions",
      "discard",
      "local-abc",
      "--yes",
    ]);
  });

  it("tells what a resume's ending means", () => {
    const verdict = (exitCode: number, sessionId: string | null) =>
      classifyResume({ exitCode, sessionId });
    expect(verdict(0, "local-abc")).toBe("ok");
    // A turn that stopped at its limit, failed or was interrupted resumed fine.
    expect(verdict(1, "local-abc")).toBe("ok");
    expect(verdict(130, "local-abc")).toBe("ok");
    expect(verdict(3, "local-abc")).toBe("paused");
    expect(verdict(2, null)).toBe("flag_mismatch");
    // Not found, or a gateway that can't start: nothing attached.
    expect(verdict(1, null)).toBe("missing");
    expect(verdict(137, null)).toBe("missing");
  });
});
