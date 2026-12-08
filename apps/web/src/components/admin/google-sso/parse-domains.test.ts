import { describe, expect, it } from "vite-plus/test";
import { parseDomains } from "./parse-domains";

describe("parseDomains", () => {
  it("splits lines, commas and spaces and tidies each domain", () => {
    expect(
      parseDomains(
        " Example.com\n@team.example.org, example.com  other.io\n\n",
      ),
    ).toEqual(["example.com", "team.example.org", "other.io"]);
  });

  it("returns nothing for blank input", () => {
    expect(parseDomains("  \n ,")).toEqual([]);
  });
});
