import { describe, expect, it } from "vite-plus/test";
import { splitMessage } from "./split-message";

const sentence = (index: number) =>
  `Sentence ${String(index).padStart(3, "0")} says something useful about the change. `;
const prose = (length: number, seed = 0) => {
  let text = "";
  for (let index = seed; text.length < length; index++) text += sentence(index);
  return text.trim();
};
const lineOf = (length: number, index: number) =>
  `line ${index} `.padEnd(length, "x");

function expectValidParts(text: string, parts: string[], max = 8000) {
  expect(parts.join("")).toBe(text);
  for (const part of parts) {
    expect(part.length).toBeGreaterThan(0);
    expect(part.length).toBeLessThanOrEqual(max);
  }
}

describe("splitMessage", () => {
  it("keeps a message of up to 4000 characters whole", () => {
    expect(splitMessage("")).toEqual([]);
    expect(splitMessage("Fixed it.")).toEqual(["Fixed it."]);
    const text = "y".repeat(4000);
    expect(splitMessage(text)).toEqual([text]);
  });

  it("splits at paragraphs near 4000 characters", () => {
    const paragraphs = Array.from({ length: 10 }, (_, index) =>
      prose(900, index * 20),
    );
    const text = paragraphs.join("\n\n");
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    expect(parts.length).toBe(3);
    for (const part of parts.slice(0, -1)) {
      expect(part.endsWith("\n\n")).toBe(true);
      expect(part.length).toBeGreaterThan(2000);
      expect(part.length).toBeLessThanOrEqual(4000);
    }
  });

  it("splits at lines when a paragraph is too long", () => {
    const text = Array.from({ length: 30 }, (_, index) =>
      lineOf(300, index),
    ).join("\n");
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    for (const part of parts.slice(0, -1)) {
      expect(part.endsWith("\n")).toBe(true);
      expect(part.length).toBeLessThanOrEqual(4000);
    }
  });

  it("splits at sentences when there are no lines", () => {
    const text = prose(9000);
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    expect(parts.length).toBe(3);
    for (const part of parts.slice(0, -1)) expect(part).toMatch(/\. $/);
  });

  it("cuts where it must, never inside a surrogate pair", () => {
    expect(splitMessage("x".repeat(9000)).map((part) => part.length)).toEqual([
      4000, 4000, 1000,
    ]);
    const text = `a${"😀".repeat(3000)}`;
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    expect(parts[0]!.length).toBe(3999);
    for (const part of parts)
      expect(part).not.toMatch(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
      );
  });

  it("keeps a code block whole when its part still fits", () => {
    const code = Array.from({ length: 100 }, (_, index) =>
      lineOf(40, index),
    ).join("\n");
    const block = `\`\`\`ts\n${code}\n\`\`\`\n`;
    const text = `${prose(1500)}\n\n${block}\n${prose(3000, 50)}`;
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    expect(parts.some((part) => part.includes(block))).toBe(true);
    expect(parts[0]!.endsWith(block)).toBe(true);
  });

  it("starts a part at a code block that would not fit after the text before it", () => {
    const code = Array.from({ length: 180 }, (_, index) =>
      lineOf(40, index),
    ).join("\n");
    const block = `~~~\n${code}\n~~~\n`;
    const text = `${prose(1000)}\n\n${block}\n${prose(2000, 50)}`;
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    expect(parts[0]).toBe(`${prose(1000)}\n\n`);
    expect(parts[1]!.startsWith(block)).toBe(true);
  });

  it("splits a code block longer than a part at its lines", () => {
    const code = Array.from({ length: 400 }, (_, index) =>
      lineOf(40, index),
    ).join("\n");
    const text = `\`\`\`\n${code}\n\`\`\``;
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts.slice(0, -1)) {
      expect(part.endsWith("\n")).toBe(true);
      expect(part.length).toBeLessThanOrEqual(4000);
    }
  });

  it("treats an unclosed fence as a code block to the end", () => {
    const code = Array.from({ length: 300 }, (_, index) =>
      lineOf(40, index),
    ).join("\n\n");
    const text = `${prose(500)}\n\n\`\`\`\n${code}`;
    const parts = splitMessage(text);
    expectValidParts(text, parts);
    // The blank lines inside the block are not paragraphs of the message.
    expect(parts[0]).toBe(`${prose(500)}\n\n`);
  });
});
