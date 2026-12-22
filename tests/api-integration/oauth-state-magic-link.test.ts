import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { resetTestDatabase } from "./helpers/database";

const sentLinks = vi.hoisted(() => [] as string[]);
vi.mock("@kaneo/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@kaneo/email")>()),
  sendMagicLinkEmail: async (
    _to: string,
    _subject: string,
    { magicLink }: { magicLink: string },
  ) => {
    sentLinks.push(magicLink);
  },
}));

const EMAIL = "owner@example.test";

function post(path: string, body: unknown) {
  return createApp().app.request(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:5173",
    },
    body: JSON.stringify(body),
  });
}

async function signedInEmail(token: string) {
  const verified = await createApp().app.request(
    `/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`,
  );
  const cookie = verified.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const session = await createApp().app.request("/api/auth/get-session", {
    headers: { cookie },
  });
  const body = (await session.json()) as { user: { email: string } } | null;
  return body?.user.email ?? null;
}

describe("OAuth state and magic links", () => {
  beforeEach(async () => {
    sentLinks.length = 0;
    await resetTestDatabase();
    const created = await post("/api/auth/sign-up/email", {
      email: EMAIL,
      password: "Test-only-passw0rd!",
      name: "Owner",
    });
    expect(created.status).toBe(200);
  });

  // Social providers are registered even when nobody configured them.
  it.each(["github", "discord"])(
    "does not accept a %s sign-in state as someone's magic link",
    async (provider) => {
      const started = await post("/api/auth/sign-in/social", {
        provider,
        callbackURL: "http://localhost:5173/dashboard",
        additionalData: { email: EMAIL },
      });
      const { url } = (await started.json()) as { url: string };
      const state = new URL(url).searchParams.get("state");

      expect(state).toBeTruthy();
      expect(await signedInEmail(state as string)).toBeNull();
    },
  );

  it("still signs in with the link that was emailed", async () => {
    const requested = await post("/api/auth/sign-in/magic-link", {
      email: EMAIL,
      callbackURL: "http://localhost:5173/dashboard",
    });
    expect(requested.status).toBe(200);
    await vi.waitFor(() => expect(sentLinks).toHaveLength(1));
    const token = new URL(sentLinks[0] as string).searchParams.get("token");

    const [stored] = await db
      .select({ identifier: schema.verificationTable.identifier })
      .from(schema.verificationTable);
    expect(stored?.identifier).not.toBe(token);
    expect(await signedInEmail(token as string)).toBe(EMAIL);
  });
});
