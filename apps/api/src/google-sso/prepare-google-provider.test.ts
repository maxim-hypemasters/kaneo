import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { prepareGoogleProvider } from "./prepare-google-provider";
import { type GoogleSsoConfig, resolveGoogleSso } from "./resolve-google-sso";

vi.mock("./resolve-google-sso", () => ({ resolveGoogleSso: vi.fn() }));

function config(overrides: Partial<GoogleSsoConfig> = {}): GoogleSsoConfig {
  return {
    source: "database",
    enabled: true,
    clientId: "client-id",
    clientSecret: "client-secret",
    allowedDomains: [],
    allowDomainSignUp: false,
    autoJoin: null,
    ...overrides,
  };
}

function googleProvider(claims: Record<string, unknown>) {
  const options: Record<string, unknown> = { clientId: "", clientSecret: "" };
  return {
    id: "google",
    options,
    getUserInfo: vi.fn(async (_token: unknown) => ({
      user: { id: "1" },
      data: claims,
    })),
  };
}

describe("prepareGoogleProvider", () => {
  beforeEach(() => vi.mocked(resolveGoogleSso).mockReset());

  it("copies the current credentials into the provider", async () => {
    vi.mocked(resolveGoogleSso).mockResolvedValue(config());
    const provider = googleProvider({});
    await prepareGoogleProvider([{ id: "github" }, provider], "sign-in");
    expect(provider.options).toMatchObject({
      clientId: "client-id",
      clientSecret: "client-secret",
      hd: undefined,
    });

    vi.mocked(resolveGoogleSso).mockResolvedValue(
      config({ clientId: "rotated", allowedDomains: ["example.com"] }),
    );
    await prepareGoogleProvider([provider], "callback");
    expect(provider.options).toMatchObject({
      clientId: "rotated",
      hd: "example.com",
    });
  });

  it("refuses to start a Google sign-in while it is off, but lets a callback fail on its own", async () => {
    vi.mocked(resolveGoogleSso).mockResolvedValue(config({ enabled: false }));
    const provider = googleProvider({});
    await expect(
      prepareGoogleProvider([provider], "sign-in"),
    ).rejects.toMatchObject({
      body: { code: "GOOGLE_SIGN_IN_DISABLED" },
    });
    await expect(prepareGoogleProvider([provider], "link")).rejects.toThrow();
    await prepareGoogleProvider([provider], "callback");
    expect(provider.options).toMatchObject({ clientId: "", clientSecret: "" });
  });

  it("drops the user info of accounts outside the allowed domains", async () => {
    vi.mocked(resolveGoogleSso).mockResolvedValue(
      config({ allowedDomains: ["example.com", "example.org"] }),
    );
    const outsider = googleProvider({ hd: "evil.com" });
    const insider = googleProvider({ hd: "example.org" });
    await prepareGoogleProvider([outsider], "callback");
    await prepareGoogleProvider([insider], "callback");
    // Preparing twice must not stack the check.
    await prepareGoogleProvider([insider], "callback");

    expect(await outsider.getUserInfo({})).toBeNull();
    expect(await insider.getUserInfo({})).toMatchObject({
      data: { hd: "example.org" },
    });
    expect(insider.options.hd).toBeUndefined();
  });
});
