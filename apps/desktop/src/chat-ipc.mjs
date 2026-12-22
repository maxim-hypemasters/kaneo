import { app, dialog, ipcMain, safeStorage } from "electron";
import { Connections } from "./connections.mjs";
import { settingsPath, trustedFrame } from "./policy.mjs";

async function confirm(window, origin, provider, api, signedIn) {
  const name = provider === "chatgpt" ? "Codex with ChatGPT" : "Claude Code";
  const host = origin === api ? origin : origin + "\nAPI  " + api;
  const { response } = await dialog.showMessageBox(window, {
    type: "question",
    message: "Connect " + name + "?",
    detail:
      host +
      "\n\nOnly continue if you trust this HypeHub server. Your chats and the workspace information needed to answer them will go to " +
      name +
      " using your own account. Your sign-in stays on this computer. Desktop renews the connection automatically while you’re signed in to HypeHub.",
    buttons: signedIn
      ? ["Use signed-in account", "Sign in again", "Cancel"]
      : ["Continue to sign in", "Cancel"],
    cancelId: signedIn ? 2 : 1,
    defaultId: 0,
    noLink: true,
  });
  if (signedIn && response === 0) return "reuse";
  return response === (signedIn ? 1 : 0) ? "login" : "cancel";
}

export function installChat(window, origin) {
  let current;
  const accepts = (event, settingsOnly) =>
    !window.isDestroyed() &&
    trustedFrame(event, window.webContents, origin, settingsOnly);
  function identify(event, userId, endpoint) {
    if (!accepts(event, false)) return;
    if (current && current.userId === userId && current.url === endpoint)
      return;
    void current?.close(true);
    current = undefined;
    if (!userId) return;
    try {
      current = new Connections({
        origin,
        userId,
        endpoint,
        resources: process.resourcesPath,
        userData: app.getPath("userData"),
        encryption: safeStorage,
        sessionFetch: (url, init) =>
          window.webContents.session.fetch(url, init),
        confirm: (...args) => confirm(window, origin, ...args),
      });
    } catch {
      // Reject invalid session identities and unsafe API origins.
    }
  }
  function cancel(event) {
    if (accepts(event)) current?.cancel();
  }
  ipcMain.on("chat:identify", identify);
  ipcMain.on("chat:cancel", cancel);
  for (const method of ["prepare", "attach", "disconnect"]) {
    ipcMain.handle("chat:" + method, async (event, ...args) => {
      if (!accepts(event) || !current) return false;
      try {
        const result = await current[method](...args);
        return method === "disconnect" ? true : result;
      } catch {
        // Child-process errors can include provider output. Never forward them.
        return false;
      }
    });
  }
  window.webContents.on("did-start-navigation", (details) => {
    if (!details.isMainFrame) return;
    if (
      !details.isSameDocument ||
      new URL(details.url).pathname !== settingsPath
    )
      current?.cancel();
  });
  window.webContents.on("render-process-gone", () => {
    current?.close();
    current = undefined;
  });
  window.once("closed", () => {
    current?.close();
    ipcMain.removeListener("chat:identify", identify);
    ipcMain.removeListener("chat:cancel", cancel);
    for (const name of ["prepare", "attach", "disconnect"])
      ipcMain.removeHandler("chat:" + name);
  });
}
