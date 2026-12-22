import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { Lifecycle } from "../src/lifecycle.mjs";
import { loadWorkspace } from "../src/load-workspace.mjs";
import { loginFlag } from "../src/preferences.mjs";

function mockWindow() {
  const window = Object.assign(new EventEmitter(), {
    visible: true,
    closed: false,
    minimized: false,
    isDestroyed: () => window.closed,
    isVisible: () => window.visible,
    isMinimized: () => window.minimized,
    restore() {
      window.minimized = false;
    },
    focus() {
      window.focused = true;
    },
    show() {
      window.visible = true;
      window.emit("show");
    },
    hide() {
      window.visible = false;
    },
    close() {
      let prevent = false;
      window.emit("close", {
        preventDefault: () => {
          prevent = true;
        },
      });
      if (!prevent) window.destroy();
    },
    destroy() {
      window.closed = true;
      window.emit("closed");
    },
  });
  return window;
}

function fixture({
  background = true,
  withTray = true,
  windows = false,
  loginLaunch = true,
} = {}) {
  const app = new EventEmitter();
  const autoUpdater = new EventEmitter();
  const tray = withTray
    ? Object.assign(new EventEmitter(), {
        isDestroyed: () => !!tray.destroyed,
        destroy: () => {
          tray.destroyed = true;
        },
      })
    : null;
  const desktop = new Lifecycle(
    app,
    { background, windows, loginLaunch },
    tray,
    autoUpdater,
  );
  const window = mockWindow();
  desktop.attach(window);
  return { window, desktop, tray, app, autoUpdater };
}

test("an updater restart bypasses close-to-tray before the usual quit event", () => {
  const { window, autoUpdater } = fixture();
  autoUpdater.emit("before-quit-for-update");
  window.close();
  assert.equal(window.closed, true);
});

test("close hides the workspace without ending chat, then Dock and manual launches reopen the same window", () => {
  const { window, desktop, app, tray } = fixture();
  assert.equal(desktop.startHidden, true);
  window.close();
  assert.equal(window.visible, false);
  assert.equal(window.closed, false);
  app.emit("second-instance", {}, ["HypeHub", loginFlag]);
  assert.equal(window.visible, false);
  app.emit("activate");
  assert.equal(window.visible, true);
  window.close();
  app.emit("second-instance", {}, ["HypeHub"]);
  assert.equal(window.visible, true);
  assert.equal(desktop.active, window);
  app.emit("before-quit");
  window.close();
  app.emit("will-quit");
  assert.equal(window.closed, true);
  assert.equal(tray.destroyed, true);
});

test("the Windows tray restores a minimized window and shutdown bypasses close-to-tray", () => {
  const { window, desktop, tray } = fixture({
    windows: true,
    loginLaunch: false,
  });
  assert.equal(desktop.startHidden, false);
  window.minimized = true;
  window.close();
  tray.emit("click");
  assert.equal(window.minimized, false);
  assert.equal(window.visible, true);
  assert.equal(window.focused, true);
  window.emit("session-end");
  window.close();
  assert.equal(window.closed, true);
});

test("a disabled background preference or missing tray never strands a hidden app", () => {
  for (const options of [{ background: false }, { withTray: false }]) {
    const { window, desktop } = fixture(options);
    assert.equal(desktop.startHidden, false);
    window.close();
    assert.equal(window.closed, true);
    assert.equal(desktop.active, undefined);
  }
});

test("changing servers destroys the old session even when close normally hides", () => {
  const { window, desktop } = fixture();
  const replacement = mockWindow();
  desktop.attach(replacement);
  assert.equal(window.closed, true);
  assert.equal(desktop.active, replacement);
  replacement.close();
  assert.equal(replacement.visible, false);
});

test("an offline login retries in the background and cancels retries on close or open", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const window = mockWindow();
  let loads = 0;
  let dialogs = 0;
  window.loadURL = async (url) => {
    assert.equal(url, "https://hub.example/dashboard");
    loads++;
    throw new Error("Offline");
  };
  window.hide();
  await loadWorkspace(window, "https://hub.example", () => dialogs++);
  assert.equal(dialogs, 0);
  t.mock.timers.tick(30_000);
  await Promise.resolve();
  assert.equal(loads, 2);
  assert.equal(dialogs, 0);
  window.show();
  await Promise.resolve();
  assert.equal(loads, 3);
  assert.equal(dialogs, 1);
  window.hide();
  await loadWorkspace(window, "https://hub.example", () => dialogs++);
  window.destroy();
  t.mock.timers.tick(60_000);
  assert.equal(loads, 4);
});
