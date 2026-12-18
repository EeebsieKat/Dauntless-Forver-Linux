// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/dfport.js - the Linux port's shared library. The Windows package runs the game (a Windows build) through
// Wine; everything else (backends, helpers) runs on this PC's own Node.js.
//   - Wine prefixes: the Windows scripts give every game copy its own USERPROFILE / LOCALAPPDATA / APPDATA. Wine
//     recomputes those from the prefix's registry, so the Linux port gives every copy its own WINEPREFIX and points
//     the prefix's profile folders at the package's private homes (home, srvhome, srvhome2 ...) with symlinks.
//   - Processes and ports are read from /proc instead of Get-CimInstance / Get-NetTCPConnection.
//   - DF_FAKE_GAME=1 replaces the game with tools/linux/fake-game.js, so the whole flow can be tested without Wine.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');   // the package folder (tools/linux/ -> package)
const FAKE = !!process.env.DF_FAKE_GAME;

// ---------------------------------------------------------------- output (the launcher shows these lines)
function say(text) { console.log(String(text)); }
function warn(text) { console.log(String(text)); }            // colour is the launcher's business
function fail(text) { console.log(''); console.log('STOPPED: ' + text); console.log(''); process.exit(1); }

// ---------------------------------------------------------------- files
function hash256(p) {
  try {
    const h = crypto.createHash('sha256');
    h.update(fs.readFileSync(p));
    return h.digest('hex').toUpperCase();
  } catch { return '(missing)'; }
}
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
function getCfg() { return readJson(path.join(ROOT, 'config.json')); }
function saveCfg(cfg) { fs.writeFileSync(path.join(ROOT, 'config.json'), JSON.stringify(cfg, null, 2)); }
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }
function writeAsciiCrlf(f, text) { fs.writeFileSync(f, Buffer.from(text.replace(/\r?\n/g, '\r\n'), 'ascii')); }
function readSharedLines(f) {   // like the PowerShell Read-Shared: a file another process is writing to
  try { return fs.readFileSync(f, 'utf8').split(/\r?\n/); } catch { return []; }
}

// ---------------------------------------------------------------- Node.js (the one the launcher bundles)
function findNode() {
  if (process.env.DF_NODE && fs.existsSync(process.env.DF_NODE)) return process.env.DF_NODE;
  return process.execPath;
}

// ---------------------------------------------------------------- Wine
let wineCache = null;
function findWine() {
  if (FAKE) return { bin: 'fake', version: 'fake', fake: true };
  if (wineCache) return wineCache;
  const cands = [];
  if (process.env.DF_WINE) cands.push(process.env.DF_WINE);
  if (process.env.WINE) cands.push(process.env.WINE);
  for (const d of (process.env.PATH || '').split(':')) { if (d) { cands.push(path.join(d, 'wine')); cands.push(path.join(d, 'wine64')); } }
  cands.push('/usr/bin/wine', '/usr/bin/wine64', '/usr/local/bin/wine');
  for (const c of cands) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      if (!fs.statSync(c).isFile()) continue;
      const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000 });
      if (!r.error && /wine-/i.test(r.stdout || '')) { wineCache = { bin: c, version: (r.stdout || '').trim() }; return wineCache; }
    } catch {}
  }
  return null;
}
function wineVersionAge(w) {   // 'wine-9.0' -> 9 ; rough, only for the friendly hint
  const m = /wine-(\d+)/i.exec(w || ''); return m ? +m[1] : 0;
}
function prefixDir(name) { return path.join(ROOT, 'winepfx', name); }
function prefixUserDir(pfx) {   // the profile Wine made for this user (users/<name>, next to users/Public)
  try {
    for (const u of fs.readdirSync(path.join(pfx, 'drive_c', 'users'))) {
      if (u === 'Public' || u === 'Shared') continue;
      return u;
    }
  } catch {}
  return null;
}
// A prefix whose profile folders point into the package's private home. Home layout (same as on Windows):
//   <home>/AppData/Local, <home>/AppData/Roaming, <home>/Documents  (the game makes Archon\Saved\... inside)
function ensurePrefix(name, homeDir) {
  const pfx = prefixDir(name);
  const marker = path.join(pfx, '.df-port-ready');
  const localDir = path.join(homeDir, 'AppData', 'Local');
  const roamingDir = path.join(homeDir, 'AppData', 'Roaming');
  const docsDir = path.join(homeDir, 'Documents');
  ensureDir(localDir); ensureDir(roamingDir); ensureDir(docsDir);
  if (FAKE) { ensureDir(path.join(pfx, 'drive_c', 'users', 'z')); fs.writeFileSync(marker, 'fake'); return pfx; }
  const linkOk = () => {
    const u = prefixUserDir(pfx); if (!u) return false;
    const base = path.join(pfx, 'drive_c', 'users', u);
    try {
      return fs.realpathSync(path.join(base, 'AppData', 'Local')) === fs.realpathSync(localDir) &&
             fs.realpathSync(path.join(base, 'AppData', 'Roaming')) === fs.realpathSync(roamingDir);
    } catch { return false; }
  };
  if (fs.existsSync(marker) && fs.existsSync(path.join(pfx, 'system.reg')) && linkOk()) return pfx;
  ensureDir(pfx);   // Wine chdir's into WINEPREFIX before it can make the prefix: the folder (and its
                    // parents) must already exist, or wineboot fails with "chdir to ...: No such file
                    // or directory" (seen with Ubuntu's wine 9.0). Making it here is always safe:
                    // an existing empty folder does not bother Wine, and wineboot fills it in.
  const wine = findWine();
  if (!wine) fail('Wine was not found. Install it (on Pop!_OS / Ubuntu: sudo apt install wine64, or a newer build from winehq.org), then run set-up again.');
  if (!fs.existsSync(path.join(pfx, 'system.reg'))) {
    say('    Making a Wine prefix for this game copy (' + name + ')... the first one takes a moment.');
    const bootBin = path.join(path.dirname(wine.bin), 'wineboot');
    const r = fs.existsSync(bootBin)
      ? spawnSync(bootBin, ['-i'], { env: { ...process.env, WINEPREFIX: pfx }, encoding: 'utf8', timeout: 180000 })
      : spawnSync(wine.bin, ['wineboot', '-i'], { env: { ...process.env, WINEPREFIX: pfx }, encoding: 'utf8', timeout: 180000 });
    if (!fs.existsSync(path.join(pfx, 'system.reg')))
      fail('Wine could not make its settings folder (' + pfx + ').' + (r && r.stderr ? ' Wine said: ' + String(r.stderr).split('\n')[0].slice(0, 200) : '') +
        ' If Wine printed something about 32-bit support, install the 64-bit Wine (wine64) and try again.');
  }
  const u = prefixUserDir(pfx);
  if (!u) fail('the Wine prefix ' + pfx + ' has no user folder. Delete the folder and run set-up again.');
  const base = path.join(pfx, 'drive_c', 'users', u);
  for (const [sub, real] of [['AppData/Local', localDir], ['AppData/Roaming', roamingDir], ['Documents', docsDir]]) {
    const t = path.join(base, ...sub.split('/'));
    try { fs.rmSync(t, { recursive: true, force: true }); } catch {}
    try { fs.mkdirSync(path.dirname(t), { recursive: true }); } catch {}
    try { fs.symlinkSync(real, t, 'dir'); } catch (e) { fail('could not link the private settings folder: ' + e.message); }
  }
  fs.writeFileSync(marker, new Date().toISOString());
  return pfx;
}
// Windows-style path for the DLLs (they open files with Windows calls): /home/z/... -> Z:\home\z\...
function winPath(p) {
  if (FAKE) return p;
  return 'Z:\\' + String(p).replace(/^\/+/, '').replace(/\//g, '\\');
}
// The env the game copies get. extra: version-specific values (D1147_*, EOS_OFFLINE_DIR ...), already Windows paths.
function gameEnv(pfx, extra) {
  const env = { ...process.env, ...(extra || {}) };
  if (!FAKE) {
    env.WINEPREFIX = pfx;
    // the package's own dxgi.dll (the server loader) is a native dll: Wine must load it, not its own
    env.WINEDLLOVERRIDES = [env.WINEDLLOVERRIDES, 'dxgi=n,b'].filter(Boolean).join(',');
  }
  return env;
}
// Start a game copy. opts: { exe, args, pfx, env, cwd } -> the child (wine) process. stdio pipes.
function spawnGame(opts) {
  const exe = opts.exe, args = opts.args || [];
  const cwd = opts.cwd || path.dirname(exe);
  if (FAKE) {
    const fake = path.join(__dirname, 'fake-game.js');
    return spawn(process.execPath, [fake, exe, ...args], { cwd, env: opts.env || process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  const wine = findWine();
  if (!wine) { const e = new Error('Wine was not found. Install it (sudo apt install wine64) and run set-up again.'); e.noWine = true; throw e; }
  return spawn(wine.bin, [exe, ...args], { cwd, env: opts.env || process.env, stdio: ['ignore', 'pipe', 'pipe'] });
}

// ---------------------------------------------------------------- processes (what Get-CimInstance did)
function procCmd(pid) {
  try { return fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').filter(Boolean); } catch { return null; }
}
function procExe(pid) { try { return fs.realpathSync('/proc/' + pid + '/exe'); } catch { return ''; } }
function gameProcesses() {   // every running copy of the game (wine shows the .exe on the command line)
  const out = [];
  try {
    for (const pid of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      if (+pid === process.pid) continue;
      const cmd = procCmd(pid);
      if (!cmd || !cmd.some(a => /Dauntless-Win64-Shipping\.exe/i.test(a))) continue;
      const line = cmd.join(' ');
      out.push({ pid: +pid, cmd: line, server: /(^|\s)-server(\s|$)/.test(line) });
    }
  } catch {}
  return out;
}
function serverCopies() { return gameProcesses().filter(p => p.server); }
function playerGame() { return gameProcesses().filter(p => !p.server); }
function stopPid(pid) { try { process.kill(pid, 'SIGKILL'); return true; } catch { return false; } }
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
function pidIsNode(pid) {   // a Node.js process? the 1.14.7 backend renames itself ("MainThread"), so the command line is the truth
  try {
    const cmd = procCmd(pid);
    if (cmd && cmd.length && /node(\.exe)?$/i.test(path.basename(cmd[0]))) return true;
    return /^node/.test(fs.readFileSync('/proc/' + pid + '/comm', 'utf8'));
  } catch { return false; }
}

// ---------------------------------------------------------------- ports (what Get-NetTCPConnection did)
function readNetTable(kind) {   // kind 'tcp' | 'udp' -> [{port, inode, state}]
  const out = [];
  try {
    const lines = fs.readFileSync('/proc/net/' + kind, 'utf8').split('\n').slice(1);
    for (const l of lines) {
      const c = l.trim().split(/\s+/);
      if (c.length < 10) continue;
      const m = /^[0-9A-F]+:([0-9A-F]{4,5})$/i.exec(c[1]);
      if (!m) continue;
      out.push({ port: parseInt(m[1], 16), inode: c[9], state: c[3] });
    }
  } catch {}
  return out;
}
function socketOwners(kinds, lo, hi) {   // -> { pid: 'TCP 63000' } for sockets in the port range
  const want = new Map();   // inode -> label
  for (const kind of kinds) {
    for (const s of readNetTable(kind)) {
      if (s.port < lo || s.port > hi) continue;
      if (kind === 'tcp' && s.state !== '0A') continue;   // LISTEN only
      want.set(s.inode, kind.toUpperCase() + ' ' + s.port);
    }
  }
  const owners = {};
  if (!want.size) return owners;
  try {
    for (const pid of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(pid) || +pid === process.pid) continue;
      let fds; try { fds = fs.readdirSync('/proc/' + pid + '/fd'); } catch { continue; }
      for (const fd of fds) {
        let t; try { t = fs.readlinkSync('/proc/' + pid + '/fd/' + fd); } catch { continue; }
        const m = /^socket:\[(\d+)\]$/.exec(t);
        if (m && want.has(m[1])) owners[pid] = want.get(m[1]);
      }
    }
  } catch {}
  return owners;
}
// the ports this package uses: TCP for the backend(s), UDP for the game servers
function clearPorts(ranges, opts) {   // ranges: [{proto:'tcp',lo,hi},{proto:'udp',lo,hi}] ; opts: {keepRoot, noFail}
  const owners = {};
  for (const r of ranges) {
    const own = socketOwners([r.proto], r.lo, r.hi);
    for (const [pid, label] of Object.entries(own)) if (!owners[pid]) owners[pid] = label;
  }
  let closed = 0;
  for (const [pidS, label] of Object.entries(owners)) {
    const pid = +pidS;
    const cmd = (procCmd(pid) || []).join(' ');
    const game = /Dauntless-Win64-Shipping\.exe/i.test(cmd);
    const ours = (pidIsNode(pid) && /(recorder-1147|join-proxy-1147|df-gateway-1147|metagame|deploy)\b/.test(cmd)) ||
                 (game && /(^|\s)-server(\s|$)/.test(cmd));
    if (ours) {
      if (opts && opts.keepRoot && cmd.toLowerCase().includes(String(opts.keepRoot).toLowerCase())) continue;
      say('    Closing a leftover game program from an earlier run (' + label + ', process ' + pid + ').');
      stopPid(pid);
      closed++;
    } else if (!(opts && opts.noFail)) {
      const what = procExe(pid) || cmd.split(' ')[0] || ('process ' + pid);
      fail('port ' + label + ' is used by another program: ' + what + '\n         Close that program, then try again.');
    }
  }
  return closed;
}
function udpPortOpen(port) {   // is anything bound to this UDP port (what Test-UdpPort did)
  for (const s of readNetTable('udp')) if (s.port === port) return true;
  return false;
}
function tcpPortOpen(port) {
  for (const s of readNetTable('tcp')) if (s.port === port && s.state === '0A') return true;
  return false;
}
function freeRamGB() {
  try {
    const m = /MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    return m ? Math.round(m[1] / 1024 / 1024 * 10) / 10 : 99;
  } catch { return 99; }
}

module.exports = {
  ROOT, FAKE, say, warn, fail, hash256, readJson, getCfg, saveCfg, ensureDir, writeAsciiCrlf, readSharedLines,
  findNode, findWine, wineVersionAge, prefixDir, prefixUserDir, ensurePrefix, winPath, gameEnv, spawnGame,
  gameProcesses, serverCopies, playerGame, stopPid, pidAlive, pidIsNode, procCmd, procExe,
  socketOwners, clearPorts, freeRamGB, udpPortOpen, tcpPortOpen,
};
