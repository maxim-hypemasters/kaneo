import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const loginFlag = "--hypehub-startup";

export class Preferences {
  constructor(app, runtime = process) {
    this.app = app;
    this.windows = runtime.platform === "win32";
    this.path = runtime.execPath;
    this.supported =
      app.isPackaged && (this.windows || runtime.platform === "darwin");
    this.file = join(app.getPath("userData"), "desktop-preferences.json");
    let saved;
    try {
      saved = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      // The first launch has no preferences yet.
    }
    this.background = saved?.background !== false;
    this.previousPath = typeof saved?.path === "string" ? saved.path : null;
    this.loginLaunch =
      this.supported &&
      (this.windows
        ? runtime.argv.includes(loginFlag)
        : this.status().wasOpenedAtLogin === true);
  }

  save() {
    writeFileSync(
      this.file,
      JSON.stringify({
        background: this.background,
        path: this.previousPath,
      }),
      { mode: 0o600 },
    );
  }

  options(path = this.path) {
    return this.windows ? { path, args: [loginFlag] } : {};
  }

  status(path) {
    if (!this.supported) return { enabled: false };
    try {
      const item = this.app.getLoginItemSettings(this.options(path));
      const enabled =
        item.openAtLogin &&
        (this.windows
          ? item.executableWillLaunchAtLogin
          : item.status !== "requires-approval");
      return { ...item, enabled };
    } catch {
      return { enabled: false, unavailable: true };
    }
  }

  setLogin(enabled) {
    if (!this.supported) return false;
    this.app.setLoginItemSettings({ ...this.options(), openAtLogin: enabled });
    this.previousPath = this.path;
    this.save();
    const current = this.status();
    return !current.unavailable && current.enabled === enabled;
  }

  // Default to login launch once, after a server has been configured. The
  // OS is authoritative thereafter, including changes made outside HypeHub.
  configure() {
    if (!this.supported || this.previousPath === this.path) return;
    const current = this.status();
    if (current.unavailable) return;
    const first =
      !this.previousPath &&
      !current.openAtLogin &&
      current.status !== "requires-approval" &&
      !current.launchItems?.length;
    // Updating a portable Windows build may move its executable. Follow it
    // only if the previous path was still registered and enabled.
    const moved =
      this.windows &&
      this.previousPath &&
      !current.openAtLogin &&
      this.status(this.previousPath).enabled;
    if (first || moved) {
      this.setLogin(true);
      return;
    }
    this.previousPath = this.path;
    this.save();
  }
}
