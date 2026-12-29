// Gives the Check panel a small, safe bridge to the native Stockfish engine.
const { contextBridge, ipcRenderer } = require("electron");

const info = ipcRenderer.sendSync("sf-info");
let listener = null;
ipcRenderer.on("sf-line", (e, line) => { if (listener) listener(line); });

contextBridge.exposeInMainWorld("checkNative", {
  available: info.available,
  threads: info.threads,
  start: () => ipcRenderer.send("sf-start"),
  send: (line) => ipcRenderer.send("sf-send", String(line)),
  stop: () => ipcRenderer.send("sf-stop"),
  onLine: (fn) => { listener = fn; },
});
