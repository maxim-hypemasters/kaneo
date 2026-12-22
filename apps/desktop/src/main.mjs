import {
  app,
  autoUpdater,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  shell,
} from "electron";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { registerSetup, start } from "./setup-protocol.mjs";
import { createTray, installMenu } from "./desktop-menu.mjs";
import { Lifecycle } from "./lifecycle.mjs";
import { Preferences } from "./preferences.mjs";
import { loadWorkspace } from "./load-workspace.mjs";
import { installChat } from "./chat-ipc.mjs";
import { Updates } from "./updates.mjs";
import { profileKey, serverOrigin, webAddress } from "./policy.mjs";

const file = (name) => join(import.meta.dirname, name);
const preference = join(app.getPath("userData"), "server.txt");
const mac = process.platform === "darwin";
let desktop;
let origin;

function makeWindow(options, partition, preload) {
  const context = session.fromPartition(partition);
  context.setPermissionCheckHandler(() => false);
  context.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  const window = new BrowserWindow({
    ...options,
    title: "HypeHub",
    backgroundColor: "#171717",
    webPreferences: {
      session: context,
      preload: file(preload),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      devTools: false,
      additionalArguments: origin ? ["--hypehub-origin=" + origin] : [],
    },
  });
  desktop.attach(window);
  return window;
}

function workspace(server, hidden = false) {
  origin = server;
  try {
    desktop.preferences.configure();
  } catch {
    // Login items can be unavailable on managed computers.
  }
  const window = makeWindow(
    {
      show: !hidden,
      width: 1280,
      height: 850,
      minWidth: 560,
      minHeight: 480,
    },
    "persist:workspace-" + profileKey(server),
    "preload.cjs",
  );
  installMenu(desktop, server, picker);
  installChat(window, server);
  const contents = window.webContents;
  // External sign-in redirects may render in this window, but those pages
  // have no native bridge. Never dispatch custom protocols to the OS.
  const guard = (event) => {
    try {
      const target = webAddress(event.url);
      if (target.protocol === "http:" && target.origin !== server)
        event.preventDefault();
    } catch {
      event.preventDefault();
    }
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.setWindowOpenHandler(({ url }) => {
    try {
      const target = webAddress(url);
      if (target.origin === server) {
        void window.loadURL(target.href).catch(() => {});
      } else if (target.protocol === "https:") {
        void dialog
          .showMessageBox(window, {
            type: "question",
            message: "Open " + target.origin + " in your browser?",
            buttons: ["Open", "Cancel"],
            cancelId: 1,
          })
          .then(
            ({ response }) => response === 0 && shell.openExternal(target.href),
          )
          .catch(() => {});
      }
    } catch {
      /* Unknown schemes stay blocked. */
    }
    return { action: "deny" };
  });
  contents.on("did-navigate", (_event, url) => {
    window.setTitle(
      new URL(url).origin === server ? "HypeHub" : new URL(url).origin,
    );
  });
  window.on("page-title-updated", (event, title) => {
    event.preventDefault();
    const url = new URL(contents.getURL());
    window.setTitle(url.origin === server ? title : url.origin);
  });
  void loadWorkspace(window, server, async () => {
    const { response } = await dialog.showMessageBox(window, {
      type: "warning",
      message: "Couldn’t open HypeHub",
      detail: "Check your connection and the address for " + server + ".",
      buttons: ["Retry", "Change server"],
      cancelId: 1,
    });
    if (window !== desktop.active || desktop.quitting) return;
    if (response === 0) workspace(server);
    else picker(server);
  });
}

function picker(previous = "") {
  origin = undefined;
  const window = makeWindow(
    {
      width: 500,
      height: 588,
      resizable: false,
      maximizable: false,
      ...(mac ? { titleBarStyle: "hiddenInset" } : {}),
    },
    "setup",
    "picker.cjs",
  );
  installMenu(desktop);
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const trusted = (event) =>
    event.sender === window.webContents &&
    event.senderFrame === window.webContents.mainFrame &&
    event.senderFrame.url === start;
  ipcMain.handle("server:saved", (event) => (trusted(event) ? previous : ""));
  ipcMain.handle("server:open", async (event, address) => {
    if (!trusted(event)) return false;
    try {
      const server = serverOrigin(address);
      await writeFile(preference, server, { mode: 0o600 });
      if (window === desktop.active) workspace(server);
      return true;
    } catch {
      return false;
    }
  });
  window.once("closed", () => {
    ipcMain.removeHandler("server:saved");
    ipcMain.removeHandler("server:open");
  });
  void window.loadURL(start);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (!mac) app.setAppUserModelId("com.hypemasters.hypehub");
  // Electron waits for the ESM entry point to finish before emitting ready.
  void app.whenReady().then(async () => {
    registerSetup();
    const preferences = new Preferences(app);
    desktop = new Lifecycle(app, preferences, createTray(), autoUpdater);
    // The updater is bundled only in signed releases, never in portable ZIPs.
    const client = file("../updater.cjs");
    if (app.isPackaged && existsSync(client)) {
      const updater = createRequire(import.meta.url)(client).autoUpdater;
      desktop.updates = new Updates(updater, mac ? autoUpdater : undefined);
      app.once("will-quit", () => desktop.updates.stop());
    }
    const saved = await readFile(preference, "utf8")
      .then(serverOrigin)
      .catch(() => "");
    if (saved) workspace(saved, desktop.startHidden);
    else picker();
    desktop.updates?.start();
  });
}
