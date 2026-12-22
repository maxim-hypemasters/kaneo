import { execFileSync } from "node:child_process";
import { copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { Arch, build, Platform } from "electron-builder";
import { build as bundle } from "esbuild";
import metadata from "../package.json" with { type: "json" };
import { updateArtifact } from "../src/update-artifact.mjs";
import { installResources } from "./stage.mjs";
import { collectRelease, updateFeed, verifyFeed } from "./update-feed.mjs";
import versions from "./versions.json" with { type: "json" };

export async function bundleUpdater(project) {
  const entry = createRequire(import.meta.url).resolve("electron-updater");
  await bundle({
    entryPoints: [entry],
    platform: "node",
    format: "cjs",
    bundle: true,
    external: ["electron"],
    outfile: join(project, "desktop", "updater.cjs"),
  });
  await copyFile(
    join(dirname(entry), "..", "LICENSE"),
    join(project, "desktop", "UPDATER-LICENSE"),
  );
}

export function releaseConfig(output, platform, arch, feed) {
  const mac = platform === "darwin";
  return {
    appId: "com.hypemasters.hypehub",
    electronVersion: versions.electron,
    electronUpdaterCompatibility: ">= 6.0.0",
    directories: { output },
    npmRebuild: false,
    asar: true,
    forceCodeSigning: true,
    publish: feed,
    artifactName: updateArtifact(metadata.version, platform + "-" + arch),
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      onlyLoadAppFromAsar: true,
      enableEmbeddedAsarIntegrityValidation: true,
      grantFileProtocolExtraPrivileges: false,
      enableCookieEncryption: true,
    },
    mac: {
      icon: resolve("assets/HypeHub.icns"),
      hardenedRuntime: true,
      signIgnore: ["/Resources/providers/"],
      notarize: true,
    },
    win: {
      icon: resolve("assets/HypeHub.ico"),
      verifyUpdateCodeSignature: true,
    },
    nsis: {
      oneClick: true,
      perMachine: false,
      deleteAppDataOnUninstall: false,
    },
    afterPack: async ({ packager, appOutDir }) => {
      // Copy after electron-builder's resource transform to preserve vendor signatures.
      await installResources(
        packager.getResourcesDir(appOutDir),
        platform,
        arch,
      );
    },
    afterSign: async ({ packager, appOutDir }) => {
      await verifyFeed(packager.getResourcesDir(appOutDir), feed, !mac);
      if (mac) {
        const app = join(appOutDir, "HypeHub.app");
        execFileSync("codesign", ["--verify", "--deep", "--strict", app]);
        execFileSync("xcrun", ["stapler", "validate", app]);
      }
    },
  };
}

export async function packageRelease(projectDir, out, platform, arch) {
  if (platform !== process.platform)
    throw new Error("Build signed releases on their target operating system");
  const target = platform + "-" + arch;
  const feed = updateFeed(process.env.HYPEHUB_UPDATE_URL, target);
  const mac = platform === "darwin";
  const output = join(projectDir, "artifacts");
  await bundleUpdater(projectDir);
  await build({
    projectDir,
    targets: (mac ? Platform.MAC : Platform.WINDOWS).createTarget(
      mac ? "zip" : "nsis",
      Arch[arch],
    ),
    publish: "never",
    config: releaseConfig(output, platform, arch, feed),
  });
  console.log("Release ready in", await collectRelease(output, out, target));
}
