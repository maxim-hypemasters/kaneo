import { describe, expect, it } from "vite-plus/test";
import { isAllowedGoogleAccount } from "./is-allowed-google-account";

describe("isAllowedGoogleAccount", () => {
  it("allows any account when no domain is listed", () => {
    expect(isAllowedGoogleAccount({ email: "a@gmail.com" }, [])).toBe(true);
  });

  it("allows a Workspace account whose hd claim is listed", () => {
    expect(
      isAllowedGoogleAccount({ hd: "Example.com" }, [
        "other.org",
        "example.com",
      ]),
    ).toBe(true);
  });

  it("refuses accounts outside the list or without an hd claim", () => {
    expect(isAllowedGoogleAccount({ hd: "evil.com" }, ["example.com"])).toBe(
      false,
    );
    // A personal account may use a company address but has no hd claim.
    expect(
      isAllowedGoogleAccount({ email: "a@example.com" }, ["example.com"]),
    ).toBe(false);
    expect(isAllowedGoogleAccount(null, ["example.com"])).toBe(false);
    expect(isAllowedGoogleAccount({ hd: 42 }, ["example.com"])).toBe(false);
  });
});
