import { app, dialog } from "electron";

const labels = {
  idle: "Check for Updates…",
  checking: "Checking for Updates…",
  downloading: "Downloading Update…",
  ready: "Restart to Update…",
  installing: "Installing Update…",
};

export function updateItem(desktop) {
  const { updates } = desktop;
  if (!updates) return [];
  return [
    { type: "separator" },
    {
      id: "update",
      label: labels[updates.state],
      click: () => {
        if (updates.state === "ready") void promptRestart(desktop);
        else void updates.check(true);
      },
    },
  ];
}

async function promptRestart(desktop) {
  desktop.show();
  const { response } = await dialog.showMessageBox(desktop.active, {
    type: "info",
    message: "A HypeHub update is ready",
    detail:
      "Restarting pauses personal chat. You can also keep working and the update will install when you quit HypeHub.",
    buttons: ["Restart to Update", "Later"],
    cancelId: 1,
    defaultId: 1,
    noLink: true,
  });
  if (response === 0 && !desktop.quitting) desktop.updates.restart();
}

export function watchUpdates(desktop, menus) {
  const { updates, active } = desktop;
  if (!updates) return;
  function sync() {
    for (const menu of menus) {
      const item = menu?.getMenuItemById("update");
      if (!item) continue;
      item.label = labels[updates.state];
      item.enabled = updates.state === "idle" || updates.state === "ready";
    }
  }
  function result(status) {
    if (desktop.quitting || active.isDestroyed()) return;
    if (status === "ready") {
      void promptRestart(desktop);
      return;
    }
    const failed = status === "failed";
    desktop.show();
    void dialog.showMessageBox(active, {
      type: failed ? "warning" : "info",
      message: failed ? "Couldn’t update HypeHub" : "HypeHub is up to date",
      detail: failed
        ? "Check your connection and try again later. HypeHub will also retry automatically."
        : "You’re running version " + app.getVersion() + ".",
    });
  }
  sync();
  updates.on("change", sync);
  updates.on("result", result);
  active.once("closed", () => {
    updates.off("change", sync);
    updates.off("result", result);
  });
}
