import { describe, expect, it } from "vite-plus/test";
import { getGoogleSsoSaveError } from "./google-sso-save-error";

describe("getGoogleSsoSaveError", () => {
  it("maps API codes to their field", () => {
    expect(
      getGoogleSsoSaveError({ code: "GOOGLE_SSO_DOMAINS_REQUIRED" }).field,
    ).toBe("domains");
    expect(
      getGoogleSsoSaveError({ code: "GOOGLE_SSO_CREDENTIALS_REQUIRED" }).field,
    ).toBe("clientSecret");
    expect(
      getGoogleSsoSaveError({ code: "GOOGLE_SSO_AUTO_JOIN_ROLE_INVALID" })
        .field,
    ).toBe("autoJoin");
  });

  it("maps validation issues, including one domain of the list", () => {
    expect(
      getGoogleSsoSaveError({
        code: "VALIDATION_ERROR",
        issues: [{ path: "body.allowedDomains.2", message: "bad" }],
      }),
    ).toEqual({
      field: "domains",
      messageKey: "settings:adminAuthentication.errors.domainFormat",
    });
  });

  it("falls back to a form-level message", () => {
    expect(getGoogleSsoSaveError(new Error("boom"))).toEqual({
      field: "form",
      messageKey: "settings:adminAuthentication.errors.saveFailed",
    });
  });
});
