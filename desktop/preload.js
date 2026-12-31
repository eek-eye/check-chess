// Gives the Check panel a small, safe bridge to the native engines (Stockfish and Leela) and updates.
const { contextBridge, ipcRenderer } = require("electron");

const info = ipcRenderer.sendSync("sf-info");
let listener = null;
ipcRenderer.on("sf-line", (e, line) => { if (listener) listener(line); });

contextBridge.exposeInMainWorld("checkNative", {
  available: info.available,
  threads: info.threads,
  cores: info.cores || (info.threads || 1) * 2,
  setPriority: (lvl) => ipcRenderer.send("engine-priority", String(lvl)),
  start: () => ipcRenderer.send("sf-start"),
  send: (line) => ipcRenderer.send("sf-send", String(line)),
  stop: () => ipcRenderer.send("sf-stop"),
  onLine: (fn) => { listener = fn; },
});

// Leela Chess Zero (only shows in the panel when lc0 and a network file are included in the app)
let lc0 = null;
try { lc0 = ipcRenderer.sendSync("lc0-info"); } catch (e) { lc0 = null; }
let lcListener = null;
ipcRenderer.on("lc0-line", (e, line) => { if (lcListener) lcListener(line); });
contextBridge.exposeInMainWorld("checkLeela", {
  available: !!(lc0 && lc0.available),
  net: (lc0 && lc0.net) || null,
  threads: (lc0 && lc0.threads) || 1,
  start: () => ipcRenderer.send("lc0-start"),
  send: (line) => ipcRenderer.send("lc0-send", String(line)),
  stop: () => ipcRenderer.send("lc0-stop"),
  onLine: (fn) => { lcListener = fn; },
});

// Maia (human-like engine; only shows when its network files are included in the app)
let maia = null;
try { maia = ipcRenderer.sendSync("maia-info"); } catch (e) { maia = null; }
let mzListener = null;
ipcRenderer.on("maia-line", (e, line) => { if (mzListener) mzListener(line); });
contextBridge.exposeInMainWorld("checkMaia", {
  available: !!(maia && maia.available),
  ratings: (maia && maia.ratings) || [],
  start: (rating) => ipcRenderer.send("maia-start", Number(rating)),
  send: (line) => ipcRenderer.send("maia-send", String(line)),
  stop: () => ipcRenderer.send("maia-stop"),
  onLine: (fn) => { mzListener = fn; },
});

let updateListener = null;
ipcRenderer.on("update-status", (_e, status) => { if (updateListener) updateListener(status); });
contextBridge.exposeInMainWorld("checkUpdates", {
  onStatus: (fn) => { updateListener = fn; },
  getState: () => ipcRenderer.invoke("update-state"),
  restart: () => ipcRenderer.send("update-restart"),
  dismiss: (version) => ipcRenderer.send("update-dismiss", String(version || "")),
  open: () => ipcRenderer.send("update-open"),
});
