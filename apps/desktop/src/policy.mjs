import { createHash } from "node:crypto";

export const settingsPath = "/dashboard/settings/account/ai-providers";

export function identifier(value) {
  if (typeof value !== "string" || !/^[\w-]{1,160}$/.test(value))
    throw new Error("Invalid ID");
  return value;
}

export function profileKey(...scope) {
  return createHash("sha256").update(JSON.stringify(scope)).digest("hex");
}

export function webAddress(value) {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Invalid URL");
  const url = new URL(value);
  const local =
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.username || url.password || (!local && url.protocol !== "https:"))
    throw new Error("Unsafe URL");
  return url;
}

export function serverOrigin(value) {
  const url = webAddress(value);
  if (url.href !== url.origin + "/")
    throw new Error("Enter just the server address");
  return url.origin;
}

export function chatEndpoint(value, origin) {
  const url = webAddress(value);
  if (
    url.search ||
    url.hash ||
    !url.pathname.endsWith("/api/assistant-helper") ||
    (url.protocol === "http:" && !origin.startsWith("http:"))
  )
    throw new Error("Invalid chat endpoint");
  return url.href;
}

// Only the selected server's main frame may request native actions.
export function trustedFrame(event, contents, origin, settingsOnly = true) {
  const frame = event.senderFrame;
  if (
    !origin ||
    !frame ||
    event.sender !== contents ||
    frame !== contents.mainFrame
  )
    return false;
  const url = new URL(frame.url);
  return (
    url.origin === origin &&
    url.protocol.startsWith("http") &&
    (!settingsOnly || url.pathname === settingsPath)
  );
}
