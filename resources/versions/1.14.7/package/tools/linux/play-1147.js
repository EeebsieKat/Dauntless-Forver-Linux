// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/play.js - the Linux port of tools/play-1147.ps1: starts the Dauntless 1.14.7 game itself, with its own
// private settings folder (its own Wine prefix) and the offline sign-in. Normally started by tools/linux/start.js
// after the backend and the server are up. Waits until the game closes, then packs the logs.
//   node tools/linux/play.js [-JoinHost <address>]
'use strict';
const fs = require('fs');
const path = require('path');
const DF = require('./dfport');
const C = require('./common');
const ZT = require('./ziptool');

(async () => {   // CommonJS has no top-level await; the whole script is one async run

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
};
const JoinHost = arg('-JoinHost', '');
const EosDirOverride = arg('-EosDirOverride', '');

const cfg = DF.getCfg();
if (!cfg) { DF.say(''); DF.say('STOPPED: set-up has not been run yet. Press Set up in the launcher first.'); process.exit(1); }
const Bin = path.join(cfg.GameDir, 'Archon', 'Binaries', 'Win64');
const Exe = path.join(Bin, 'Dauntless-Win64-Shipping.exe');
const GameEos = path.join(Bin, 'EOSSDK-Win64-Shipping.dll');
const HomeDir = path.join(DF.ROOT, 'home');
const EosDir = EosDirOverride || path.join(DF.ROOT, 'eos');

// Your player name comes from the launcher (one name for every version): the game reads it from eos_offline.ini.
if (/^[A-Za-z0-9_]{3,16}$/.test(process.env.DF_PLAYER_NAME || '')) {
  DF.ensureDir(EosDir);
  C.setEosName(path.join(EosDir, 'eos_offline.ini'), process.env.DF_PLAYER_NAME);
}
const stampNow = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
const RunDir = path.join(DF.ROOT, 'logs', 'run_' + stampNow);
const Upload = path.join(DF.ROOT, 'upload');
let GameArgs = '-EpicPortal -AUTH_TYPE=accountportal -AUTH_LOGIN=unused -AUTH_PASSWORD=unused';
GameArgs = C.addGameLanguage(GameArgs);

// --- checks before start
function recorderUp() {
  return new Promise((resolve) => {
    const req = require('http').get({ host: '127.0.0.1', port: 63000, path: '/_recorder/ping', timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}
function fail(t) { DF.say(''); DF.say('STOPPED: ' + t); process.exit(1); }
if (DF.playerGame().length > 0) fail('the game is already running. Close it first.');
if (DF.hash256(GameEos) !== C.StandInHash) fail('the offline sign-in is not in the game folder (maybe the game was updated or checked). Run Set up again.');
if (JoinHost) {
  const ok = await (new Promise((resolve) => {
    const req = require('http').get({ host: JoinHost, port: 63000, path: '/_recorder/ping', timeout: 8000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  }));
  if (!ok) fail('the host at ' + JoinHost + ' does not answer. Is their game open?');
} else {
  if (!(await recorderUp())) fail('the local backend is not running. Start the game with Play in the launcher.');
  if (!fs.existsSync(path.join(DF.ROOT, 'data', 'server.json'))) DF.say('Note: no game server is running, so the game will wait after the opening video.');
}

for (const d of [path.join(HomeDir, 'AppData', 'Local'), path.join(HomeDir, 'AppData', 'Roaming'), path.join(HomeDir, 'Documents'), EosDir, RunDir, Upload]) DF.ensureDir(d);

// --- the backend addresses go into the PRIVATE settings folder only (your normal Dauntless settings are not touched)
const PrivCfg = path.join(HomeDir, 'AppData', 'Local', 'Archon', 'Saved', 'Config', 'WindowsClient');
DF.ensureDir(PrivCfg);
if (JoinHost) {
  // every backend address points at the host instead of this PC
  const gi = fs.readFileSync(path.join(DF.ROOT, 'profile', 'Game.ini'), 'utf8').replace(/127\.0\.0\.1/g, JoinHost);
  DF.writeAsciiCrlf(path.join(PrivCfg, 'Game.ini'), gi);
} else {
  fs.copyFileSync(path.join(DF.ROOT, 'profile', 'Game.ini'), path.join(PrivCfg, 'Game.ini'));
}
// DF-CHAT-1147: in-game text chat goes to the backend's port 63000
C.setChatConfig(PrivCfg, JoinHost || '127.0.0.1', 63000);
const eosLog = path.join(EosDir, 'eos_offline.log');
let eosLogStart = 0;
try { eosLogStart = fs.statSync(eosLog).size; } catch {}

// --- start the game with a private home (its own Wine prefix, pointing at home/)
const pfx = DF.ensurePrefix('main', HomeDir);
const envExtra = { EOS_OFFLINE_DIR: DF.winPath(EosDir), D1147_DIR: DF.winPath(DF.ROOT) };
const m = C.getModsMode();
if (m.TrialsRetry) { envExtra.D1147_CLIENT_BADGE = 'TR'; DF.say('Trials Quick Retry on: a spare trial server warms up while you play (TR shows in the corner).'); }
if (m.On) {
  if (m.BossBar) { envExtra.D1147_CLIENT_BOSSBAR = '1'; DF.say('Modded mode: Boss Health Bar on (windowed or borderless window mode).'); }
  // UE4SS loads through the loader with -dfmods (its own windows are hidden inside the game)
  try {
    const r = require('child_process').execFileSync(DF.findNode(), [path.join(__dirname, '..', 'ue4ss.cjs'), 'prepare'], { encoding: 'utf8', cwd: DF.ROOT, timeout: 60000 });
    const j = JSON.parse(r.trim().split('\n').pop());
    if (j.ok && j.on) { GameArgs += ' -dfmods'; DF.say('Modded mode: UE4SS mods on.'); }
    else if (j.error) DF.say('Mods: ' + j.error + ' UE4SS mods are off this time.');
  } catch { DF.say('Mods: could not get UE4SS ready. UE4SS mods are off this time.'); }
}
const clientLog = path.join(DF.ROOT, 'logs', 'client_engine.log');
GameArgs += ' -stdout -FullStdOutLogOutput';
DF.say("The game's own log goes to logs/client_engine.log.");
const env = DF.gameEnv(pfx, envExtra);
const p = DF.spawnGame({ exe: Exe, args: GameArgs.split(' '), pfx, env, cwd: Bin });
const logStream = fs.createWriteStream(clientLog, { flags: 'w' });
p.stdout && p.stdout.pipe(logStream);
p.stderr && p.stderr.pipe(fs.createWriteStream(clientLog.replace(/\.log$/, '_err.log'), { flags: 'w' }));
DF.say('');
DF.say('THE GAME IS STARTING (it can take a minute to show up). Have fun!');
DF.say('The first start takes longer: Wine builds its shader cache once.');
// DF-FIX4: while the game runs, pass on why a hunt server failed (tools/linux/server.js writes data/server_hunt_failed.json)
const huntFailedFile = path.join(DF.ROOT, 'data', 'server_hunt_failed.json');
let lastFailed = '';
const startTime = Date.now();
await new Promise((resolve) => {
  const t = setInterval(() => {
    if (p.exitCode !== null) { clearInterval(t); resolve(); return; }
    try {
      if (fs.existsSync(huntFailedFile)) {
        const t2 = fs.readFileSync(huntFailedFile, 'utf8');
        if (t2 !== lastFailed) {
          lastFailed = t2;
          const mm = /"reason":"([^"]*)"/.exec(t2);
          if (mm) DF.say('HUNT SERVER FAILED: ' + mm[1]);
        }
      }
    } catch {}
  }, 2000);
});
try { logStream.end(); } catch {}
DF.say('Game closed at ' + new Date().toTimeString().slice(0, 8) + '.')
await new Promise((r) => setTimeout(r, 2000));

// --- collect logs (for asking for help)
try {
  if (fs.existsSync(eosLog)) {
    const fd = fs.openSync(eosLog, 'r');
    const stat = fs.statSync(eosLog);
    const len = Math.max(0, stat.size - eosLogStart);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, eosLogStart);
    fs.writeFileSync(path.join(RunDir, 'eos_offline_this_run.log'), buf);
    fs.closeSync(fd);
  }
  const collect = (base, prefix) => {
    const walk = (d) => {
      let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.(log|txt|xml|runtime-xml)$/i.test(e.name) && !/(NVIDIA|AMD|D3DSCache|DXCache|GLCache)/i.test(f)) {
          try {
            const st = fs.statSync(f);
            if (st.mtimeMs >= startTime - 60000) {
              const rel = prefix + path.relative(base, f).replace(/[\\/:]/g, '_');
              fs.copyFileSync(f, path.join(RunDir, rel));
            }
          } catch {}
        }
      }
    };
    walk(base);
  };
  collect(HomeDir, '');   // on Linux the game's own settings live in the private home too (the prefix points there)
  for (const extra of [clientLog, clientLog.replace(/\.log$/, '_err.log')]) {
    try { if (fs.existsSync(extra)) fs.copyFileSync(extra, path.join(RunDir, path.basename(extra))); } catch {}
  }
  const files = [];
  for (const e of fs.readdirSync(RunDir)) {
    const f = path.join(RunDir, e);
    try {
      let t = fs.readFileSync(f, 'utf8');
      for (const secret of [process.env.COMPUTERNAME, process.env.USERNAME || process.env.USER]) if (secret) t = t.split(secret).join('XXXX');
      t = t.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, 'JWT_XXXX');
      fs.writeFileSync(f, t);
      files.push({ name: e, data: Buffer.from(t, 'utf8') });
    } catch {}
  }
  const zip = path.join(Upload, 'client_logs.zip');
  try { fs.unlinkSync(zip); } catch {}
  if (files.length) ZT.zipStore(zip, files);
} catch (e) { DF.say('Could not collect the logs: ' + e.message); }
process.exit(0);
})();
