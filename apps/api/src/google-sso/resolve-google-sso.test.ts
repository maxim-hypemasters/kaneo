import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { sealGoogleClientSecret } from "./google-sso-secret-box";
import { type GoogleSsoRow, toGoogleSsoConfig } from "./resolve-google-sso";

function row(overrides: Partial<GoogleSsoRow> = {}): GoogleSsoRow {
  return {
    id: "google",
    enabled: true,
    clientId: "db-client",
    clientSecretCiphertext: sealGoogleClientSecret("db-secret"),
    clientSecretHint: "…cret",
    allowedDomains: [],
    allowDomainSignUp: false,
    autoJoinWorkspaceId: null,
    autoJoinRole: null,
    updatedByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const env = { clientId: "env-client", clientSecret: "env-secret" };

describe("toGoogleSsoConfig", () => {
  beforeEach(() => vi.stubEnv("AUTH_SECRET", "a".repeat(32)));
  afterEach(() => vi.unstubAllEnvs());

  it("is off with nothing configured", () => {
    expect(toGoogleSsoConfig(null, null)).toMatchObject({
      source: "none",
      enabled: false,
    });
  });

  it("uses the environment's credentials over saved ones, and is then always on", () => {
    expect(
      toGoogleSsoConfig(
        row({ enabled: false, allowedDomains: ["example.com"] }),
        env,
      ),
    ).toMatchObject({
      source: "env",
      enabled: true,
      clientId: "env-client",
      clientSecret: "env-secret",
      allowedDomains: ["example.com"],
    });
  });

  it("uses saved credentials when switched on", () => {
    expect(toGoogleSsoConfig(row(), null)).toMatchObject({
      source: "database",
      enabled: true,
      clientId: "db-client",
      clientSecret: "db-secret",
    });
    expect(toGoogleSsoConfig(row({ enabled: false }), null).enabled).toBe(
      false,
    );
  });

  it("is off when the saved secret can no longer be opened", () => {
    const sealed = row();
    vi.stubEnv("AUTH_SECRET", "b".repeat(32));
    expect(toGoogleSsoConfig(sealed, null)).toMatchObject({
      enabled: false,
      clientSecret: "",
    });
  });

  it("applies domain sign-up and auto-join only with an allowed domain", () => {
    const policy = {
      allowDomainSignUp: true,
      autoJoinWorkspaceId: "ws-1",
      autoJoinRole: "member",
    };
    expect(toGoogleSsoConfig(row(policy), null)).toMatchObject({
      allowDomainSignUp: false,
      autoJoin: null,
    });
    expect(
      toGoogleSsoConfig(
        row({ ...policy, allowedDomains: ["example.com"] }),
        null,
      ),
    ).toMatchObject({
      allowDomainSignUp: true,
      autoJoin: { workspaceId: "ws-1", role: "member" },
    });
  });
});
