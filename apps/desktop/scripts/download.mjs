import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import versions from "./versions.json" with { type: "json" };

async function integrity(file) {
  const hash = createHash("sha512");
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return "sha512-" + hash.digest("base64");
}

// Download the vendors' native npm artifacts without executing install scripts.
export async function download(target, provider) {
  const expected = versions.integrity[target]?.[provider];
  if (!expected) throw new Error("Unsupported provider or platform");
  const name = provider === "codex" ? "codex" : "claude-code-" + target;
  const org = provider === "codex" ? "@openai" : "@anthropic-ai";
  const version =
    provider === "codex" ? versions.codex + "-" + target : versions.claude;
  const tarball = name + "-" + version + ".tgz";
  const directory = ".cache/desktop";
  await mkdir(directory, { recursive: true });
  const file = join(directory, tarball);
  if ((await integrity(file).catch(() => "")) === expected) return file;
  const temp = file + "." + process.pid;
  try {
    const response = await fetch(
      `https://registry.npmjs.org/${org}/${name}/-/${tarball}`,
      {
        redirect: "error",
        signal: AbortSignal.timeout(600_000),
      },
    );
    if (!response.ok)
      throw new Error(`Could not fetch ${tarball} (${response.status})`);
    await pipeline(response.body, createWriteStream(temp, { flags: "wx" }));
    if ((await integrity(temp)) !== expected)
      throw new Error("Vendor package integrity mismatch");
    await rename(temp, file);
    return file;
  } finally {
    await rm(temp, { force: true });
  }
}
