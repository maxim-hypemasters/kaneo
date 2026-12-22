// Login can happen before Wi-Fi or the workspace VPN is available. A hidden
// window should recover quietly and only ask for help once it's opened.
export async function loadWorkspace(window, server, showError) {
  try {
    await window.loadURL(server + "/dashboard");
  } catch (error) {
    if (window.isDestroyed() || error.code === "ERR_ABORTED") return;
    if (window.isVisible()) return showError();
    const timer = setTimeout(retry, 30_000);
    function clear() {
      clearTimeout(timer);
      window.off("show", retry);
      window.off("closed", clear);
    }
    function retry() {
      clear();
      if (!window.isDestroyed()) void loadWorkspace(window, server, showError);
    }
    window.once("show", retry);
    window.once("closed", clear);
  }
}
