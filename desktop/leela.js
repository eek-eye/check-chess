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
      threads: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))),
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
      applyPrio(lc);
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
  // ---- Maia: human-like networks run by the same lc0 program ----
  // Files: engine/<windows|linux>/lc0/maia/maia-1100.pb.gz ... maia-1900.pb.gz (and maia-2200.pb.gz if you add it)
  ipcMain.on("maia-info", (e) => {
    e.returnValue = { available: !!(leelaExe() && maiaRatings().length), ratings: maiaRatings() };
  });
  ipcMain.on("maia-start", (e, rating) => {
    stopMaia();
    const wc = e.sender;
    const send = (line) => { if (!wc.isDestroyed()) wc.send("maia-line", line); };
    const exe = leelaExe(), r = parseInt(rating, 10), net = path.join(maiaDir(), "maia-" + r + ".pb.gz");
    if (!exe || !maiaRatings().includes(r) || !fs.existsSync(net)) { send("__EXIT__"); return; }
    if (process.platform !== "win32") { try { fs.chmodSync(exe, 0o755); } catch (err) {} }
    try {
      mz = spawn(exe, ["--weights=" + net], { windowsHide: true, cwd: path.dirname(exe) });
      applyPrio(mz);
    } catch (err) {
      mz = null; send("__EXIT__"); return;
    }
    mz.stdin.on("error", () => {});
    let buf = "";
    mz.stdout.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        send(line);
      }
    });
    const me = mz;
    const gone = () => { if (mz === me) mz = null; send("__EXIT__"); };
    mz.on("exit", gone);
    mz.on("error", gone);
  });
  ipcMain.on("maia-send", (e, line) => {
    if (mz && mz.stdin.writable) { try { mz.stdin.write(String(line) + "\n"); } catch (err) {} }
  });
  ipcMain.on("maia-stop", () => stopMaia());
  app.on("will-quit", stopMaia);
}

function maiaDir() {
  return path.join(leelaDir(), "maia");
}
function maiaRatings() {
  try {
    return fs.readdirSync(maiaDir())
      .map((f) => (f.match(/^maia-(\d{3,4})\.pb\.gz$/i) || [])[1])
      .filter(Boolean).map(Number).sort((a, b) => a - b);
  } catch (e) {
    return [];
  }
}
let mz = null;
function stopMaia() {
  if (!mz) return;
  try { if (mz.stdin.writable) mz.stdin.write("quit\n"); } catch (e) {}
  try { mz.kill(); } catch (e) {}
  mz = null;
}

let prio = "below";
function applyPrio(p) { try { if (p && p.pid) os.setPriority(p.pid, ({ low: os.constants.priority.PRIORITY_LOW, below: os.constants.priority.PRIORITY_BELOW_NORMAL, normal: os.constants.priority.PRIORITY_NORMAL })[prio]); } catch (e) {} }
function setPriority(lvl) { prio = lvl; applyPrio(lc); applyPrio(mz); }

module.exports = { setupLeela, stopLeela, stopMaia, setPriority };
