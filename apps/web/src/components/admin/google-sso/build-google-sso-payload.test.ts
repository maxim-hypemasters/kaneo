import { describe, expect, it } from "vite-plus/test";
import {
  buildGoogleSsoPayload,
  type GoogleSsoFormValues,
} from "./build-google-sso-payload";

const values: GoogleSsoFormValues = {
  enabled: true,
  clientId: " client.apps.googleusercontent.com ",
  clientSecret: "",
  domainsText: "Example.com",
  allowDomainSignUp: true,
  autoJoinOn: true,
  autoJoinWorkspaceId: "ws-1",
  autoJoinRole: "viewer",
};

describe("buildGoogleSsoPayload", () => {
  it("keeps the saved secret when the field is blank", () => {
    expect(buildGoogleSsoPayload(values, false)).toEqual({
      enabled: true,
      clientId: "client.apps.googleusercontent.com",
      allowedDomains: ["example.com"],
      allowDomainSignUp: true,
      autoJoin: { workspaceId: "ws-1", role: "viewer" },
    });
    expect(
      buildGoogleSsoPayload({ ...values, clientSecret: " s3cret " }, false),
    ).toMatchObject({ clientSecret: "s3cret" });
  });

  it("never sends credentials the environment provides", () => {
    const payload = buildGoogleSsoPayload(
      { ...values, enabled: false, clientSecret: "typed" },
      true,
    );
    expect(payload).not.toHaveProperty("clientId");
    expect(payload).not.toHaveProperty("clientSecret");
    expect(payload.enabled).toBe(true);
  });

  it("drops domain sign-up and auto-join without a domain", () => {
    expect(
      buildGoogleSsoPayload({ ...values, domainsText: " " }, false),
    ).toMatchObject({
      allowedDomains: [],
      allowDomainSignUp: false,
      autoJoin: null,
    });
    expect(
      buildGoogleSsoPayload({ ...values, autoJoinWorkspaceId: null }, false)
        .autoJoin,
    ).toBeNull();
  });
});
