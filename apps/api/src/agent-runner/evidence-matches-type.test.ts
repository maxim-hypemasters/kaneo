import { describe, expect, it } from "vite-plus/test";
import { evidenceMatchesType } from "./evidence-matches-type";

const bytes = (...values: number[]) => Uint8Array.from(values);
const text = (value: string) => new TextEncoder().encode(value);

describe("evidenceMatchesType", () => {
  it("takes images whose bytes start with their format's signature", () => {
    expect(
      evidenceMatchesType(
        bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1),
        "image/png",
      ),
    ).toBe(true);
    expect(
      evidenceMatchesType(bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg"),
    ).toBe(true);
    expect(evidenceMatchesType(text("GIF89a"), "image/gif")).toBe(true);
    expect(
      evidenceMatchesType(text("RIFF\0\0\0\0WEBPVP8 "), "image/webp"),
    ).toBe(true);
  });

  it("refuses an image that is something else", () => {
    expect(evidenceMatchesType(text("<svg onload=x>"), "image/png")).toBe(
      false,
    );
    expect(evidenceMatchesType(text("GIF89a"), "image/png")).toBe(false);
    expect(evidenceMatchesType(text("RIFF\0\0\0\0WAVE"), "image/webp")).toBe(
      false,
    );
    expect(evidenceMatchesType(bytes(0x89, 0x50), "image/png")).toBe(false);
  });

  it("takes text without NUL bytes, and no other type", () => {
    expect(evidenceMatchesType(text("PASS 3 tests\n"), "text/plain")).toBe(
      true,
    );
    expect(evidenceMatchesType(bytes(0x61, 0, 0x62), "text/plain")).toBe(false);
    expect(evidenceMatchesType(text("<p>hi</p>"), "text/html")).toBe(false);
  });
});
