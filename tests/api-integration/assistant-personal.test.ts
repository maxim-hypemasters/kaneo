import { setTimeout as delay } from "node:timers/promises";
import { eq } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import db, { schema } from "../../apps/api/src/database";
import {
  assistantCallTable,
  assistantChatTable,
  assistantConnectionTable,
  workspaceAssistantSettingTable,
} from "../../apps/api/src/database/schema";
import { sealAssistantKey } from "../../apps/api/src/assistant/settings/assistant-key-box";
import { createApp } from "../../apps/api/src/index";
import {
  installFakeOpenRouter,
  type FakeOpenRouter,
} from "./helpers/assistant/fake-openrouter";
import { mockSessionsByToken } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createWorkspaceMember,
  createProjectFixture,
} from "./helpers/fixtures";
import { addWorkspaceMember } from "./helpers/project-access/add-workspace-member";

let fake: FakeOpenRouter;
beforeEach(async () => {
  await resetTestDatabase();
});
afterEach(() => {
  fake?.restore();
  vi.unstubAllEnvs();
});

async function setup() {
  const { workspace, user } = await createWorkspaceMember({ role: "owner" });
  const other = await addWorkspaceMember(workspace.id);
  const outside = await createWorkspaceMember();
  mockSessionsByToken([user, other, outside.user]);
  const { app } = createApp();
  fake = installFakeOpenRouter({ app });
  const send = (path: string, token: string, method: string, body?: unknown) =>
    app.request("/api/" + path, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const member = (path: string, method = "GET", body?: unknown, id = user.id) =>
    send("assistant/" + workspace.id + "/" + path, "token-" + id, method, body);
  const helper = (token: string, body: unknown = { action: "poll" }) =>
    send("assistant-helper", token, "POST", body);
  const pair = async (provider: string, id = user.id) => {
    const response = await member("personal", "PUT", { provider }, id);
    expect(response.status).toBe(200);
    const { code } = await response.json();
    expect((await helper(code)).status).toBe(401);
    const paired = await helper(code, { action: "pair", provider });
    expect(paired.status).toBe(200);
    const { token } = await paired.json();
    expect((await helper(code, { action: "pair", provider })).status).toBe(401);
    expect(token).not.toEqual(code);
    return token as string;
  };
  const claim = async (token: string) => {
    for (let i = 0; i < 120; i++) {
      const response = await helper(token);
      expect(response.status).toBe(200);
      const job = await response.json();
      if (job.callId) return job as { callId: string; prompt: string };
      await delay(30);
    }
    throw new Error("No personal call was offered");
  };
  return { workspace, user, other, outside, member, helper, pair, claim, send };
}

describe("personal assistant", () => {
  it.each(["chatgpt", "claude"])(
    "runs %s without a workspace key and keeps tools inside HypeHub",
    async (provider) => {
      const { workspace, user, other, member, helper, pair, claim } =
        await setup();
      const { project } = await createProjectFixture({
        workspaceId: workspace.id,
        name: "Orbit",
      });
      const token = await pair(provider);
      const second = await pair("claude", other.id);
      expect(await (await member("status")).json()).toMatchObject({
        enabled: true,
        personal: { state: "online", provider },
      });
      const chat = await member("chats", "POST", {
        provider,
        content: "Find Orbit and add a task",
      });
      expect(chat.status).toBe(200);
      const finished = chat.text();
      const first = await claim(token);
      expect(first.prompt).toContain("Find Orbit");
      expect(first.prompt).not.toContain(token);
      expect(first.prompt).not.toContain("token-" + user.id);
      expect(await (await helper(second)).json()).toEqual({ active: false });
      const result = {
        action: "finish",
        callId: first.callId,
        reply: {
          content: "",
          calls: [{ name: "list_projects", arguments: "{}" }],
        },
      };
      expect(await (await helper(second, result)).json()).toEqual({
        active: false,
      });
      expect(await (await helper(token, result)).json()).toEqual({
        active: true,
      });
      expect(await (await helper(token, result)).json()).toEqual({
        active: false,
      });
      const next = await claim(token);
      expect(next.prompt).toContain(project.id);
      expect(fake.loopbackRequests[0]?.headers.get("authorization")).toBe(
        "Bearer token-" + user.id,
      );
      const args = JSON.stringify({
        projectId: project.id,
        title: "Review",
        description: "Check the release",
      });
      await helper(token, {
        action: "finish",
        callId: next.callId,
        reply: {
          content: "Review this change",
          calls: [{ name: "create_task", arguments: args }],
        },
      });
      const text = await finished;
      expect(text).toContain('"pendingCount":1');
      expect(text).toContain('"approval":"pending"');
      expect(text).not.toContain(token);
      expect(await db.select().from(schema.taskTable)).toHaveLength(0);
      expect(await db.select().from(assistantCallTable)).toHaveLength(0);
      expect(fake.chatRequestBodies()).toHaveLength(0);
    },
  );

  it("answers, sends follow-ups and resumes a failed turn on the same subscription", async () => {
    const { member, helper, pair, claim } = await setup();
    const provider = "chatgpt";
    const token = await pair(provider);
    const first = (
      await member("chats", "POST", { provider, content: "First question" })
    ).text();
    const job = await claim(token);
    expect(await (await helper(token)).json()).toEqual({ active: false });
    const finish = (callId: string, content: string | null) =>
      helper(token, {
        action: "finish",
        callId,
        reply: content === null ? null : { content, calls: [] },
      });
    expect((await finish(job.callId, " ")).status).toBe(400);
    await finish(job.callId, "First answer");
    expect(await first).toContain('"type":"delta","text":"First answer"');
    const [chat] = await db.select().from(assistantChatTable);
    const follow = (
      await member(`chats/${chat!.id}/messages`, "POST", {
        provider,
        content: "More",
      })
    ).text();
    const second = await claim(token);
    expect(second.prompt).toContain("First answer");
    await finish(second.callId, null);
    expect(await follow).toContain("ASSISTANT_PERSONAL_FAILED");
    const resume = (
      await member(`chats/${chat!.id}/continue`, "POST", { provider })
    ).text();
    const third = await claim(token);
    expect(third.prompt).toContain("More");
    await finish(third.callId, "Last answer");
    expect(await resume).toContain("Last answer");
    expect(fake.chatRequestBodies()).toHaveLength(0);
    expect(await db.select().from(assistantCallTable)).toHaveLength(0);
  });

  it.each(["chatgpt", "claude"])(
    "rotates %s worker tokens without moving an active chat or asking for a new pairing",
    async (provider) => {
      const { member, helper, claim } = await setup();
      const { code } = await (
        await member("personal", "PUT", { provider })
      ).json();
      const paired = await (
        await helper(code, { action: "pair", provider })
      ).json();
      expect(paired.expiresIn).toEqual(86_400);
      const stored = { connectionId: paired.connectionId, provider };
      const chat = (
        await member("chats", "POST", { provider, content: "First question" })
      ).text();
      const { callId } = await claim(paired.token);
      const response = await member("personal/renew", "POST", stored);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toContain("no-store");
      const renewed = await response.json();
      expect(renewed).toMatchObject({
        connectionId: paired.connectionId,
        expiresIn: 86_400,
      });
      expect(renewed.token).not.toEqual(paired.token);
      expect((await helper(paired.token)).status).toBe(401);
      await helper(renewed.token, {
        action: "finish",
        callId,
        reply: { content: "First answer", calls: [] },
      });
      expect(await chat).toContain("First answer");

      await db.update(assistantConnectionTable).set({ expiresAt: new Date(0) });
      expect((await helper(renewed.token)).status).toBe(401);
      const restored = await member("personal/renew", "POST", stored);
      expect(restored.status).toBe(200);
      const { token } = await restored.json();
      expect((await helper(token)).status).toBe(200);
      expect((await helper(renewed.token)).status).toBe(401);
      expect(await (await member("status")).json()).toMatchObject({
        enabled: true,
        personal: { provider, state: "online" },
      });
      expect((await member("personal", "DELETE")).status).toBe(204);
      expect((await member("personal/renew", "POST", stored)).status).toBe(409);
      expect((await helper(token)).status).toBe(401);
    },
  );

  it("requires the original membership, provider and paired device to renew", async () => {
    const { member, workspace, send, helper, pair, user, other, outside } =
      await setup();
    const provider = "chatgpt";
    const { code } = await (
      await member("personal", "PUT", { provider })
    ).json();
    const renew = (body: unknown, id?: string) =>
      member("personal/renew", "POST", body, id);
    expect((await renew({ provider, previousToken: code })).status).toBe(409);
    const paired = await (
      await helper(code, { action: "pair", provider })
    ).json();
    const device = { provider, connectionId: paired.connectionId };
    expect(
      (
        await send(
          "assistant/" + workspace.id + "/personal/renew",
          paired.token,
          "POST",
          device,
        )
      ).status,
    ).toBe(401);
    expect((await renew(device, other.id)).status).toBe(409);
    expect([403, 404]).toContain((await renew(device, outside.user.id)).status);
    expect((await renew({ ...device, provider: "claude" })).status).toBe(409);
    expect((await renew({ provider })).status).toBe(400);
    expect((await helper(paired.token)).status).toBe(200);
    const replacement = await pair(provider);
    expect((await renew(device)).status).toBe(409);
    expect((await helper(replacement)).status).toBe(200);
    await db
      .delete(schema.workspaceUserTable)
      .where(eq(schema.workspaceUserTable.userId, user.id));
    expect([403, 404]).toContain(
      (await renew({ provider, previousToken: replacement })).status,
    );
  });

  it("upgrades an older desktop's stored credential only in its owner's session", async () => {
    const { member, pair, helper, other } = await setup();
    const provider = "claude";
    const previousToken = await pair(provider);
    const legacy = { provider, previousToken };
    await db.update(assistantConnectionTable).set({ expiresAt: new Date(0) });
    expect(
      (await member("personal/renew", "POST", legacy, other.id)).status,
    ).toBe(409);
    const upgraded = await member("personal/renew", "POST", legacy);
    expect(upgraded.status).toBe(200);
    const { connectionId, token } = await upgraded.json();
    expect(connectionId).toBeTruthy();
    expect((await helper(token)).status).toBe(200);
    expect((await member("personal/renew", "POST", legacy)).status).toBe(409);
    vi.stubEnv("DISABLE_ASSISTANT", "true");
    expect(
      (await member("personal/renew", "POST", { provider, connectionId }))
        .status,
    ).toBe(404);
  });

  it("rejects expired credentials and respects the instance switch", async () => {
    const { member, helper, pair } = await setup();
    const provider = "claude";
    const { code } = await (
      await member("personal", "PUT", { provider })
    ).json();
    await db.update(assistantConnectionTable).set({ expiresAt: new Date(0) });
    expect((await helper(code, { action: "pair", provider })).status).toBe(401);
    const token = await pair(provider);
    await db.update(assistantConnectionTable).set({ expiresAt: new Date(0) });
    expect((await helper(token)).status).toBe(401);
    expect(await (await member("status")).json()).toMatchObject({
      enabled: false,
      personal: { provider, state: "expired" },
    });
    vi.stubEnv("DISABLE_ASSISTANT", "true");
    expect((await helper(token)).status).toBe(404);
    expect((await member("personal", "PUT", { provider })).status).toBe(404);
  });

  it("refuses stale providers, unpaired or offline helpers and failures without charging OpenRouter", async () => {
    const { workspace, member, helper, pair, claim, other } = await setup();
    await db.insert(workspaceAssistantSettingTable).values({
      workspaceId: workspace.id,
      model: "test/model",
      apiKeyCiphertext: sealAssistantKey(
        workspace.id,
        "sk-or-integration-secret",
      ),
      apiKeyHint: "test",
    });
    await member("personal", "PUT", { provider: "chatgpt" });
    const ask = (provider: string) =>
      member("chats", "POST", { provider, content: "Private" });
    expect((await ask("chatgpt")).status).toBe(409);
    expect((await ask("openrouter")).status).toBe(409);
    const token = await pair("chatgpt");
    expect(
      await (await member("status", "GET", undefined, other.id)).json(),
    ).toMatchObject({ model: "test/model" });
    const text = (await ask("chatgpt")).text();
    const job = await claim(token);
    await helper(token, { action: "finish", callId: job.callId, reply: null });
    expect(await text).toContain("ASSISTANT_PERSONAL_FAILED");
    await db.update(assistantConnectionTable).set({ lastSeenAt: new Date(0) });
    expect((await ask("chatgpt")).status).toBe(409);
    expect((await member("personal", "DELETE")).status).toBe(204);
    expect((await helper(token)).status).toBe(401);
    expect((await ask("chatgpt")).status).toBe(409);
    expect(fake.chatRequestBodies()).toHaveLength(0);
  });

  it("revokes replaced helpers, cancels pending work, and revokes access on member removal", async () => {
    const { user, outside, member, helper, pair, claim } = await setup();
    expect(
      (await member("personal", "PUT", { provider: "claude" }, outside.user.id))
        .ok,
    ).toBe(false);
    const old = await pair("chatgpt");
    const token = await pair("claude");
    expect((await helper(old)).status).toBe(401);
    const text = (
      await member("chats", "POST", { content: "My private question" })
    ).text();
    const { callId } = await claim(token);
    expect(
      await (await helper(token, { action: "check", callId })).json(),
    ).toEqual({ active: true });
    await db
      .delete(schema.workspaceUserTable)
      .where(eq(schema.workspaceUserTable.userId, user.id));
    expect((await helper(token)).status).toBe(401);
    expect(await text).toContain("ASSISTANT_PERSONAL_FAILED");
    expect(await db.select().from(assistantCallTable)).toHaveLength(0);
  });
});
