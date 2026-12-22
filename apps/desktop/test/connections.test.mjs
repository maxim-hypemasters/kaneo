import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { Connections } from "../src/connections.mjs";
import { Vault } from "../src/vault.mjs";
import { serve } from "../src/worker.mjs";
import { exchange } from "../../web/public/hypehub-chat.mjs";

const onceToken = "kac_" + "x".repeat(43);
const workerToken = "kac_" + "y".repeat(43);
const replacementToken = "kac_" + "z".repeat(43);
const connectionId = "5d2a8a25-d761-429b-976a-a47d8563c6e2";

async function serverFor(t, route) {
  const server = createServer(async (req, res) => {
    let json = "";
    for await (const chunk of req) json += chunk;
    const reply = route(req, JSON.parse(json), res);
    res.end(JSON.stringify(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return "http://127.0.0.1:" + server.address().port;
}

async function folder(t) {
  const directory = await mkdtemp(join(tmpdir(), "hypehub-desktop-test-"));
  t.after(() => rm(directory, { force: true, recursive: true }));
  return directory;
}

async function fakeClient(directory, provider) {
  const client = provider === "chatgpt" ? "codex" : "claude";
  const bin = join(directory, "providers", client, "bin");
  await mkdir(bin, { recursive: true });
  await writeFile(
    join(bin, client),
    `#!${process.execPath}
    const fs=require("node:fs"),assert=require("node:assert/strict");
    const args=process.argv.slice(2);
    const codex=${provider === "chatgpt"};
    const auth=(codex?process.env.CODEX_HOME:process.env.CLAUDE_CONFIG_DIR)+"/login-test";
    assert(!process.env.OPENAI_API_KEY&&!process.env.ANTHROPIC_API_KEY);
    if(args.includes("status")){
      if(!fs.existsSync(auth))process.exit(1);
      if(codex)console.error("Logged in using ChatGPT");
      else console.log(JSON.stringify({loggedIn:true,authMethod:"claude.ai"}));
    }else if(args.includes("logout")){
      fs.unlinkSync(auth);
    }else if(args.includes("login")){
      assert.deepEqual(args,codex?["login"]:["auth","login"]);
      fs.writeFileSync(auth,"test-only");
    }else{
      assert(!args.join(" ").includes("private question"));
      assert.match(fs.readFileSync(0,"utf8"),/private question/);
      const result={content:"Hello",calls:[]};
      if(codex)fs.writeFileSync("answer.json",JSON.stringify(result));
      else console.log(JSON.stringify({structured_output:result}));
    }
  `,
    { mode: 0o700 },
  );
}

for (const provider of ["chatgpt", "claude"]) {
  test(
    provider +
      " signs in before pairing, answers a job and resumes only for its owner",
    {
      skip: process.platform === "win32",
      timeout: 20_000,
    },
    async (t) => {
      const directory = await folder(t);
      await fakeClient(directory, provider);
      let polls = 0;
      let renewals = 0;
      const answer = Promise.withResolvers();
      const origin = await serverFor(t, (req, body) => {
        assert.equal(req.url, "/api/assistant-helper");
        if (body.action === "pair") {
          assert.equal(req.headers.authorization, "Bearer " + onceToken);
          assert.equal(body.provider, provider);
          return { token: workerToken, connectionId, expiresIn: 86_400 };
        }
        assert.equal(
          req.headers.authorization,
          "Bearer " + (renewals === 0 ? workerToken : replacementToken),
        );
        assert.equal(req.headers.cookie, undefined);
        if (body.action === "poll" && ++polls === 1)
          return { callId: "1", prompt: "private question" };
        if (body.action === "finish") answer.resolve(body.reply);
        return { active: body.action === "check" };
      });
      const endpoint = origin + "/api/assistant-helper";
      const code = endpoint + "#" + provider + "." + onceToken;
      const data = new Map();
      const options = {
        userData: directory,
        resources: directory,
        origin,
        userId: "user-a",
        endpoint,
        sessionFetch: async (url, init) => {
          assert.equal(url, origin + "/api/assistant/workspace/personal/renew");
          assert.equal(init.credentials, "include");
          assert.equal(init.redirect, "error");
          assert.equal(init.method, "POST");
          assert.deepEqual(JSON.parse(init.body), { provider, connectionId });
          renewals++;
          return Response.json({
            connectionId,
            token: replacementToken,
            expiresIn: 86_400,
          });
        },
        encryption: {
          isAsyncEncryptionAvailable: async () => true,
          encryptStringAsync: async (value) => {
            data.set("wrapped", value);
            return Buffer.from("wrapped");
          },
          decryptStringAsync: async (bytes) => ({
            result: data.get(bytes.toString()),
          }),
        },
        confirm: async (p, url, signedIn) => {
          assert.equal(p, provider);
          assert.equal(url, origin);
          return signedIn ? "reuse" : "login";
        },
      };
      const create = (overrides = {}) => {
        const connections = new Connections({ ...options, ...overrides });
        t.after(() => connections.close());
        return connections;
      };
      const first = create();
      assert.equal(await first.attach("workspace", code), false);
      assert.equal(await first.prepare("workspace", provider), "ready");
      assert.equal(await first.attach("other", code), false);
      assert.equal(
        await first.attach(
          "workspace",
          code.replace(origin, "https://elsewhere.example"),
        ),
        false,
      );
      assert.equal(await first.prepare("workspace", provider), "ready");
      assert.equal(await first.attach("workspace", code), true);
      assert.equal(await first.attach("workspace", code), false);
      assert.deepEqual(await answer.promise, { content: "Hello", calls: [] });
      assert.equal(await readFile(first.vault.file, "utf8"), "wrapped");
      first.close();
      const later = Date.now() + 4 * 86_400_000;
      t.mock.method(Date, "now", () => later);
      const startPolls = polls;
      const other = create({ userId: "user-b" });
      await other.ready;
      assert.notEqual(other.directory, first.directory);
      assert.equal(polls, startPolls);
      assert.equal(renewals, 0);
      const next = create();
      await next.ready;
      while (polls === startPolls) await wait(10);
      assert.equal(renewals, 1);
      assert.equal((await next.vault.read())[0].token, replacementToken);
      await next.disconnect("workspace", provider);
      await assert.rejects(readFile(next.vault.file), { code: "ENOENT" });
      const canceled = create({ confirm: async () => "cancel" });
      assert.equal(await canceled.prepare("workspace", provider), "cancelled");
      assert.equal(await canceled.attach("workspace", code), false);
    },
  );
}

test(
  "cancelled or expired sign-ins allow a retry without reviving the old grant",
  {
    skip: process.platform === "win32",
    timeout: 10_000,
  },
  async (t) => {
    const directory = await folder(t);
    await fakeClient(directory, "chatgpt");
    const origin = "https://hub.example.com";
    const endpoint = origin + "/api/assistant-helper";
    const prompted = Promise.withResolvers();
    const choice = Promise.withResolvers();
    const connections = new Connections({
      userData: directory,
      resources: directory,
      origin,
      userId: "user-a",
      endpoint,
      confirm: () => {
        prompted.resolve();
        return choice.promise;
      },
    });
    t.after(() => connections.close());
    const first = connections.prepare("a", "chatgpt");
    await prompted.promise;
    assert.equal(await connections.prepare("a", "chatgpt"), "failed");
    connections.cancel();
    choice.resolve("login");
    assert.equal(await first, "cancelled");
    assert.equal(await connections.prepare("a", "chatgpt"), "ready");
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 61_000);
    assert.equal(
      await connections.attach("a", endpoint + "#chatgpt." + onceToken),
      false,
    );
    assert.equal(await connections.prepare("b", "chatgpt"), "ready");
    connections.close();
    assert.equal(await connections.prepare("b", "chatgpt"), "failed");
  },
);

test("no plaintext token fallback when a secure store is unavailable", async (t) => {
  const vault = new Vault(await folder(t), {
    isAsyncEncryptionAvailable: async () => false,
  });
  await vault.save([{ token: workerToken }]);
  await assert.rejects(readFile(vault.file), { code: "ENOENT" });
});

test("workers back off on outages and stop after revocation", async (t) => {
  let count = 0;
  const origin = await serverFor(t, (_req, _body, res) => {
    res.statusCode = ++count < 3 ? 503 : 401;
    return {};
  });
  const waits = [];
  await serve(
    { url: origin, token: workerToken, expires: Date.now() + 3_600_000 },
    {},
    AbortSignal.timeout(3000),
    {
      sleep: async (ms) => {
        waits.push(ms);
      },
    },
  );
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(count, 3);
});

test("an open desktop renews between jobs, retries an outage and keeps polling with fresh tokens", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const stop = new AbortController();
  const events = [];
  const origin = await serverFor(t, (req, body, res) => {
    if (req.url === "/sub/api/assistant/team/personal/renew") {
      assert.equal(req.headers.cookie, "session=owner");
      assert.equal(req.headers.authorization, undefined);
      assert.deepEqual(body, { provider: "claude", connectionId });
      events.push("renew");
      if (events.length === 2) {
        res.statusCode = 503;
        return {};
      }
      return { token: replacementToken, connectionId, expiresIn: 86_400 };
    }
    assert.equal(req.url, "/sub/api/assistant-helper");
    assert.equal(req.headers.cookie, undefined);
    assert.equal(body.action, "poll");
    events.push(
      req.headers.authorization === "Bearer " + workerToken ? "old" : "new",
    );
    return { active: false };
  });
  const record = {
    workspace: "team",
    provider: "claude",
    url: origin + "/sub/api/assistant-helper",
    connectionId,
    token: workerToken,
    expires: clock + 86_400_000,
  };
  await serve(
    record,
    {},
    AbortSignal.any([stop.signal, AbortSignal.timeout(4000)]),
    {
      sessionFetch: (url, init) =>
        fetch(url, {
          ...init,
          headers: { ...init.headers, cookie: "session=owner" },
        }),
      save: async () => {
        assert.equal(record.token, replacementToken);
        assert.equal(record.expires, clock + 86_400_000);
        events.push("save");
      },
      sleep: async (ms) => {
        if (events.length === 1) clock += 86_100_000;
        else if (ms === 1000) events.push("retry");
        else stop.abort();
      },
    },
  );
  assert.deepEqual(events, ["old", "renew", "retry", "renew", "save", "new"]);
});

test("sleeping during a poll lets a legacy desktop renew on wake", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const stop = new AbortController();
  const requests = [];
  const origin = await serverFor(t, (req, _body, res) => {
    requests.push(req.headers.authorization);
    if (requests.length === 1) {
      now += 2 * 86_400_000;
      res.statusCode = 401;
    } else stop.abort();
    return {};
  });
  const record = {
    workspace: "team",
    provider: "chatgpt",
    url: origin + "/api/assistant-helper",
    token: workerToken,
    expires: now + 86_400_000,
  };
  await serve(
    record,
    {},
    AbortSignal.any([stop.signal, AbortSignal.timeout(4000)]),
    {
      sessionFetch: async (_url, init) => {
        assert.deepEqual(JSON.parse(init.body), {
          provider: "chatgpt",
          previousToken: workerToken,
        });
        return Response.json({
          token: replacementToken,
          connectionId,
          expiresIn: 86_400,
        });
      },
      save: async () => {
        requests.push("saved " + record.connectionId);
      },
    },
  );
  assert.deepEqual(requests, [
    "Bearer " + workerToken,
    "saved " + connectionId,
    "Bearer " + replacementToken,
  ]);
});

test("an old desktop session cannot re-pair a revoked device", async () => {
  const record = {
    workspace: "team",
    provider: "chatgpt",
    url: "https://hub.example/api/assistant-helper",
    token: workerToken,
    expires: Date.now() - 1,
  };
  let requests = 0;
  await serve(record, {}, AbortSignal.timeout(1000), {
    sessionFetch: async (_url, init) => {
      requests++;
      assert.deepEqual(JSON.parse(init.body), {
        provider: "chatgpt",
        previousToken: workerToken,
      });
      return new Response(null, { status: 409 });
    },
    save: () => assert.fail("A revoked connection must not be saved"),
  });
  assert.equal(requests, 1);
  assert.equal(record.token, workerToken);
});

test("sign-out cancels an in-flight renewal before it can save or start polling", async () => {
  const stop = new AbortController();
  const record = {
    workspace: "team",
    provider: "chatgpt",
    url: "https://hub.example/api/assistant-helper",
    connectionId,
    token: workerToken,
    expires: Date.now() - 1,
  };
  let writes = 0;
  await serve(record, {}, stop.signal, {
    sessionFetch: async () => {
      stop.abort();
      return Response.json({
        token: replacementToken,
        connectionId,
        expiresIn: 86_400,
      });
    },
    save: () => {
      writes++;
    },
  });
  assert.equal(writes, 0);
  assert.equal(record.token, workerToken);
});

test("pairing and polling refuse redirects", async (t) => {
  let hits = 0;
  const origin = await serverFor(t, (_req, _body, res) => {
    hits++;
    res.writeHead(307, { location: "/other" });
  });
  await assert.rejects(
    exchange(origin, onceToken, { action: "pair", provider: "chatgpt" }),
  );
  assert.equal(hits, 1);
});
