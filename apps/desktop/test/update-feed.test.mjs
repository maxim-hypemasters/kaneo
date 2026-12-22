import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stringify } from "yaml";
import metadata from "../package.json" with { type: "json" };
import { bundleUpdater, releaseConfig } from "../scripts/release.mjs";
import {
  collectRelease,
  updateFeed,
  verifyFeed,
} from "../scripts/update-feed.mjs";
import { supportsRelease } from "../src/update-artifact.mjs";
import { Updates } from "../src/updates.mjs";

const base = "https://downloads.example.com/desktop";
const payload = Buffer.from("test release");
const sha512 = createHash("sha512").update(payload).digest("base64");

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), "hypehub-feed-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("release configuration requires a credential-free HTTPS directory and known target", () => {
  for (const url of [
    undefined,
    "",
    "http://localhost",
    "file:///tmp",
    "https://user:pw@host",
    base + "?token=secret",
    base + "#test",
  ])
    assert.throws(() => updateFeed(url, "win32-x64"));
  assert.throws(() => updateFeed(base, "linux-arm64"));
  for (const platform of ["win32", "darwin"]) {
    for (const arch of ["x64", "arm64"]) {
      const target = platform + "-" + arch;
      const feed = updateFeed(base + "/", target);
      assert.deepEqual(feed, {
        provider: "generic",
        url: base + "/" + target + "/",
      });
      const config = releaseConfig("artifacts", platform, arch, feed);
      assert.equal(config.forceCodeSigning, true);
      assert.equal(config.win.verifyUpdateCodeSignature, true);
      assert.equal(config.mac.notarize, true);
      assert.equal(config.electronFuses.onlyLoadAppFromAsar, true);
      assert.equal(
        config.electronFuses.enableEmbeddedAsarIntegrityValidation,
        true,
      );
    }
  }
});

test("a manifest cannot switch hosts, targets or use a web installer", () => {
  const target = "darwin-arm64";
  const url = "HypeHub-1.2.3-darwin-arm64.zip";
  const info = { version: "1.2.3", files: [{ url, sha512 }] };
  assert.equal(supportsRelease(info, target), true);
  assert.throws(() => supportsRelease(info, "darwin-x64"));
  for (const invalid of [
    { files: [{ url }] },
    { files: [{ url: base + "/" + url, sha512 }] },
    { files: [{ url: "../" + url, sha512 }] },
    { files: [...info.files, ...info.files] },
    { packages: { arm64: { path: url } } },
  ])
    assert.throws(() => supportsRelease({ ...info, ...invalid }, target));
});

test("missing Windows publisher and mismatched packaged feeds fail the build", async (t) => {
  const dir = await directory(t);
  const feed = updateFeed(base, "win32-x64");
  await writeFile(join(dir, "app-update.yml"), stringify(feed));
  await assert.rejects(verifyFeed(dir, feed, true), /publisher/);
  await assert.rejects(
    verifyFeed(dir, updateFeed(base, "darwin-x64"), false),
    /server/,
  );
});

for (const [target, manifest, ext] of [
  ["darwin-arm64", "latest-mac.yml", ".zip"],
  ["win32-x64", "latest.yml", ".exe"],
]) {
  test(target + " exports only the verified upload files", async (t) => {
    const dir = await directory(t);
    const archive = "HypeHub-" + metadata.version + "-" + target + ext;
    const info = {
      version: metadata.version,
      files: [{ url: archive, sha512 }],
    };
    await writeFile(join(dir, manifest), stringify(info));
    await writeFile(join(dir, archive + ".blockmap"), "map");
    await writeFile(join(dir, "builder-debug.yml"), "local only");
    await writeFile(join(dir, archive), "truncated");
    await assert.rejects(collectRelease(dir, dir, target), /checksum/);
    await writeFile(join(dir, archive), payload);
    const out = await collectRelease(dir, dir, target);
    assert.deepEqual(
      (await readdir(out)).sort(),
      [archive, archive + ".blockmap", manifest].sort(),
    );
  });
}

test("bundled updater reads the Windows feed, checks the publisher and stages only a newer release", async (t) => {
  const dir = await directory(t);
  await bundleUpdater(dir);
  const { NsisUpdater } = createRequire(import.meta.url)(
    join(dir, "desktop", "updater.cjs"),
  );
  const feed = updateFeed(base, "win32-x64");
  const appUpdateConfigPath = join(dir, "app-update.yml");
  await writeFile(
    appUpdateConfigPath,
    stringify({
      ...feed,
      publisherName: ["HypeHub Test"],
      updaterCacheDirName: "updater",
    }),
  );
  await verifyFeed(dir, feed, true);
  let onQuit;
  const client = new NsisUpdater(null, {
    isPackaged: true,
    version: "1.0.0",
    userDataPath: dir,
    baseCachePath: dir,
    appUpdateConfigPath,
    whenReady: async () => {},
    onQuit: (cb) => {
      onQuit = cb;
    },
  });
  client._testOnlyOptions = { platform: "win32" };
  client.disableDifferentialDownload = true;
  let version;
  const requests = [];
  const downloads = [];
  client.httpExecutor = {
    request: async (options) => {
      requests.push(options.path.split("?")[0]);
      return stringify({
        version,
        files: [{ url: "HypeHub-" + version + "-win32-x64.exe", sha512 }],
      });
    },
    download: async (url, file, options) => {
      downloads.push([url.href, options.sha512]);
      await writeFile(file, payload);
    },
  };
  const publishers = [];
  client.verifyUpdateCodeSignature = async (names) => {
    publishers.push(names);
    return publishers.length === 1 ? "Wrong publisher" : null;
  };
  const updates = new Updates(client, undefined, "win32-x64");
  const results = [];
  updates.on("result", (result) => results.push(result));
  for (version of ["0.9.0", "1.0.0", "1.1.0-beta.1"]) await updates.check(true);
  assert.deepEqual(results, ["current", "current", "current"]);
  assert.deepEqual(downloads, []);
  version = "1.1.0";
  await updates.check(true);
  assert.equal(results.at(-1), "failed");
  assert.equal(onQuit, undefined);
  await updates.check(true);
  assert.equal(updates.state, "ready");
  assert.equal(typeof onQuit, "function");
  assert.deepEqual(await readFile(client.installerPath), payload);
  assert.deepEqual(publishers, [["HypeHub Test"], ["HypeHub Test"]]);
  assert.deepEqual(requests, Array(5).fill("/desktop/win32-x64/latest.yml"));
  assert.deepEqual(
    downloads,
    Array(2).fill([feed.url + "HypeHub-1.1.0-win32-x64.exe", sha512]),
  );
  // Exercise the real quit handler without executing an installer.
  const installs = [];
  client.doInstall = ({ isSilent, isForceRunAfter }) => {
    installs.push({ isSilent, isForceRunAfter });
    return true;
  };
  onQuit(1);
  assert.deepEqual(installs, []);
  onQuit(0);
  assert.deepEqual(installs, [{ isSilent: true, isForceRunAfter: false }]);
});
