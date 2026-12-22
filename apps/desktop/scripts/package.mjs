import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { packager } from "@electron/packager";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
import metadata from "../package.json" with { type: "json" };
import versions from "./versions.json" with { type: "json" };
import { installResources, stageApp } from "./stage.mjs";

const release = process.argv[2] === "--release";
const target =
  process.argv[release ? 3 : 2] ?? process.platform + "-" + process.arch;
if (!Object.hasOwn(versions.integrity, target))
  throw new Error("Choose darwin-arm64, darwin-x64, win32-x64 or win32-arm64");
const [platform, arch] = target.split("-");
const mac = platform === "darwin";
if (mac && process.platform !== "darwin")
  throw new Error("Build macOS apps on a Mac.");

const out = resolve("dist");
await mkdir(out, { recursive: true });
const temp = await mkdtemp(join(out, "stage-"));
try {
  await stageApp(temp);
  if (release) {
    const { packageRelease } = await import("./release.mjs");
    await packageRelease(temp, out, platform, arch);
  } else {
    await packagePreview(temp);
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}

async function packagePreview(temp) {
  const [folder] = await packager({
    dir: temp,
    // A previous desktop version may still be running from its build folder.
    out: join(out, metadata.version),
    name: metadata.productName,
    platform,
    arch,
    appBundleId: "com.hypemasters.hypehub",
    appVersion: metadata.version,
    electronVersion: versions.electron,
    icon: resolve("assets/HypeHub"),
    asar: true,
    overwrite: true,
    prune: false,
    ...(mac ? { osxSign: false } : {}),
  });
  const app = join(folder, mac ? "HypeHub.app" : "HypeHub.exe");
  await flipFuses(app, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: mac,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
  });
  const resources = mac
    ? join(app, "Contents", "Resources")
    : join(folder, "resources");
  await installResources(resources, platform, arch);
  const archive = join(
    out,
    "HypeHub-" +
      metadata.version +
      "-" +
      (mac ? "macOS" : "Windows") +
      "-" +
      arch +
      ".zip",
  );
  if (mac) {
    // Local builds carry an ad-hoc signature. Sign only the shell, leaving
    // the vendors' binaries and their own signatures untouched.
    execFileSync("codesign", [
      "--force",
      "--sign",
      "-",
      "--timestamp=none",
      app,
    ]);
    execFileSync("codesign", ["--verify", "--strict", app]);
    execFileSync("ditto", ["-c", "-k", "--keepParent", app, archive]);
  } else {
    execFileSync("tar", ["-a", "-cf", archive, "."], { cwd: folder });
  }
  console.log("Packaged", archive);
}
