import { app, dialog, Menu, nativeImage, Tray } from "electron";
import { join } from "node:path";
import { settingsPath } from "./policy.mjs";
import { updateItem, watchUpdates } from "./update-menu.mjs";

const mac = process.platform === "darwin";

export function createTray() {
  try {
    const file = mac ? "HypeHubTemplate.png" : "HypeHub.ico";
    const icon = nativeImage.createFromPath(join(process.resourcesPath, file));
    if (icon.isEmpty()) return null;
    if (mac) icon.setTemplateImage(true);
    const tray = new Tray(icon);
    tray.setToolTip("HypeHub");
    return tray;
  } catch {
    // If the system tray is unavailable, don't hide an unreachable window.
    return null;
  }
}

export function installMenu(desktop, server, changeServer) {
  const { active: window, preferences, tray } = desktop;
  const loginLabel = mac ? "Open at Login" : "Start with Windows";
  const quit = { label: "Quit HypeHub", click: () => app.quit() };
  function showPage(path) {
    desktop.show();
    void window.loadURL(server + path).catch(() => {});
  }
  const items = server
    ? [
        {
          label: "Workspace",
          accelerator: "CmdOrCtrl+1",
          click: () => showPage("/dashboard"),
        },
        {
          label: "AI providers…",
          accelerator: "CmdOrCtrl+,",
          click: () => showPage(settingsPath),
        },
        { type: "separator" },
        { label: "Change server…", click: () => changeServer(server) },
        { type: "separator" },
      ]
    : [];

  function failed(detail) {
    desktop.show();
    void dialog.showMessageBox(window, {
      type: "warning",
      message: "Couldn’t update HypeHub preferences",
      detail,
    });
  }
  const controls = [
    {
      id: "login",
      type: "checkbox",
      label: loginLabel,
      enabled: preferences.supported,
      click: ({ checked }) => {
        try {
          if (!preferences.setLogin(checked))
            failed(
              mac
                ? "Check HypeHub in System Settings → General → Login Items & Extensions."
                : "Check HypeHub in Settings → Apps → Startup.",
            );
        } catch {
          failed(
            "Check your login settings and the location of the HypeHub app.",
          );
        }
        sync();
      },
    },
    {
      id: "background",
      type: "checkbox",
      label: "Keep Running When Window Closes",
      enabled: !!tray,
      click: ({ checked }) => {
        preferences.background = checked;
        try {
          preferences.save();
          if (!checked && !window.isVisible()) desktop.show();
        } catch {
          preferences.background = !checked;
          failed("Check that you can save settings on this computer.");
        }
        sync();
      },
    },
  ];
  const file = Menu.buildFromTemplate([
    ...items,
    ...controls,
    ...updateItem(desktop),
    { type: "separator" },
    { role: "close" },
    ...(!mac ? [{ ...quit, accelerator: "Ctrl+Q" }] : []),
  ]);
  const context =
    tray &&
    Menu.buildFromTemplate([
      { label: "Open HypeHub", click: () => desktop.show() },
      { type: "separator" },
      ...controls,
      ...updateItem(desktop),
      { type: "separator" },
      quit,
    ]);
  function sync() {
    const state = preferences.status();
    for (const menu of [file, context]) {
      if (!menu) continue;
      const login = menu.getMenuItemById("login");
      login.checked = !!state.enabled;
      login.label =
        state.status === "requires-approval"
          ? loginLabel + " (Needs Approval)"
          : loginLabel;
      menu.getMenuItemById("background").checked = !!desktop.canHide;
    }
  }
  sync();
  watchUpdates(desktop, [file, context]);
  file.on("menu-will-show", sync);
  context?.on("menu-will-show", sync);
  tray?.setContextMenu(context);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: "appMenu" }] : []),
      { label: "File", submenu: file },
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
}
