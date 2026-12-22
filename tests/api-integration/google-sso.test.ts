import { and, eq } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { googleSsoSettingTable } from "../../apps/api/src/database/schema";
import { saveGoogleSsoSettings } from "../../apps/api/src/google-sso/save-google-sso";
import type { UpdateGoogleSsoInput } from "../../apps/api/src/google-sso/schema";
import { createApp } from "../../apps/api/src/index";
import { mockAuthenticatedSession } from "./helpers/auth";
import { createInstanceAdmin } from "./helpers/admin/create-instance-admin";
import { resetTestDatabase } from "./helpers/database";
import { createWorkspaceMember } from "./helpers/fixtures";
import { projectAccessApi } from "./helpers/project-access/project-access-api";

const SECRET = "GOCSPX-integration-secret-1234";
const CLIENT_URL = "http://localhost:5173";

beforeEach(resetTestDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function settings(overrides: Partial<UpdateGoogleSsoInput> = {}) {
  return {
    enabled: true,
    clientId: "saved-client.apps.googleusercontent.com",
    clientSecret: SECRET,
    allowedDomains: [],
    allowDomainSignUp: false,
    autoJoin: null,
    ...overrides,
  };
}

async function asAdmin() {
  const admin = await createInstanceAdmin();
  mockAuthenticatedSession(admin);
  return { admin, request: projectAccessApi() };
}

async function errorCode(response: Response) {
  return ((await response.json()) as { code?: string }).code;
}

describe("Google SSO admin settings", () => {
  it("is limited to instance administrators", async () => {
    const { user } = await createWorkspaceMember({ role: "owner" });
    mockAuthenticatedSession(user);
    const request = projectAccessApi();

    expect((await request("/admin/google-sso")).status).toBe(403);
    expect(
      (await request("/admin/google-sso", { method: "PUT", body: settings() }))
        .status,
    ).toBe(403);
    expect(
      (await request("/admin/google-sso", { method: "DELETE" })).status,
    ).toBe(403);
    expect(await db.select().from(googleSsoSettingTable)).toHaveLength(0);
  });

  it("saves credentials encrypted and never returns the secret", async () => {
    const { request } = await asAdmin();

    const initial = await request("/admin/google-sso");
    expect(await initial.json()).toMatchObject({
      source: "none",
      saved: false,
      enabled: false,
      clientId: null,
      callbackUrl: "http://localhost:1337/api/auth/callback/google",
    });

    const saved = await request("/admin/google-sso", {
      method: "PUT",
      body: settings({ allowedDomains: [" Example.COM ", "example.com"] }),
    });
    expect(saved.status).toBe(200);
    const text = await saved.text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text)).toMatchObject({
      source: "database",
      saved: true,
      enabled: true,
      clientId: "saved-client.apps.googleusercontent.com",
      clientSecretHint: "…1234",
      clientSecretUnreadable: false,
      allowedDomains: ["example.com"],
    });

    const [row] = await db.select().from(googleSsoSettingTable);
    expect(row?.clientSecretCiphertext).toMatch(/^sbx1:/);
    expect(row?.clientSecretCiphertext).not.toContain(SECRET);

    // Leaving the secret out keeps it.
    const kept = await request("/admin/google-sso", {
      method: "PUT",
      body: { ...settings(), clientSecret: undefined, clientId: undefined },
    });
    expect(await kept.json()).toMatchObject({
      enabled: true,
      clientSecretHint: "…1234",
    });
  });

  it("rejects settings that can't work or would open the instance", async () => {
    const { request } = await asAdmin();
    const put = (body: unknown) =>
      request("/admin/google-sso", { method: "PUT", body });

    expect(
      await errorCode(
        await put(settings({ clientId: undefined, clientSecret: undefined })),
      ),
    ).toBe("GOOGLE_SSO_CREDENTIALS_REQUIRED");
    expect(
      await errorCode(await put(settings({ allowDomainSignUp: true }))),
    ).toBe("GOOGLE_SSO_DOMAINS_REQUIRED");
    expect(
      (await put(settings({ allowedDomains: ["not a domain"] }))).status,
    ).toBe(400);

    const { workspace } = await createWorkspaceMember({ role: "owner" });
    const restricted = { allowedDomains: ["example.com"] };
    expect(
      await errorCode(
        await put(
          settings({
            ...restricted,
            autoJoin: { workspaceId: "missing", role: "member" },
          }),
        ),
      ),
    ).toBe("GOOGLE_SSO_AUTO_JOIN_WORKSPACE_NOT_FOUND");
    expect(
      await errorCode(
        await put(
          settings({
            ...restricted,
            autoJoin: { workspaceId: workspace.id, role: "owner" },
          }),
        ),
      ),
    ).toBe("GOOGLE_SSO_AUTO_JOIN_ROLE_INVALID");
    expect(
      (
        await put(
          settings({
            ...restricted,
            autoJoin: { workspaceId: workspace.id, role: "member" },
          }),
        )
      ).status,
    ).toBe(200);
  });

  it("keeps environment credentials read-only but lets the policy change", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "env-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "env-secret");
    const { request } = await asAdmin();

    expect(
      await errorCode(
        await request("/admin/google-sso", { method: "PUT", body: settings() }),
      ),
    ).toBe("GOOGLE_SSO_MANAGED_BY_ENV");
    const saved = await request("/admin/google-sso", {
      method: "PUT",
      body: settings({
        enabled: false,
        clientId: undefined,
        clientSecret: undefined,
        allowedDomains: ["example.com"],
      }),
    });
    expect(await saved.json()).toMatchObject({
      source: "env",
      saved: true,
      enabled: true,
      clientId: "env-client",
      clientSecretHint: null,
      allowedDomains: ["example.com"],
    });
  });

  it("removes the saved settings", async () => {
    const { request } = await asAdmin();
    await request("/admin/google-sso", { method: "PUT", body: settings() });

    const removed = await request("/admin/google-sso", { method: "DELETE" });
    expect(await removed.json()).toMatchObject({
      source: "none",
      saved: false,
      enabled: false,
    });
    expect(await db.select().from(googleSsoSettingTable)).toHaveLength(0);
  });
});

describe("Google SSO on the sign-in page", () => {
  async function publicConfig() {
    const response = await createApp().app.request("/api/config");
    return (await response.json()) as {
      hasGoogleSignIn: boolean;
      hasGoogleDomainSignUp: boolean;
    };
  }
  const hasGoogleSignIn = async () => (await publicConfig()).hasGoogleSignIn;

  it("is offered once saved, without a restart, or when the environment sets it", async () => {
    const admin = await createInstanceAdmin();
    expect(await hasGoogleSignIn()).toBe(false);

    await saveGoogleSsoSettings(admin.id, settings());
    expect(await hasGoogleSignIn()).toBe(true);

    await saveGoogleSsoSettings(
      admin.id,
      settings({
        enabled: false,
        clientId: undefined,
        clientSecret: undefined,
      }),
    );
    expect(await hasGoogleSignIn()).toBe(false);

    vi.stubEnv("GOOGLE_CLIENT_ID", "env-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "env-secret");
    expect(await hasGoogleSignIn()).toBe(true);
  });

  it("says whether an allowed domain can sign up, without naming it", async () => {
    const admin = await createInstanceAdmin();
    const domains = { allowedDomains: ["example.com"] };
    expect(await publicConfig()).toHaveProperty("hasGoogleDomainSignUp", false);

    await saveGoogleSsoSettings(admin.id, settings(domains));
    expect(await publicConfig()).toHaveProperty("hasGoogleDomainSignUp", false);

    await saveGoogleSsoSettings(
      admin.id,
      settings({ ...domains, allowDomainSignUp: true }),
    );
    const open = await publicConfig();
    expect(open).toHaveProperty("hasGoogleDomainSignUp", true);
    expect(JSON.stringify(open)).not.toContain("example.com");

    await saveGoogleSsoSettings(
      admin.id,
      settings({ ...domains, allowDomainSignUp: true, enabled: false }),
    );
    expect(await publicConfig()).toHaveProperty("hasGoogleDomainSignUp", false);
  });
});

function startGoogleSignIn() {
  return createApp().app.request("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "content-type": "application/json", origin: CLIENT_URL },
    body: JSON.stringify({
      provider: "google",
      callbackURL: `${CLIENT_URL}/dashboard`,
      errorCallbackURL: `${CLIENT_URL}/auth/sign-in`,
    }),
  });
}

function unsignedIdToken(claims: Record<string, unknown>) {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}.signature`;
}

// Runs the redirect flow with Google's token endpoint stubbed; returns where
// Kaneo sends the browser at the end.
async function signInWithGoogle(claims: { email: string; hd?: string }) {
  const start = await startGoogleSignIn();
  expect(start.status).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state") ?? "";
  const cookie = start.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  const tokenRequests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      tokenRequests.push(input instanceof Request ? input.url : String(input));
      return Response.json({
        access_token: "access-token",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: unsignedIdToken({
          iss: "https://accounts.google.com",
          aud: "saved-client.apps.googleusercontent.com",
          sub: `google-${claims.email}`,
          email_verified: true,
          name: "Google User",
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 3600,
          ...claims,
        }),
      });
    }),
  );
  const callback = await createApp().app.request(
    `/api/auth/callback/google?code=code&state=${encodeURIComponent(state)}`,
    { headers: { cookie } },
  );
  vi.unstubAllGlobals();
  expect(tokenRequests[0]).toContain("oauth2.googleapis.com/token");
  return callback.headers.get("location") ?? "";
}

async function userByEmail(email: string) {
  const [user] = await db
    .select()
    .from(schema.userTable)
    .where(eq(schema.userTable.email, email));
  return user ?? null;
}

describe("Google SSO sign-in", () => {
  it("refuses to start while Google is off", async () => {
    const response = await startGoogleSignIn();
    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("GOOGLE_SIGN_IN_DISABLED");
  });

  it("sends people to Google with the saved client and a single domain hint", async () => {
    const admin = await createInstanceAdmin();
    await saveGoogleSsoSettings(
      admin.id,
      settings({ allowedDomains: ["example.com"] }),
    );

    const response = await startGoogleSignIn();
    const url = new URL(((await response.json()) as { url: string }).url);
    expect(url.host).toBe("accounts.google.com");
    expect(url.searchParams.get("client_id")).toBe(
      "saved-client.apps.googleusercontent.com",
    );
    expect(url.searchParams.get("hd")).toBe("example.com");
  });

  it("refuses accounts outside the allowed domains", async () => {
    const admin = await createInstanceAdmin();
    await saveGoogleSsoSettings(
      admin.id,
      settings({ allowedDomains: ["example.com"] }),
    );

    const outsider = await signInWithGoogle({
      email: "eve@evil.com",
      hd: "evil.com",
    });
    expect(outsider).toContain("error=unable_to_get_user_info");
    const personal = await signInWithGoogle({ email: "eve@example.com" });
    expect(personal).toContain("error=unable_to_get_user_info");
    expect(await userByEmail("eve@evil.com")).toBeNull();
    expect(await userByEmail("eve@example.com")).toBeNull();
  });

  it("lets allowed domains sign up while registration is disabled, and only with domain sign-up on", async () => {
    vi.stubEnv("DISABLE_REGISTRATION", "true");
    const admin = await createInstanceAdmin();
    await saveGoogleSsoSettings(
      admin.id,
      settings({ allowedDomains: ["example.com"] }),
    );

    const refused = await signInWithGoogle({
      email: "ann@example.com",
      hd: "example.com",
    });
    expect(refused).toContain(`${CLIENT_URL}/auth/sign-in`);
    expect(refused).toContain("error=");
    expect(await userByEmail("ann@example.com")).toBeNull();

    await saveGoogleSsoSettings(
      admin.id,
      settings({ allowedDomains: ["example.com"], allowDomainSignUp: true }),
    );
    const allowed = await signInWithGoogle({
      email: "ann@example.com",
      hd: "example.com",
    });
    expect(allowed).toBe(`${CLIENT_URL}/dashboard`);
    expect(await userByEmail("ann@example.com")).not.toBeNull();
  });

  it("adds new Google users to the auto-join workspace with its role", async () => {
    const admin = await createInstanceAdmin();
    const { workspace } = await createWorkspaceMember({ role: "owner" });
    await saveGoogleSsoSettings(
      admin.id,
      settings({
        allowedDomains: ["example.com"],
        autoJoin: { workspaceId: workspace.id, role: "viewer" },
      }),
    );

    expect(
      await signInWithGoogle({ email: "bob@example.com", hd: "example.com" }),
    ).toBe(`${CLIENT_URL}/dashboard`);
    const bob = await userByEmail("bob@example.com");
    const [membership] = await db
      .select({ role: schema.workspaceUserTable.role })
      .from(schema.workspaceUserTable)
      .where(
        and(
          eq(schema.workspaceUserTable.workspaceId, workspace.id),
          eq(schema.workspaceUserTable.userId, bob?.id ?? ""),
        ),
      );
    expect(membership?.role).toBe("viewer");
  });

  it("still signs people up when the auto-join workspace was deleted", async () => {
    const admin = await createInstanceAdmin();
    const { workspace } = await createWorkspaceMember({ role: "owner" });
    await saveGoogleSsoSettings(
      admin.id,
      settings({
        allowedDomains: ["example.com"],
        autoJoin: { workspaceId: workspace.id, role: "member" },
      }),
    );
    await db
      .delete(schema.workspaceTable)
      .where(eq(schema.workspaceTable.id, workspace.id));

    expect(
      await signInWithGoogle({ email: "cy@example.com", hd: "example.com" }),
    ).toBe(`${CLIENT_URL}/dashboard`);
    const cy = await userByEmail("cy@example.com");
    expect(
      await db
        .select()
        .from(schema.workspaceUserTable)
        .where(eq(schema.workspaceUserTable.userId, cy?.id ?? "")),
    ).toHaveLength(0);
  });
});
