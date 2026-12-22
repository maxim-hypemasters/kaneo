const { contextBridge, ipcRenderer } = require("electron");

const origin = process.argv
  .find((arg) => arg.startsWith("--hypehub-origin="))
  ?.split("=")[1];
if (process.isMainFrame && origin && location.origin === origin) {
  contextBridge.exposeInMainWorld("hypehubDesktop", {
    identify: (id, endpoint) => ipcRenderer.send("chat:identify", id, endpoint),
    prepare: (workspace, provider) =>
      ipcRenderer.invoke("chat:prepare", workspace, provider),
    attach: (workspace, code) =>
      ipcRenderer.invoke("chat:attach", workspace, code),
    cancel: () => ipcRenderer.send("chat:cancel"),
    disconnect: (workspace, provider) =>
      ipcRenderer.invoke("chat:disconnect", workspace, provider),
  });
}
