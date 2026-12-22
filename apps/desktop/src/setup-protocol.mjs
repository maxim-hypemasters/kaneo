import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { protocol, session } from "electron";

export const start = "hypehub://setup/index.html";

protocol.registerSchemesAsPrivileged([
  { scheme: "hypehub", privileges: { standard: true, secure: true } },
]);

// Serve the picker only in its isolated session. Neither the remote web app
// nor the picker gets access to arbitrary file:// URLs.
export function registerSetup() {
  const assets = new Map([
    ["/index.html", "text/html; charset=utf-8"],
    ["/open.js", "text/javascript"],
    ["/style.css", "text/css"],
    ["/logo-light.svg", "image/svg+xml"],
    ["/logo-dark.svg", "image/svg+xml"],
  ]);
  session.fromPartition("setup").protocol.handle("hypehub", async (request) => {
    const url = new URL(request.url);
    const type = assets.get(url.pathname);
    if (!type || url.host !== "setup")
      return new Response(null, { status: 404 });
    const asset = join(import.meta.dirname, "start", url.pathname.slice(1));
    return new Response(await readFile(asset), {
      headers: { "Content-Type": type },
    });
  });
}
