import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { complete, parseCode } from "../apps/web/public/hypehub-chat.mjs";

test("pairing accepts TLS or loopback only and keeps the code out of URLs", () => {
  const token = "kac_" + "x".repeat(43);
  const suffix = "/api/assistant-helper#chatgpt." + token;
  for (const base of [
    "https://example.org",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]) {
    const parsed = parseCode(base + suffix);
    assert.equal(parsed.url.href, base + "/api/assistant-helper");
    assert.equal(parsed.token, token);
    assert.equal(parsed.provider, "chatgpt");
  }
  for (const base of [
    "https://foo:bar@example.org",
    "http://localhost.example.org",
    "file:///tmp",
  ]) {
    assert.throws(() => parseCode(base + suffix));
  }
  assert.throws(() => parseCode("https://example.org" + suffix.slice(0, -1)));
});

async function withFakeCli(provider, login) {
  const bin = await mkdtemp(join(tmpdir(), "chat-helper-test-"));
  const previous = process.env.PATH;
  const cli = provider === "chatgpt" ? "codex" : "claude";
  const script = `#!${process.execPath}
 const assert=require("node:assert/strict");
 const args=process.argv.slice(2);
 if(args.includes("status")){
   console.error(${JSON.stringify(cli)}==="codex"?${JSON.stringify(login)}:"");
   if(${JSON.stringify(cli)}==="claude") console.log(JSON.stringify({loggedIn:true,authMethod:${JSON.stringify(login)}}));
 } else {
   assert.equal(process.env.OPENAI_API_KEY,undefined);
   assert.equal(process.env.ANTHROPIC_API_KEY,undefined);
   assert.equal(args.join(" ").includes("sensitive question"),false);
   assert.match(require("node:fs").readFileSync(0,"utf8"),/sensitive question/);
   const reply={content:"",calls:[{name:"list_projects",arguments:"{}"}]};
   if(${JSON.stringify(cli)}==="codex"){
     assert(args.includes("--ignore-user-config") && args.includes("read-only") && args.includes("shell_tool"));
     assert(args.includes("--output-schema"));
     assert(args.includes("--output-last-message"));
     require("node:fs").writeFileSync(args[args.indexOf("--output-last-message")+1], JSON.stringify(reply));
     console.log("CLI status");
   }else{
     assert(args.includes("--restricted") && args.includes("--strict-mcp-config"));
     assert.equal(args[args.indexOf("--tools")+1],"");
     console.log(JSON.stringify({structured_output:reply}));
   }
 }`;
  try {
    await writeFile(join(bin, cli), script, { mode: 0o700 });
    process.env.PATH = bin;
    return await complete(
      provider,
      "sensitive question",
      new AbortController().signal,
    );
  } finally {
    process.env.PATH = previous;
    await rm(bin, { recursive: true, force: true });
  }
}

test(
  "the two CLIs return HypeHub steps and reject API-key sessions",
  { skip: process.platform === "win32" },
  async () => {
    for (const [provider, login] of [
      ["chatgpt", "Logged in using ChatGPT"],
      ["claude", "claude.ai"],
    ]) {
      const reply = await withFakeCli(provider, login);
      assert.deepEqual(reply.calls, [
        { name: "list_projects", arguments: "{}" },
      ]);
      await assert.rejects(
        withFakeCli(provider, "api_key"),
        /Sign in with your subscription/,
      );
    }
  },
);
