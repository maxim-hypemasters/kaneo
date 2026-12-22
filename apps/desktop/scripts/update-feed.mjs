import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import metadata from "../package.json" with { type: "json" };
import { supportsRelease, updateArtifact } from "../src/update-artifact.mjs";
import versions from "./versions.json" with { type: "json" };

export function updateFeed(base, target) {
  if (!Object.hasOwn(versions.integrity, target))
    throw new Error("Unknown desktop target");
  if (!base || !URL.canParse(base))
    throw new Error("Set HYPEHUB_UPDATE_URL to the release directory");
  const url = new URL(base);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.href.includes("?") ||
    url.href.includes("#")
  )
    throw new Error(
      "Use an HTTPS update URL without credentials, query or hash",
    );
  url.pathname = url.pathname.replace(/\/+$/, "") + "/" + target + "/";
  return { provider: "generic", url: url.href };
}

export async function verifyFeed(resources, feed, windows) {
  const config = parse(
    await readFile(join(resources, "app-update.yml"), "utf8"),
  );
  if (config.provider !== feed.provider || config.url !== feed.url)
    throw new Error("Packaged update server does not match the release");
  // electron-updater skips Authenticode checks if publisherName is missing.
  if (
    windows &&
    ![config.publisherName]
      .flat()
      .some((name) => typeof name === "string" && name.trim())
  )
    throw new Error("The Windows release needs a signing publisher");
}

// Only expose the installer, block map and matching manifest for upload.
export async function collectRelease(dir, out, target) {
  const mac = target.startsWith("darwin-");
  const manifest = mac ? "latest-mac.yml" : "latest.yml";
  const archive = updateArtifact(metadata.version, target);
  const info = parse(await readFile(join(dir, manifest), "utf8"));
  const file = info.files?.[0];
  if (info.version !== metadata.version || !supportsRelease(info, target))
    throw new Error("Update manifest does not match this desktop build");
  const hash = createHash("sha512");
  for await (const data of createReadStream(join(dir, archive)))
    hash.update(data);
  if (hash.digest("base64") !== file.sha512)
    throw new Error("Release checksum mismatch");
  const blockmap = archive + ".blockmap";
  if (!(await stat(join(dir, blockmap))).size)
    throw new Error("Empty release block map");
  const dest = join(out, "releases", metadata.version, target);
  await mkdir(dest, { recursive: true });
  for (const name of [archive, blockmap, manifest])
    await rename(join(dir, name), join(dest, name));
  return dest;
}
