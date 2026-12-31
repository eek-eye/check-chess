// Check — desktop app (Windows and Linux)
// Loads the Check panel and runs the native Stockfish 19 engine as a separate program.
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { installUpdates, attachUpdateUi, installPendingOnLaunch } = require("./updater");
require("./leela").setupLeela();

const EXE = process.platform === "win32" ? "stockfish.exe" : "stockfish";

function enginePath() {
  const dir = app.isPackaged
    ? path.join(process.resourcesPath, "engine")
    : path.join(__dirname, "engine", process.platform === "win32" ? "windows" : "linux");
  const p = path.join(dir, EXE);
  return fs.existsSync(p) ? p : null;
}

let win = null;
let sf = null;

// ---- Splash: the Check logo floats on the desktop while the app loads ----
let splash = null;
let splashShownAt = 0;
const SPLASH_MIN_MS = 1800;

function createSplash() {
  splash = new BrowserWindow({
    width: 420,
    height: 520,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: false,
    show: false,
    backgroundColor: "#00000000",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  splash.setIgnoreMouseEvents(true);
  splash.loadFile(path.join(__dirname, "splash.html"));
  splash.once("ready-to-show", () => { if (splash) { splash.show(); splashShownAt = Date.now(); } });
  splash.on("closed", () => { splash = null; });
}

let splashDone = false;
function finishSplash() {
  if (splashDone) return;
  splashDone = true;
  const reveal = () => {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); }
    if (splash && !splash.isDestroyed()) {
      splash.webContents.executeJavaScript('document.body.classList.add("out")').catch(() => {});
      setTimeout(() => { if (splash && !splash.isDestroyed()) splash.close(); }, 460);
    }
  };
  const wait = splashShownAt ? Math.max(0, SPLASH_MIN_MS - (Date.now() - splashShownAt)) : 0;
  setTimeout(reveal, wait);
}


function stopEngine() {
  if (!sf) return;
  try { sf.stdin.write("quit\n"); } catch (e) {}
  try { sf.kill(); } catch (e) {}
  sf = null;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    title: "Check",
    show: false,
    backgroundColor: "#1d2129",
    icon: path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, "app", "index.html"));
  win.once("ready-to-show", finishSplash);
  // Safety net: never leave players staring at the splash.
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible()) finishSplash(); }, 12000);
  attachUpdateUi(win);

  // External links (including Google sign-in on the online panel and subscription links) open in the player's default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file:")) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  win.on("closed", () => {
    stopEngine();
    win = null;
    if (splash && !splash.isDestroyed()) splash.close();
  });
}

// ---- Native Stockfish bridge ----
// Engines get about half the cores (max 4) and run below normal priority, so the panel stays smooth on laptops
const ENGINE_THREADS = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
// Engine power (set from the panel): "low" = Performance, "below" = Smooth (default), "normal" = Max strength
let enginePrio = "below";
const PRIO = () => ({ low: os.constants.priority.PRIORITY_LOW, below: os.constants.priority.PRIORITY_BELOW_NORMAL, normal: os.constants.priority.PRIORITY_NORMAL })[enginePrio];
function lowerPriority(proc) { try { if (proc && proc.pid) os.setPriority(proc.pid, PRIO()); } catch (e) {} }
ipcMain.on("engine-priority", (e, lvl) => {
  if (!["low", "below", "normal"].includes(lvl)) return;
  enginePrio = lvl; lowerPriority(sf);
  try { require("./leela").setPriority(lvl); } catch (err) {}
});
ipcMain.on("sf-info", (e) => {
  e.returnValue = { available: !!enginePath(), threads: ENGINE_THREADS, cores: os.cpus().length };
});

ipcMain.on("sf-start", (e) => {
  if (sf) return;
  const wc = e.sender;
  const send = (line) => { if (!wc.isDestroyed()) wc.send("sf-line", line); };
  const p = enginePath();
  if (!p) { send("__EXIT__"); return; }
  try {
    sf = spawn(p, [], { windowsHide: true, cwd: path.dirname(p) });
    lowerPriority(sf);
  } catch (err) {
    sf = null; send("__EXIT__"); return;
  }
  let buf = "";
  sf.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      send(line);
    }
  });
  const gone = () => { sf = null; send("__EXIT__"); };
  sf.on("exit", gone);
  sf.on("error", gone);
});

ipcMain.on("sf-send", (e, line) => {
  if (sf && sf.stdin.writable) sf.stdin.write(String(line) + "\n");
});

ipcMain.on("sf-stop", () => stopEngine());

// ---- App lifecycle ----
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    // While the splash is up the main window is still hidden; bring it forward.
    if (!win.isVisible()) finishSplash();
    win.show();
    win.focus();
  });
  app.whenReady().then(async () => {
    // Install a previously downloaded Windows update silently before showing the app.
    let installing = false;
    try { installing = await installPendingOnLaunch(); } catch (e) {}
    if (installing) return;
    createSplash(); createWindow(); installUpdates(() => win);
  });
  app.on("before-quit", stopEngine);
  app.on("window-all-closed", () => app.quit());
}
