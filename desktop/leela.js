// Check — Leela Chess Zero (Lc0) for the desktop app.
// Runs lc0 as a separate program, like Stockfish, and talks to it over UCI.
// Files go in:  engine/<windows|linux>/lc0/   (lc0 or lc0.exe, its DLLs, and one network file)
const { app, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");

const EXE = process.platform === "win32" ? "lc0.exe" : "lc0";
const NET = /\.(pb\.gz|pb|onnx)$/i;

function leelaDir() {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, "engine")
    : path.join(__dirname, "engine", process.platform === "win32" ? "windows" : "linux");
  return path.join(base, "lc0");
}
function leelaExe() {
  const p = path.join(leelaDir(), EXE);
  return fs.existsSync(p) ? p : null;
}
function leelaNet() {
  try {
    const nets = fs.readdirSync(leelaDir()).filter((f) => NET.test(f));
    if (!nets.length) return null;
    // If there is more than one, use the biggest (usually the strongest).
    nets.sort((a, b) => fs.statSync(path.join(leelaDir(), b)).size - fs.statSync(path.join(leelaDir(), a)).size);
    return path.join(leelaDir(), nets[0]);
  } catch (e) {
    return null;
  }
}

let lc = null;
function stopLeela() {
  if (!lc) return;
  try { if (lc.stdin.writable) lc.stdin.write("quit\n"); } catch (e) {}
  try { lc.kill(); } catch (e) {}
  lc = null;
}

function setupLeela() {
  ipcMain.on("lc0-info", (e) => {
    const exe = leelaExe(), net = leelaNet();
    e.returnValue = {
      available: !!(exe && net),
      net: net ? path.basename(net) : null,
      threads: Math.max(1, os.cpus().length - 1),
    };
  });

  ipcMain.on("lc0-start", (e) => {
    if (lc) return;
    const wc = e.sender;
    const send = (line) => { if (!wc.isDestroyed()) wc.send("lc0-line", line); };
    const exe = leelaExe(), net = leelaNet();
    if (!exe || !net) { send("__EXIT__"); return; }
    if (process.platform !== "win32") { try { fs.chmodSync(exe, 0o755); } catch (err) {} }
    try {
      lc = spawn(exe, ["--weights=" + net], { windowsHide: true, cwd: path.dirname(exe) });
    } catch (err) {
      lc = null; send("__EXIT__"); return;
    }
    // A Leela that can't run (broken or not executable) closes its input right away.
    // Without this, writing to it raises "write EPIPE" and the app shows an error box.
    lc.stdin.on("error", () => {});
    let buf = "";
    lc.stdout.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        send(line);
      }
    });
    const me = lc;
    const gone = () => { if (lc === me) lc = null; send("__EXIT__"); };
    lc.on("exit", gone);
    lc.on("error", gone);
  });

  ipcMain.on("lc0-send", (e, line) => {
    if (lc && lc.stdin.writable) { try { lc.stdin.write(String(line) + "\n"); } catch (err) {} }
  });
  ipcMain.on("lc0-stop", () => stopLeela());

  app.on("will-quit", stopLeela);
}

module.exports = { setupLeela, stopLeela };
