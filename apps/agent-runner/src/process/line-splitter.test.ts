import { describe, expect, it } from "vite-plus/test";
import { lineSplitter } from "./line-splitter";

describe("lineSplitter", () => {
  it("hands on lines split across chunks, and the rest at the end", () => {
    const lines: string[] = [];
    const splitter = lineSplitter((line) => lines.push(line));
    splitter.push("Sess");
    splitter.push("ion: s1\nfirst\nsec");
    splitter.push("ond\n\nlast");
    expect(lines).toEqual(["Session: s1", "first", "second", ""]);
    splitter.end();
    expect(lines.at(-1)).toBe("last");
  });

  it("keeps only the start of a line longer than the cap", () => {
    const lines: string[] = [];
    const splitter = lineSplitter((line) => lines.push(line), 10);
    for (let index = 0; index < 1000; index += 1) splitter.push("0123456789");
    splitter.push("tail\nnext");
    splitter.end();
    expect(lines).toEqual(["0123456789", "next"]);
  });

  it("ignores the stream without a listener", () => {
    const splitter = lineSplitter(undefined);
    splitter.push("a\nb");
    splitter.end();
  });
});
