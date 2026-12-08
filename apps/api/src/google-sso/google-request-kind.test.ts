import { describe, expect, it } from "vite-plus/test";
import { googleRequestKind } from "./google-request-kind";

describe("googleRequestKind", () => {
  it("recognizes Google sign-in, linking and callbacks", () => {
    expect(
      googleRequestKind({
        path: "/sign-in/social",
        body: { provider: "google" },
      }),
    ).toBe("sign-in");
    expect(
      googleRequestKind({ path: "/link-social", body: { provider: "google" } }),
    ).toBe("link");
    expect(
      googleRequestKind({ path: "/callback/:id", params: { id: "google" } }),
    ).toBe("callback");
    expect(googleRequestKind({ path: "/callback/google" })).toBe("callback");
  });

  it("ignores other providers and endpoints", () => {
    expect(
      googleRequestKind({
        path: "/sign-in/social",
        body: { provider: "github" },
      }),
    ).toBeNull();
    expect(
      googleRequestKind({ path: "/callback/:id", params: { id: "github" } }),
    ).toBeNull();
    expect(googleRequestKind({ path: "/oauth2/callback/custom" })).toBeNull();
    expect(
      googleRequestKind({
        path: "/sign-in/email",
        body: { provider: "google" },
      }),
    ).toBeNull();
    expect(googleRequestKind(undefined)).toBeNull();
  });
});
