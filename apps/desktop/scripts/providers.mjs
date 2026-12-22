import { execFileSync } from "node:child_process";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { download } from "./download.mjs";

// Keep native executables outside app.asar. Neither provider needs a JS
// wrapper, a system Node installation, or a shell on the user's PATH.
export async function installProviders(resources, platform, arch) {
  const target = platform + "-" + arch;
  const win = platform === "win32";
  const triple =
    (arch === "arm64" ? "aarch64" : "x86_64") +
    (win ? "-pc-windows-msvc" : "-apple-darwin");
  const vendor = "package/vendor/" + triple;
  const codex = join(resources, "providers", "codex");
  const claude = join(resources, "providers", "claude", "bin");
  await mkdir(codex, { recursive: true });
  await mkdir(claude, { recursive: true });
  execFileSync("tar", [
    "-xzf",
    await download(target, "codex"),
    "-C",
    codex,
    "--strip-components",
    "3",
    vendor + "/bin/codex" + (win ? ".exe" : ""),
    ...(win
      ? [
          vendor + "/codex-resources/codex-command-runner.exe",
          vendor + "/codex-resources/codex-windows-sandbox-setup.exe",
        ]
      : []),
  ]);
  await copyFile("assets/CODEX-LICENSE", join(codex, "LICENSE"));
  await copyFile("assets/CODEX-NOTICE", join(codex, "NOTICE"));
  execFileSync("tar", [
    "-xzf",
    await download(target, "claude"),
    "-C",
    claude,
    "--strip-components",
    "1",
  ]);
}
