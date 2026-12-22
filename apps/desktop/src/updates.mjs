import { EventEmitter } from "node:events";
import { supportsRelease } from "./update-artifact.mjs";

const CHECK_INTERVAL = 6 * 60 * 60_000;

export class Updates extends EventEmitter {
  state = "idle";
  #manual = false;
  #timer;

  constructor(
    updater,
    macUpdater,
    target = process.platform + "-" + process.arch,
  ) {
    super();
    this.updater = updater;
    updater.logger = null;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    const supported = updater.isUpdateSupported;
    updater.isUpdateSupported = (info) =>
      supportsRelease(info, target) && supported.call(updater, info);
    updater.on("update-available", () => this.#set("downloading"));
    updater.on("update-not-available", () => this.#finish("current"));
    updater.on("error", () => this.#finish("failed"));
    // MacUpdater reports download completion before Squirrel has verified
    // and staged the ZIP. Only the native event means it is ready to apply.
    (macUpdater ?? updater).on("update-downloaded", () =>
      this.#finish("ready"),
    );
  }

  #set(state) {
    this.state = state;
    this.emit("change");
  }

  #finish(result) {
    if (this.state === "idle") return;
    const notify = this.#manual;
    this.#manual = false;
    this.#set(result === "ready" ? "ready" : "idle");
    if (notify) this.emit("result", result);
  }

  start() {
    if (this.#timer) return;
    this.#timer = setInterval(() => void this.check(), CHECK_INTERVAL);
    void this.check();
  }

  stop() {
    clearInterval(this.#timer);
    this.#timer = undefined;
    this.#manual = false;
  }

  async check(manual = false) {
    if (this.state !== "idle") return;
    this.#manual = manual;
    this.#set("checking");
    try {
      const result = await this.updater.checkForUpdates();
      if (!result) this.#finish("failed");
      else await result.downloadPromise;
    } catch {
      // The library also emits errors. Only report an explicit check once.
      this.#finish("failed");
    }
  }

  restart() {
    if (this.state !== "ready") return;
    this.#manual = true;
    this.#set("installing");
    try {
      this.updater.quitAndInstall(true, true);
    } catch {
      this.#finish("failed");
    }
  }
}
