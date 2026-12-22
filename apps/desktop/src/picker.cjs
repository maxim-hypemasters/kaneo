const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("hypehub", {
  open: (address) => ipcRenderer.invoke("server:open", address),
  saved: () => ipcRenderer.invoke("server:saved"),
});
