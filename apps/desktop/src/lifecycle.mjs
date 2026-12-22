import { loginFlag } from "./preferences.mjs";

export class Lifecycle {
  quitting = false;

  constructor(app, preferences, tray, autoUpdater) {
    this.preferences = preferences;
    this.tray = tray;
    const quitting = () => {
      this.quitting = true;
    };
    app.on("before-quit", quitting);
    // On an updater restart Electron can close windows before before-quit.
    autoUpdater?.on("before-quit-for-update", quitting);
    app.on("will-quit", () => tray?.destroy());
    app.on("window-all-closed", () => app.quit());
    app.on("activate", () => this.show());
    app.on("second-instance", (_event, argv) => {
      if (!argv.includes(loginFlag)) this.show();
    });
    if (preferences.windows) tray?.on("click", () => this.show());
  }

  get canHide() {
    return (
      this.preferences.background && !!this.tray && !this.tray.isDestroyed()
    );
  }

  get startHidden() {
    return this.preferences.loginLaunch && this.canHide;
  }

  show() {
    const window = this.active;
    if (this.quitting || !window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }

  attach(window) {
    const old = this.active;
    this.active = window;
    old?.destroy();
    // Windows can end a session without emitting before-quit.
    window.on("session-end", () => {
      this.quitting = true;
    });
    window.on("close", (event) => {
      if (this.quitting || !this.canHide || window !== this.active) return;
      // The renderer owns the signed-in session used by the chat worker.
      event.preventDefault();
      window.hide();
    });
    window.once("closed", () => {
      if (window === this.active) this.active = undefined;
    });
  }
}
