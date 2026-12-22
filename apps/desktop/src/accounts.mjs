import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { accountAction, checkLogin } from "../../web/public/hypehub-chat.mjs";
import { profileKey } from "./policy.mjs";

export function providerRuntime(resources, directory, workspaceId, provider) {
  if (provider !== "chatgpt" && provider !== "claude")
    throw new Error("Unknown provider");
  const binary = provider === "chatgpt" ? "codex" : "claude";
  const file = binary + (process.platform === "win32" ? ".exe" : "");
  return {
    file: join(resources, "providers", binary, "bin", file),
    profile: join(directory, profileKey(workspaceId), binary),
  };
}

export async function authorize(provider, runtime, signal, confirm) {
  await mkdir(runtime.profile, { mode: 0o700, recursive: true });
  const signedIn = await checkLogin(
    provider,
    runtime.profile,
    signal,
    runtime,
  ).then(
    () => true,
    () => false,
  );
  signal.throwIfAborted();
  const choice = await confirm(signedIn);
  signal.throwIfAborted();
  if (choice === "login") {
    await accountAction(provider, "login", signal, runtime);
    return true;
  }
  return choice === "reuse" && signedIn;
}
