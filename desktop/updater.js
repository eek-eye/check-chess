// Check desktop updates.
// NSIS (installed Windows) and Linux AppImage: electron-updater downloads in the background.
// Portable Windows and .deb: a dismissible "new version" banner that opens the GitHub release page.
const { app, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const crypto = require("crypto");
const { spawn } = require("child_process");

const RELEASES_PAGE = "https://github.com/eek-eye/check-chess/releases/latest";
const LATEST_API = "https://api.github.com/repos/eek-eye/check-chess/releases/latest";
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

let getWindow = () => null;
let state = { kind: "none" };
let autoUpdater = null;
let checking = false;

function log() {}

function dismissedPath() {
  return path.join(app.getPath("userData"), "update-dismissed.json");
}
function dismissedVersion() {
  try { return JSON.parse(fs.readFileSync(dismissedPath(), "utf8")).version || ""; } catch (e) { return ""; }
}
function rememberDismiss(version) {
  try { fs.writeFileSync(dismissedPath(), JSON.stringify({ version })); } catch (e) {}
}

function cmpVersion(a, b) {
  const pa = String(a || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function isPortable() {
  return !!process.env.PORTABLE_EXECUTABLE_DIR;
}
function isAppImage() {
  return !!process.env.APPIMAGE;
}
function canSelfUpdate() {
  if (!app.isPackaged && !process.env.CHECK_UPDATE_FEED) return false;
  if (process.platform === "win32") return !isPortable();
  if (process.platform === "linux") return isAppImage();
  return false;
}

function send(next) {
  state = next;
  const win = getWindow();
  if (win && !win.isDestroyed()) win.webContents.send("update-status", state);
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("http:") ? http : https;
    const req = lib.get(url, { headers: { "User-Agent": "Check-desktop", Accept: "application/vnd.github+json" }, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchJson(res.headers.location));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error("http " + res.statusCode)); }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      res.on("end", () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    req.on("error", reject);
  });
}

async function checkBanner() {
  const feed = process.env.CHECK_UPDATE_FEED;
  let latest = "";
  if (feed) {
    const base = feed.replace(/\/$/, "");
    const name = process.platform === "linux" ? "latest-linux.yml" : "latest.yml";
    const text = await new Promise((resolve, reject) => {
      const lib = base.startsWith("http:") ? http : https;
      const req = lib.get(base + "/" + name, { timeout: 15000 }, (res) => {
        if (res.statusCode !== 200) { res.resume(); return reject(new Error("http")); }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => { body += c; });
        res.on("end", () => resolve(body));
      });
      req.on("error", reject);
      req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    });
    const m = /^version:\s*['"]?([0-9][^\s'"]*)/m.exec(text);
    latest = m ? m[1] : "";
  } else {
    const rel = await fetchJson(LATEST_API);
    if (!rel || rel.draft || rel.prerelease) return;
    latest = String(rel.tag_name || "").replace(/^v/i, "");
  }
  if (!latest || cmpVersion(latest, app.getVersion()) <= 0) {
    if (state.kind === "banner") send({ kind: "none" });
    return;
  }
  if (dismissedVersion() === latest) return;
  send({ kind: "banner", version: latest, url: RELEASES_PAGE });
}

// Windows installed app: remember a downloaded update so the next launch can
// install it even if the previous session ended without installing it.
function pendingPath() {
  return path.join(app.getPath("userData"), "pending-windows-update.json");
}
function clearPending() {
  try { fs.unlinkSync(pendingPath()); } catch (e) {}
}
async function hashFile(file) {
  return await new Promise((resolve, reject) => {
    const h = crypto.createHash("sha512");
    fs.createReadStream(file).on("error", reject).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("base64")));
  });
}
function savePending(info) {
  try {
    if (!info || !info.version || !autoUpdater) return;
    const file = autoUpdater.installerPath;
    if (!file || path.extname(file).toLowerCase() !== ".exe") return;
    const meta = JSON.parse(fs.readFileSync(path.join(path.dirname(file), "update-info.json"), "utf8"));
    if (meta.fileName !== path.basename(file) || !meta.sha512) return;
    fs.writeFileSync(pendingPath(), JSON.stringify({ version: info.version, file, sha512: meta.sha512 }));
  } catch (e) {}
}

// Returns true when an update installer was started and this launch should exit.
async function installPendingOnLaunch() {
  if (process.platform !== "win32" || isPortable()) return false;
  let pending;
  try { pending = JSON.parse(fs.readFileSync(pendingPath(), "utf8")); } catch (e) { return false; }
  // Try each recorded download only once, so a failed installer cannot cause a loop.
  clearPending();
  try {
    if (!canSelfUpdate() || !pending || !pending.version || cmpVersion(pending.version, app.getVersion()) <= 0) return false;
    const file = pending.file;
    if (typeof file !== "string" || !path.isAbsolute(file) || path.extname(file).toLowerCase() !== ".exe") return false;
    if (await hashFile(file) !== pending.sha512) return false;
    await new Promise((resolve, reject) => {
      const child = spawn(file, ["--updated", "/S", "--force-run"], { detached: true, stdio: "ignore", windowsHide: true });
      child.once("error", reject);
      child.once("spawn", () => { child.unref(); resolve(); });
    });
    app.releaseSingleInstanceLock();
    app.exit(0);
    return true;
  } catch (e) {
    return false;
  }
}

function setupAutoUpdater() {
  autoUpdater = require("electron-updater").autoUpdater;
  autoUpdater.autoDownload = true;
  // On quit, electron-updater installs with /S (silent) and leaves the closed app closed.
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = { info: log, warn: log, error: log, debug: log };
  // Unsigned builds: do not require a publisher name match.
  autoUpdater.verifyUpdateCodeSignature = async () => null;

  if (process.env.CHECK_UPDATE_FEED) {
    autoUpdater.setFeedURL({ provider: "generic", url: process.env.CHECK_UPDATE_FEED });
    autoUpdater.forceDevUpdateConfig = true;
  }

  autoUpdater.on("error", () => {
    // Fall back to the download banner if a self-update fails, unless we already have a ready update.
    if (state.kind === "ready") return;
    checkBanner().catch(() => {});
  });
  autoUpdater.on("update-downloaded", (info) => {
    send({ kind: "ready", version: info && info.version ? info.version : "" });
    if (process.platform === "win32") savePending(info);
  });
  autoUpdater.on("update-not-available", () => {
    if (state.kind !== "ready") send({ kind: "none" });
  });
}

async function checkNow() {
  if (checking) return;
  checking = true;
  try {
    if (canSelfUpdate() && autoUpdater) {
      try {
        await autoUpdater.checkForUpdates();
      } catch (e) {
        if (state.kind !== "ready") await checkBanner().catch(() => {});
      }
    } else {
      await checkBanner();
    }
  } catch (e) {
    // Offline or GitHub unavailable: stay quiet.
  } finally {
    checking = false;
  }
}

function installUpdates(winGetter) {
  getWindow = winGetter;
  ipcMain.handle("update-state", () => state);
  ipcMain.on("update-restart", () => {
    if (!autoUpdater || state.kind !== "ready") return;
    try {
      if (process.platform === "win32") {
        clearPending();
        // Silent install, then relaunch Check. No setup wizard.
        autoUpdater.quitAndInstall(true, true);
      } else {
        autoUpdater.quitAndInstall(false, true);
      }
    } catch (e) {}
  });
  ipcMain.on("update-dismiss", (_e, version) => {
    if (typeof version === "string" && version) rememberDismiss(version);
    if (state.kind === "banner") send({ kind: "none" });
  });
  ipcMain.on("update-open", () => {
    shell.openExternal(RELEASES_PAGE).catch(() => {});
  });

  if (canSelfUpdate()) {
    try { setupAutoUpdater(); } catch (e) { autoUpdater = null; }
  }
  setTimeout(() => { checkNow(); }, 2500);
  setInterval(() => { checkNow(); }, CHECK_EVERY_MS);
}

const UPDATE_UI = `(() => {
  if (!window.checkUpdates || window.__checkUpdateUi) return;
  window.__checkUpdateUi = true;
  const bar = document.createElement("div");
  bar.id = "checkUpdateBar";
  bar.setAttribute("role", "status");
  bar.style.cssText = "display:none;position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:10000;align-items:center;gap:12px;max-width:min(640px,calc(100% - 32px));padding:10px 12px 10px 16px;background:#1b1a17;color:#f3f1ea;border:1px solid #3c3a37;border-radius:8px;box-shadow:0 10px 28px rgba(0,0,0,.45);font:500 14px/1.4 Inter,system-ui,sans-serif";
  document.body.appendChild(bar);
  const btn = (label, primary) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "min-height:34px;padding:0 12px;border:0;border-radius:6px;cursor:pointer;font:700 13px Inter,system-ui,sans-serif;" + (primary ? "background:#81b64c;color:#fff" : "background:#3c3a37;color:#e8e6e3");
    return b;
  };
  function render(s) {
    bar.replaceChildren();
    if (!s || s.kind === "none") { bar.style.display = "none"; return; }
    bar.style.display = "flex";
    const text = document.createElement("span");
    if (s.kind === "ready") {
      text.textContent = "Update ready, restart to install";
      const go = btn("Restart now", true);
      go.onclick = () => window.checkUpdates.restart();
      bar.append(text, go);
    } else if (s.kind === "banner") {
      text.textContent = "New version available: " + s.version + " — Download";
      const go = btn("Download", true);
      go.onclick = () => window.checkUpdates.open();
      const x = btn("Dismiss", false);
      x.onclick = () => window.checkUpdates.dismiss(s.version);
      bar.append(text, go, x);
    } else {
      bar.style.display = "none";
    }
  }
  window.checkUpdates.onStatus(render);
  window.checkUpdates.getState().then(render).catch(() => {});
})();`;

function attachUpdateUi(win) {
  const inject = () => { win.webContents.executeJavaScript(UPDATE_UI).catch(() => {}); };
  win.webContents.on("did-finish-load", inject);
}

module.exports = { installUpdates, attachUpdateUi, canSelfUpdate, installPendingOnLaunch };
