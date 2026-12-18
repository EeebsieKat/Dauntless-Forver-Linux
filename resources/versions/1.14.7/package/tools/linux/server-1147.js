// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/server.js - the Linux port of tools/server-1147.ps1: the Dauntless 1.14.7 game server (a second copy of the
// game in server mode, hidden, run through Wine). Normally started by tools/linux/start.js.
//   -Run       start the server (Ramsgate, UDP port 8780). When the game asks for a place outside the city (training
//              grounds, a hunt), a hidden server copy is started on that map (UDP 8781 and up, one per place).
//   -Stop      close every server copy of the game and clear the marker files in the data folder.
'use strict';
const fs = require('fs');
const path = require('path');
const DF = require('./dfport');
const C = require('./common');
const ZT = require('./ziptool');

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length && !/^-/.test(process.argv[i + 1]) ? process.argv[i + 1] : def;
};
const has = (name) => process.argv.includes(name);
const Run = has('-Run'), Stop = has('-Stop');
const Port = Number(arg('-Port', 8780));
const HuntPort = Number(arg('-HuntPort', 8781));
const NoSecondServer = has('-NoSecondServer');
const WaitSeconds = Number(arg('-WaitSeconds', 240));
const MapArg = arg('-Map', '/Game/Maps/ramsgate/ramsgate_01_persistent');
const GameMode = arg('-GameMode', '/Game/Blueprints/GameMode/BPGM_City.BPGM_City_C');

const cfg = DF.getCfg();
if (!cfg) { DF.say('NOT DONE: set-up has not been run yet. Press Set up in the launcher first.'); process.exit(1); }
const GameDir = cfg.GameDir;
const exeDir = path.join(GameDir, 'Archon', 'Binaries', 'Win64');
const exe = path.join(exeDir, 'Dauntless-Win64-Shipping.exe');
const loader = path.join(exeDir, 'dxgi.dll');
const dataDir = path.join(DF.ROOT, 'data');
const logDir = path.join(DF.ROOT, 'logs');
const uploadDir = path.join(DF.ROOT, 'upload');
const profileIni = path.join(DF.ROOT, 'profile', 'Game.ini');
for (const d of [dataDir, logDir, uploadDir]) DF.ensureDir(d);

if (!(Run || Stop)) { DF.say('NOT DONE: say -Run or -Stop'); process.exit(1); }

const marker = path.join(dataDir, 'server.json');
const wantedFile = path.join(dataDir, 'wanted.json');
const huntMarker = path.join(dataDir, 'server_hunt.json');
const huntFailedFile = path.join(dataDir, 'server_hunt_failed.json');
const modsFile = path.join(dataDir, 'mods.txt');
const MaxHuntPort = Port + 7;
const MinFreeGB = 3;
const urlOk = /^\/Game\/[A-Za-z0-9_/.?=:,+\-]{1,900}$/;

(async () => {   // CommonJS has no top-level await; the whole script is one async run

// ---------- stop ----------
if (Stop) {
  const copies = DF.serverCopies();
  for (const c of copies) { DF.stopPid(c.pid); DF.say('Stopped server copy (pid ' + c.pid + ').'); }
  if (!copies.length) DF.say('No server copies were running.');
  for (const f of ['server.json', 'server_hunt.json', 'wanted.json']) {
    const fp = path.join(dataDir, f);
    if (fs.existsSync(fp)) { fs.unlinkSync(fp); DF.say('Cleared data/' + f); }
  }
  DF.clearPorts([{ proto: 'tcp', lo: 63000, hi: 63027 }, { proto: 'udp', lo: 8780, hi: 8787 }], { noFail: true });
  DF.say('Dauntless processes still running: ' + DF.gameProcesses().length + (DF.playerGame().length ? ' (your own game window)' : ''));
  if (!Run) process.exit(0);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(2000);
}
if (!fs.existsSync(exe)) { DF.say('NOT DONE: cannot find ' + exe); process.exit(1); }

// ---------- run ----------
function stopHere(t) { DF.say(''); DF.say('NOT DONE: ' + t); process.exit(1); }
if (DF.hash256(loader) !== C.LoaderHash) stopHere('the server loader is not in the game folder (maybe the game was updated or checked). Run Set up again.');
if (!fs.existsSync(profileIni)) stopHere('cannot find ' + profileIni + '. Use More > "Repair the launcher files" in the launcher.');

function recorderUp() {
  return new Promise((resolve) => {
    const req = require('http').get({ host: '127.0.0.1', port: 63000, path: '/_recorder/ping', timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}
if (!(await recorderUp())) stopHere('the local backend is not answering on port 63000. Use Play in the launcher, which starts everything in order.');
if (fs.existsSync(marker)) {
  const old = DF.readJson(marker);
  if (old && old.pid && DF.pidAlive(old.pid)) stopHere('a server is already running (pid ' + old.pid + ')');
  try { fs.unlinkSync(marker); } catch {}
}

// the server's private home (its own Wine prefix points here) and its settings
const srvHome = path.join(DF.ROOT, 'srvhome');
const srvCfg = path.join(srvHome, 'AppData', 'Local', 'Archon', 'Saved', 'Config', 'WindowsClient');
const eosDir = path.join(DF.ROOT, 'eos_srv');
DF.ensureDir(srvCfg); DF.ensureDir(eosDir); DF.ensureDir(path.join(srvHome, 'Documents'));
fs.copyFileSync(profileIni, path.join(srvCfg, 'Game.ini'));
const driverIni = [
  '[/Script/Engine.GameEngine]',
  '!NetDriverDefinitions=ClearArray',
  '+NetDriverDefinitions=(DefName="GameNetDriver",DriverClassName="/Script/OnlineSubsystemUtils.IpNetDriver",DriverClassNameFallback="/Script/OnlineSubsystemUtils.IpNetDriver")',
  '+NetDriverDefinitions=(DefName="DemoNetDriver",DriverClassName="/Script/Engine.DemoNetDriver",DriverClassNameFallback="/Script/Engine.DemoNetDriver")',
  '+NetDriverDefinitions=(DefName="BeaconNetDriver",DriverClassName="/Script/OnlineSubsystemUtils.IpNetDriver",DriverClassNameFallback="/Script/OnlineSubsystemUtils.IpNetDriver")',
  '',
  '[Core.System]',
  'HangsAreFatal=False',
].join('\r\n');
// DF-VENDOR-1147: town NPCs the loader places; the package's list is copied over data/vendor.txt at every start
const vendorSrc = path.join(__dirname, '..', 'vendor-1147.txt');
if (fs.existsSync(vendorSrc)) { try { fs.copyFileSync(vendorSrc, path.join(dataDir, 'vendor.txt')); } catch {} }
// DF-SERVERPERF-1147: idle server copies sleep (D1147_IDLEFPS); the replication graph is off unless data/server-perf.txt says graph=on
let perfIdle = true, perfGraph = false;
try {
  for (const l of fs.readFileSync(path.join(dataDir, 'server-perf.txt'), 'utf8').split(/\r?\n/)) {
    if (/^\s*idle\s*=\s*off\s*$/.test(l)) perfIdle = false;
    if (/^\s*graph\s*=\s*off\s*$/.test(l)) perfGraph = false;
    if (/^\s*graph\s*=\s*on\s*$/.test(l)) perfGraph = true;
  }
} catch {}
const perfFlag = '/Script/Archon.ReplicationGraphFeature';
DF.say('Server performance: idle sleep D1147_IDLEFPS=' + (perfIdle ? 10 : 0) + ', replication graph D1147_REPGRAPH=' + (perfGraph ? 1 : 0));
// DF-CITYEVENTS-1147: Ramsgate event dressings -> LocalMapOptions
let cityOpts = '';
try {
  const cityOn = [], cityOff = [];
  for (const l of fs.readFileSync(path.join(dataDir, 'city_events.txt'), 'utf8').split(/\r?\n/)) {
    let m = /^\s*on\s*=\s*(.*)$/.exec(l); if (m) cityOn.push(...m[1].split(','));
    else { m = /^\s*off\s*=\s*(.*)$/.exec(l); if (m) cityOff.push(...m[1].split(',')); }
  }
  const full = (n) => { n = String(n).trim(); if (!/^[A-Za-z0-9_/.]+$/.test(n)) return null; return n.includes('/') ? n : '/Game/Features/HuntPass/' + n + '.' + n + '_C'; };
  const onF = cityOn.map(full).filter(Boolean), offF = cityOff.map(full).filter(Boolean);
  if (onF.length) cityOpts += '?OverridenFeaturesOn=' + onF.join(',');
  if (offF.length) cityOpts += '?OverridenFeaturesOff=' + offF.join(',');
} catch {}
if (perfGraph && !/ReplicationGraphFeature/.test(cityOpts)) {
  cityOpts = /OverridenFeaturesOn=/.test(cityOpts) ? cityOpts.replace('OverridenFeaturesOn=', 'OverridenFeaturesOn=' + perfFlag + ',') : '?' + 'OverridenFeaturesOn=' + perfFlag + cityOpts;
}
let engineIni = '; Written by linux/server.js on every start.\r\n[/Script/EngineSettings.GameMapsSettings]\r\nGameDefaultMap=' + MapArg + '\r\nServerDefaultMap=' + MapArg + '\r\nGlobalDefaultGameMode=' + GameMode + '\r\n\r\n' + driverIni;
if (cityOpts) engineIni = engineIni.replace('GlobalDefaultGameMode=' + GameMode, 'GlobalDefaultGameMode=' + GameMode + '\r\nLocalMapOptions=' + cityOpts);
DF.writeAsciiCrlf(path.join(srvCfg, 'Engine.ini'), engineIni);

const srvLog = path.join(logDir, 'server_' + Port + '.log');
const engLog = path.join(logDir, 'server_' + Port + '_engine.log');
const errLog = path.join(logDir, 'server_' + Port + '_engine_err.log');
for (const f of [srvLog, engLog, errLog]) { try { fs.unlinkSync(f); } catch {} }

// environment for the server copy (the loader reads these; paths in Windows form for its file calls)
function serverEnv(pfx, port, eosDirFor, extra) {
  return DF.gameEnv(pfx, Object.assign({
    EOS_OFFLINE_DIR: DF.winPath(eosDirFor),
    D1147_SERVER: '1',
    D1147_PORT: String(port),
    D1147_DIR: DF.winPath(DF.ROOT),
    D1147_IDLEFPS: perfIdle ? '10' : '0',
    D1147_REPGRAPH: perfGraph ? '1' : '0',
  }, extra || {}));
}
const gameArgs = '-EpicPortal -server -unattended -nullrhi -nosound -log -stdout -FullStdOutLogOutput -RepDriverDisable -nosplash -NoLoadingScreen -nomoviestartup -NoVerifyGC'.split(' ');

function pipeToFile(child, file) {
  try {
    const out = fs.createWriteStream(file);
    child.stdout && child.stdout.pipe(out);
    const err = fs.createWriteStream(file + '.err');   // kept apart like PowerShell's -RedirectStandardError
    child.stderr && child.stderr.pipe(err);
  } catch {}
}
function spawnServerCopy(pfxName, homeDir, port, eosDirFor, engineLogFile, extraEnv) {
  DF.ensurePrefix(pfxName, homeDir);
  const env = serverEnv(DF.prefixDir(pfxName), port, eosDirFor, extraEnv);
  const child = DF.spawnGame({ exe, args: gameArgs, pfx: DF.prefixDir(pfxName), env, cwd: exeDir });
  if (!DF.FAKE) { try { fs.closeSync(fs.openSync(engineLogFile, 'a')); } catch {} }
  pipeToFile(child, engineLogFile);
  return child;
}

const cityPfx = DF.ensurePrefix('srv', srvHome);
const p = spawnServerCopy('srv', srvHome, Port, eosDir, engLog, {});
DF.say('Server copy started (pid ' + p.pid + '), map ' + MapArg + ', UDP port ' + Port + '.');
DF.say('Waiting for it to listen (up to ' + WaitSeconds + ' s).');

// a copy that ends within 20 seconds with (almost) no engine output was not closed by the game
function describeExit(child, started, engineLogFile) {
  const secs = Math.round((Date.now() - started) / 1000);
  let size = 0; try { size = fs.statSync(engineLogFile).size; } catch {}
  if (secs <= 20 && size < 4096) return `it was closed after ${secs} s before the game produced any output (exit code ${child.exitCode}): if Wine printed an error above, that is the reason. Run "Wine's own check" from a terminal:  WINEPREFIX=${DF.prefixDir('srv')} wine ${exe} -server -nullrhi -log`;
  return `its process ended by itself after ${secs} s (exit code ${child.exitCode})`;
}

function writeHuntFailed(id, reason) {
  const r = String(reason).replace(/[\\"\r\n]+/g, ' ');
  try { DF.writeAsciiCrlf(huntFailedFile, `{"id":"${id}","reason":"${r}","at":"${new Date().toISOString()}"}`); } catch {}
  DF.say('HUNT SERVER FAILED: ' + reason);
}

// ---------- the second server: places outside the city ----------
const hunts = new Map();   // id -> rec
let spare = null;
let huntCount = 0;
const failedIds = new Set();
function warmMode() {
  let m = 'off';
  try { for (const l of fs.readFileSync(modsFile, 'utf8').split(/\r?\n/)) if (l.trim().toLowerCase() === 'trialsretry=on') m = 'trials'; } catch {}
  try { const t = fs.readFileSync(path.join(dataDir, 'warm.txt'), 'utf8').trim().toLowerCase(); if (['all', 'off', 'trials'].includes(t)) m = t; } catch {}
  return m;
}
const warmWanted = (h) => { const m = warmMode(); return m === 'all' || (m === 'trials' && /TRIAL/.test(String(h.Label))); };
const stripPlayers = (u) => String(u).replace(/\?PlayerHuntIds=[^?]*/g, '');
function freeHuntPort() {
  const used = new Set([...hunts.values()].map(h => h.Port));
  if (spare) used.add(spare.Port);
  for (let fp = HuntPort; fp <= MaxHuntPort; fp++) if (!used.has(fp)) return fp;
  return 0;
}
function startHunt(w, port, isSpare) {
  huntCount++;
  const n = huntCount;
  const slot = port - Port + 1;    // 8781 -> srvhome2, 8782 -> srvhome3, ... (each copy keeps its own private home)
  const hHome = path.join(DF.ROOT, 'srvhome' + slot);
  const hCfg = path.join(hHome, 'AppData', 'Local', 'Archon', 'Saved', 'Config', 'WindowsClient');
  const hEos = path.join(DF.ROOT, 'eos_srv' + slot);
  DF.ensureDir(hCfg); DF.ensureDir(hEos); DF.ensureDir(path.join(hHome, 'Documents'));
  fs.copyFileSync(profileIni, path.join(hCfg, 'Game.ini'));
  // map and options go in through the settings file (a released game ignores a map on the command line)
  const u = String(w.url);
  const q = u.indexOf('?');
  let hMap = u, hOpts = '';
  if (q >= 0) { hMap = u.slice(0, q); hOpts = u.slice(q); }
  if (perfGraph && !/ReplicationGraphFeature/.test(hOpts)) {
    hOpts = /OverridenFeaturesOn=/.test(hOpts) ? hOpts.replace('OverridenFeaturesOn=', 'OverridenFeaturesOn=' + perfFlag + ',') : hOpts + '?OverridenFeaturesOn=' + perfFlag;
  }
  const hIni = '; Written by linux/server.js for a hunt server.\r\n[/Script/EngineSettings.GameMapsSettings]\r\nGameDefaultMap=' + hMap + '\r\nServerDefaultMap=' + hMap + '\r\nLocalMapOptions=' + hOpts + '\r\n\r\n' + driverIni;
  DF.writeAsciiCrlf(path.join(hCfg, 'Engine.ini'), hIni);
  const log = path.join(logDir, 'server_' + port + '.log');
  try { fs.unlinkSync(log); } catch {}
  const hEng = path.join(logDir, 'place' + n + '_engine.log');
  const hp = spawnServerCopy('srv' + slot, hHome, port, hEos, hEng, {});
  const rec = { Child: hp, Id: String(w.id), Url: u, Label: String(w.label || ''), N: n, Shown: 0, Started: Date.now(), Listening: false, UnwantedSince: null, Reuse: !!w.reuse, Port: port, Log: log, Spare: isSpare, Eng: hEng, ForId: '' };
  if (!isSpare && fs.existsSync(huntFailedFile)) { try { fs.unlinkSync(huntFailedFile); } catch {} }
  DF.say('');
  if (isSpare) {
    spare = rec;
    DF.say('SPARE SERVER warming up (pid ' + hp.pid + ', port ' + port + ') for: ' + w.label + '. A retry switches to it at once.');
  } else {
    hunts.set(rec.Id, rec);
    DF.say('HUNT SERVER starting (pid ' + hp.pid + ', port ' + port + ') for: ' + w.label);
    DF.say('  map and options: ' + u);
    if (hunts.size > 1) DF.say('  ' + hunts.size + ' hunt servers are running now (one per place).');
    DF.say('  The game shows its matchmaking screen until this server is ready (about a minute).');
  }
  return rec;
}
// data/server_hunt.json: every listening hunt server in "list"; the newest also at the top (older readers)
function writeHuntMarker() {
  const up = [...hunts.values()].filter(h => h.Listening);
  if (!up.length) { try { fs.unlinkSync(huntMarker); } catch {} return; }
  const items = up.map(h => `{"pid":${h.Child.pid},"port":${h.Port},"host":"127.0.0.1","id":"${h.Id}"}`).join(',');
  const last = up[up.length - 1];
  const json = `{"pid":${last.Child.pid},"port":${last.Port},"host":"127.0.0.1","id":"${last.Id}","list":[${items}]}`;
  try { fs.writeFileSync(huntMarker + '.tmp', json, 'ascii'); fs.renameSync(huntMarker + '.tmp', huntMarker); } catch {}
}
function stopRec(h, why, what) {
  if (!h) return;
  if (h.Child.exitCode === null) { try { process.kill(h.Child.pid, 'SIGKILL'); } catch {} }
  try { if (fs.existsSync(h.Log)) fs.copyFileSync(h.Log, path.join(logDir, 'place' + h.N + '_loader.log')); } catch {}
  DF.say(what + ' stopped: ' + why + '. Its logs: place' + h.N + '_engine.log, place' + h.N + '_loader.log');
}
function stopSpare(why) {
  const s = spare; if (!s) return;
  spare = null;
  stopRec(s, why, 'SPARE SERVER');
}
function stopHunt(h, why) {
  if (!h) return;
  if (hunts.get(h.Id) === h) hunts.delete(h.Id);
  writeHuntMarker();
  stopRec(h, why, 'HUNT SERVER (port ' + h.Port + ')');
  if (spare && spare.ForId === h.Id && !/spare server takes over/.test(why)) stopSpare(why);
}
function failHunt(h, why) {
  if (h.Spare) { stopSpare(why); return; }
  failedIds.add(h.Id);
  writeHuntFailed(h.Id, why);
  stopHunt(h, why);
}
// tail a copy's loader log; returns false when the copy is gone
function watchRec(h) {
  const tag = h.Spare ? '[spare]' : '[' + h.Port + ']';
  const ll = DF.readSharedLines(h.Log).filter(Boolean);
  for (let i = h.Shown; i < ll.length; i++) DF.say('  ' + tag + ' ' + ll[i]);
  if (ll.length > h.Shown) h.Shown = ll.length;
  if (!h.Listening) {
    const txt = ll.join('\n');
    const waited = Math.round((Date.now() - h.Started) / 1000);
    if (/LISTENING on UDP port/.test(txt)) {
      h.Listening = true;
      if (h.Spare) DF.say('SPARE SERVER READY on port ' + h.Port + ' after ' + waited + ' seconds.');
      else { writeHuntMarker(); DF.say('HUNT SERVER READY on port ' + h.Port + ' after ' + waited + ' seconds. The game travels there by itself.'); }
    } else if (/stopping here|InitListen on port \d+ = 0/.test(txt)) {
      failHunt(h, 'it could not open UDP port ' + h.Port + ' (another program holds it; STOP in the launcher, then try again)');
      return false;
    } else if (waited >= WaitSeconds) {
      failHunt(h, 'it did not come up within ' + WaitSeconds + ' seconds (see logs/place' + h.N + '_engine.log)');
      return false;
    }
  }
  if (h.Child.exitCode !== null) { failHunt(h, describeExit(h.Child, h.Started, h.Eng)); return false; }
  return true;
}
function readWanted() {
  const w = DF.readJson(wantedFile);
  if (!w) return [];
  const all = Array.isArray(w.list) ? w.list : [w];
  return all.filter(x => x && x.id && urlOk.test(String(x.url)));
}
function stepHunt() {
  const wl = readWanted();
  const ids = new Set(wl.map(w => String(w.id)));
  for (const w of wl) {
    const id = String(w.id);
    if (hunts.has(id)) { hunts.get(id).UnwantedSince = null; continue; }
    if (failedIds.has(id)) continue;
    // the same place (Training Grounds) asked for again under a new id: the server that is already up is used
    let old = null;
    for (const h of hunts.values()) if (!ids.has(h.Id) && h.Reuse && w.reuse && h.Url === String(w.url) && h.Child.exitCode === null) old = h;
    if (old) {
      hunts.delete(old.Id); old.Id = id; old.UnwantedSince = null; hunts.set(id, old);
      if (old.Listening) writeHuntMarker();
      DF.say('  [' + old.Port + '] the same place was asked for again: using the server that is already up');
      continue;
    }
    // DF-WARM-1147: a retry of the same place: the spare takes over, no new boot
    const s = spare;
    if (s && s.Child.exitCode === null && stripPlayers(s.Url) === stripPlayers(String(w.url))) {
      let prev = null;
      if (s.ForId && hunts.has(s.ForId)) prev = hunts.get(s.ForId);
      if (prev && !ids.has(prev.Id)) stopHunt(prev, 'a retry: the spare server takes over');
      spare = null;
      s.Id = id; s.Label = String(w.label || ''); s.Reuse = !!w.reuse; s.Spare = false; s.UnwantedSince = null; s.ForId = '';
      hunts.set(id, s);
      if (s.Listening) { writeHuntMarker(); DF.say('SPARE SERVER TAKES OVER on port ' + s.Port + ': ready at once.'); }
      else DF.say('SPARE SERVER TAKES OVER on port ' + s.Port + ': still starting.');
      continue;
    }
    // a new place: places nobody wants any more are closed first, so their memory goes to the new one
    for (const h of [...hunts.values()]) if (!ids.has(h.Id)) stopHunt(h, 'another place was asked for');
    if (spare && !ids.has(String(spare.ForId))) stopSpare('another place was asked for');
    let port = freeHuntPort();
    if (!port && spare) { stopSpare('a hunt server for another place needs its port'); port = freeHuntPort(); }
    if (!port) { failedIds.add(id); writeHuntFailed(id, 'all ' + (MaxHuntPort - HuntPort + 1) + ' hunt server slots are in use (UDP ' + HuntPort + '-' + MaxHuntPort + '). Join another player\'s hunt (party up) or wait until one comes back'); continue; }
    if (hunts.size >= 1) {
      let free = DF.freeRamGB();
      if (free < MinFreeGB && spare) { stopSpare('a hunt server for another place needs the memory'); free = DF.freeRamGB(); }
      if (free < MinFreeGB) { failedIds.add(id); writeHuntFailed(id, 'not enough free memory for another hunt server on this PC (' + free + ' GB free, ' + MinFreeGB + ' GB needed; ' + hunts.size + ' hunt server(s) already running). Join the other player\'s hunt (party up) or wait until they are back'); continue; }
    }
    startHunt(w, port, false);
  }
  // places nobody wants any more (everyone left): closed after 90 s
  for (const h of [...hunts.values()]) {
    if (ids.has(h.Id)) continue;
    if (h.UnwantedSince == null) h.UnwantedSince = Date.now();
    else if (Date.now() - h.UnwantedSince > 90000) stopHunt(h, 'the players left that place');
  }
  for (const h of [...hunts.values()]) watchRec(h);
  if (spare) watchRec(spare);
  // DF-WARM-1147: warm a spare for the newest place in use that wants one
  if (!spare) {
    const h = [...hunts.values()].filter(x => x.Listening && ids.has(x.Id) && warmWanted(x)).pop();
    if (h) {
      const free = DF.freeRamGB(), wp = freeHuntPort();
      if (free >= 4 && wp) { const sp = startHunt({ id: '', url: h.Url, label: h.Label, reuse: h.Reuse }, wp, true); sp.ForId = h.Id; }
      else if (!h.WarmSkipped) { h.WarmSkipped = true; DF.say('  (no spare server: ' + free + ' GB of RAM free, 4 needed' + (wp ? '' : '; no free port') + ')'); }
    }
  }
}

// ---------- the main loop ----------
let shown = 0, listening = false;
const start = Date.now();
let stopReason = '';
if (fs.existsSync(huntFailedFile)) { try { fs.unlinkSync(huntFailedFile); } catch {} }
for (const f of [wantedFile, huntMarker]) { try { fs.unlinkSync(f); } catch {} }

function loop() {
  const lines = DF.readSharedLines(srvLog);
  for (let i = shown; i < lines.length; i++) if (lines[i]) DF.say('  ' + lines[i]);
  if (lines.length > shown) shown = lines.length;
  if (!listening && lines.some(l => /LISTENING on UDP port/.test(l))) {
    listening = true;
    try { fs.writeFileSync(marker, '{"pid": ' + p.pid + ', "port": ' + Port + ', "host": "127.0.0.1"}', 'ascii'); } catch {}
    DF.say('');
    DF.say('SERVER IS UP.');
    DF.say('The launcher keeps this running while you play; the Stop button closes it.');
    DF.say('');
  }
  if (listening && !NoSecondServer) { try { stepHunt(); } catch (e) { DF.say('  [2nd] error: ' + e.message); } }
  if (p.exitCode !== null) { stopReason = 'the server process ended: ' + describeExit(p, start, engLog); return finish(); }
  if (!listening && Date.now() - start > WaitSeconds * 1000) { stopReason = 'it did not start listening within ' + WaitSeconds + ' s'; return finish(); }
  setTimeout(loop, 500);
}
loop();

function finish() {
  try { fs.unlinkSync(marker); } catch {}
  try { for (const h of [...hunts.values()]) stopHunt(h, 'the city server is stopping'); stopSpare('the city server is stopping'); } catch {}
  for (const f of [wantedFile, huntMarker]) { try { fs.unlinkSync(f); } catch {} }
  if (p.exitCode === null) { try { process.kill(p.pid, 'SIGKILL'); } catch {} }
  DF.say('');
  DF.say('Server stopped: ' + stopReason);

  // ---------- logs ----------
  const s = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
  const runDir = path.join(logDir, 'server_run_' + s);
  DF.ensureDir(runDir);
  for (const f of [srvLog, engLog, errLog]) { try { fs.copyFileSync(f, path.join(runDir, path.basename(f))); } catch {} }
  try {
    for (const e of fs.readdirSync(logDir)) if (/^place.*\.log$/.test(e)) { try { fs.renameSync(path.join(logDir, e), path.join(runDir, e)); } catch {} }
  } catch {}
  const eosLog = path.join(eosDir, 'eos_offline.log');
  if (fs.existsSync(eosLog)) { try { fs.copyFileSync(eosLog, path.join(runDir, 'eos_srv.log')); } catch {} }
  const gameLog = path.join(srvHome, 'AppData', 'Local', 'Archon', 'Saved', 'Logs', 'Archon.log');
  if (fs.existsSync(gameLog)) { try { fs.copyFileSync(gameLog, path.join(runDir, 'Archon_server.log')); } catch {} }
  const files = [];
  try {
    for (const e of fs.readdirSync(runDir)) {
      const p2 = path.join(runDir, e);
      try {
        let t = fs.readFileSync(p2, 'utf8');
        for (const secret of [process.env.COMPUTERNAME, process.env.USERNAME || process.env.USER]) if (secret) t = t.split(secret).join('XXXX');
        t = t.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, 'JWT_XXXX');
        fs.writeFileSync(p2, t);
        files.push({ name: e, data: Buffer.from(t, 'utf8') });
      } catch {}
    }
  } catch {}
  try { if (files.length) ZT.zipStore(path.join(uploadDir, 'server_logs.zip'), files); } catch {}
  DF.say('Logs: ' + runDir);
  process.exit(0);
}
})();
