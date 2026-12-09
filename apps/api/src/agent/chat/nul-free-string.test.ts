import { describe, expect, it } from "vite-plus/test";
import { nulFreeString } from "./nul-free-string";

describe("nulFreeString", () => {
  it("strips U+0000 before the trim and length checks chained after it", () => {
    const text = nulFreeString().trim().min(1).max(3);
    expect(text.parse("\u0000 ab\u0000c\u0000")).toBe("abc");
    expect(text.safeParse("\u0000 \u0000").success).toBe(false);
    expect(text.safeParse("ab\u0000cd").success).toBe(false);
  });
});
