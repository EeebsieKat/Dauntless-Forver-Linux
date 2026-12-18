// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/start.js - the Linux port of tools/start.ps1 ("2 - PLAY.bat"): starts the local backend, then the game
// server, then the game, in that order. When the game is closed, the server and the backend are shut down again.
// -NoGame (Host Mode): no game window; the backend and the game server stay up until data/hostmode_stop appears.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const DF = require('./dfport');
const C = require('./common');

const NoGame = process.argv.includes('-NoGame');
const has = (name) => process.argv.includes(name);

(async () => {
  DF.say('');
  DF.say('=== Dauntless 1.14.7 offline (Linux) ===');
  const cfg = DF.getCfg();
  if (!cfg) DF.fail('set-up has not been run yet. Press Set up in the launcher first.');
  const bin = path.join(cfg.GameDir, 'Archon', 'Binaries', 'Win64');
  if (DF.hash256(path.join(bin, 'EOSSDK-Win64-Shipping.dll')) !== C.StandInHash || DF.hash256(path.join(bin, 'dxgi.dll')) !== C.LoaderHash)
    DF.fail('the game folder is missing files this package puts there (maybe the game was updated or checked). Run Set up again.');
  for (const gp of C.GamePaks) {
    if (DF.hash256(path.join(cfg.GameDir, 'Archon', 'Content', 'Paks', gp.Name)) !== gp.Hash)
      DF.fail('the ' + gp.What + ' is not in the game folder yet (new in these server files). Run Set up again.');
  }
  const node = DF.findNode();
  if (!node) DF.fail('Node.js was not found. Run Set up again from the launcher.');
  if (!NoGame && DF.playerGame().length > 0) DF.fail('the game is already running. Close it first (or press Stop in the launcher).');

  const dataDir = path.join(DF.ROOT, 'data');
  DF.ensureDir(dataDir); DF.ensureDir(path.join(DF.ROOT, 'logs'));

  // --- leftovers from a run that did not close properly
  const left = DF.serverCopies();
  if (left.length > 0) {
    DF.say('Closing ' + left.length + ' leftover server copy(ies) from last time...');
    for (const c of left) DF.stopPid(c.pid);
    await new Promise((r) => setTimeout(r, 2000));
  }
  for (const f of ['server.json', 'server_hunt.json', 'wanted.json']) { const fp = path.join(dataDir, f); try { fs.unlinkSync(fp); } catch {} }

  // --- leftovers on this package's ports (a backend from an earlier run, a join helper): close them
  DF.clearPorts([{ proto: 'tcp', lo: 63000, hi: 63027 }, { proto: 'udp', lo: 8780, hi: 8787 }], {});

  // DF-DOJO (Oct 20): PCs with 8 GB of memory or less; data/dojo.txt = on / off overrides it
  try {
    let pick = '';
    const df = path.join(dataDir, 'dojo.txt');
    if (fs.existsSync(df)) pick = fs.readFileSync(df, 'utf8').trim().toLowerCase();
    const gb = DF.freeRamGB();
    const off = pick === 'on' ? false : pick === 'off' ? true : gb < 10;
    if (off) DF.say('    Training Grounds stays off on this PC (' + gb + ' GB of memory; with 8 GB or less it is off to save memory). A file data/dojo.txt with the word on turns it on.');
  } catch {}

  // --- 1. backend
  function recorderUp() {
    return new Promise((resolve) => {
      const req = require('http').get({ host: '127.0.0.1', port: 63000, path: '/_recorder/ping', timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
      req.on('error', () => resolve(false));
      req.on('timeout', () => { req.destroy(); resolve(false); });
    });
  }
  const recorder = path.join(DF.ROOT, 'backend', 'recorder-1147.js');
  let recProc = null;
  if (await recorderUp()) DF.say('1/3 Local backend: already running.');
  else {
    DF.say('1/3 Starting the local backend...');
    const recOut = fs.openSync(path.join(DF.ROOT, 'logs', 'recorder.out.log'), 'a');
    const recErr = fs.openSync(path.join(DF.ROOT, 'logs', 'recorder.err.log'), 'a');
    recProc = spawn(node, ['--', recorder, '--dir', DF.ROOT], { cwd: DF.ROOT, detached: false, stdio: ['ignore', recOut, recErr] });
    try { fs.writeFileSync(path.join(dataDir, 'recorder.pid'), String(recProc.pid)); } catch {}
    const t0 = Date.now();
    while (!(await recorderUp())) {
      if (recProc.exitCode !== null) {
        let why = '';
        try { why = fs.readFileSync(path.join(DF.ROOT, 'logs', 'recorder.err.log'), 'utf8').split('\n').slice(-3).join(' ').trim().slice(0, 300); } catch {}
        if (why) DF.say('    The backend said: ' + why);
        DF.fail('the local backend stopped right away (exit code ' + recProc.exitCode + '). If this keeps happening, press Stop in the launcher, then try again.');
      }
      if (Date.now() - t0 > 30000) DF.fail('the local backend did not start within 30 seconds.');
      await new Promise((r) => setTimeout(r, 500));
    }
    DF.say('    Local backend: running.');
  }

  // --- 2. game server (hidden)
  DF.say('2/3 Starting the game server. This takes about a minute, please wait...');
  const serverJs = path.join(__dirname, 'server-1147.js');
  const srv = spawn(node, ['--', serverJs, '-Run'], { cwd: DF.ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvOut = '';
  srv.stdout.on('data', (d) => { srvOut += d.toString('utf8'); for (const l of d.toString('utf8').split(/\r?\n/)) if (l.trim()) DF.say('    ' + l.trim()); });
  srv.stderr.on('data', (d) => { for (const l of d.toString('utf8').split(/\r?\n/)) if (l.trim()) DF.say('    ' + l.trim()); });
  const marker = path.join(dataDir, 'server.json');
  const t0 = Date.now();
  while (!fs.existsSync(marker)) {
    if (srv.exitCode !== null) DF.fail('the game server stopped before it was ready. Look at upload/server_logs.zip, or send your logs.');
    if (Date.now() - t0 > 300000) DF.fail('the game server was not ready after 5 minutes.');
    await new Promise((r) => setTimeout(r, 2000));
    if (Math.round((Date.now() - t0) / 1000) % 10 === 0) DF.say('    still starting... ' + Math.round((Date.now() - t0) / 1000) + ' s');
  }
  DF.say('    Game server: ready after ' + Math.round((Date.now() - t0) / 1000) + ' s.');

  let playOk = true;
  let hostFail = '';
  if (NoGame) {
    // --- 3. Host Mode: no game here. Keep watch until asked to stop.
    DF.say('3/3 Host Mode: the server is up. No game window; press Play in the launcher to join it from this PC.');
    const stopFile = path.join(dataDir, 'hostmode_stop');
    try { fs.unlinkSync(stopFile); } catch {}
    let recMiss = 0;
    while (true) {
      if (fs.existsSync(stopFile)) { try { fs.unlinkSync(stopFile); } catch {} DF.say('Host Mode: asked to stop.'); break; }
      if (recProc && recProc.exitCode !== null) { hostFail = 'the local backend stopped while hosting (see logs/recorder.err.log).'; break; }
      if (!recProc) { if (await recorderUp()) recMiss = 0; else recMiss++; if (recMiss >= 3) { hostFail = 'the local backend stopped answering while hosting.'; break; } }
      if (srv.exitCode !== null) { hostFail = 'the game server stopped while hosting (see logs/server_8780.log).'; break; }
      await new Promise((r) => setTimeout(r, 3000));
    }
  } else {
    // --- 3. the game (this script waits until it is closed)
    DF.say('3/3 Starting the game...');
    const play = spawn(node, ['--', path.join(__dirname, 'play-1147.js')], { cwd: DF.ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve) => {
      play.stdout.on('data', (d) => { for (const l of d.toString('utf8').split(/\r?\n/)) if (l.trim()) DF.say(l.replace(/^    /, '    ')); });
      play.stderr.on('data', (d) => { for (const l of d.toString('utf8').split(/\r?\n/)) if (l.trim()) DF.say('    ' + l.trim()); });
      play.on('exit', (code) => { if (code !== 0) playOk = false; resolve(); });
      play.on('error', () => { playOk = false; resolve(); });
    });
  }

  // --- shut down
  DF.say('');
  DF.say('Shutting down the game server and the local backend...');
  for (const c of DF.serverCopies()) DF.stopPid(c.pid);
  const s0 = Date.now();
  while (srv.exitCode === null && Date.now() - s0 < 60000) await new Promise((r) => setTimeout(r, 1000));   // it packs its logs, then closes
  if (srv.exitCode === null) { try { process.kill(srv.pid, 'SIGKILL'); } catch {} }
  for (const c of DF.serverCopies()) DF.stopPid(c.pid);
  const pidFile = path.join(dataDir, 'recorder.pid');
  let recPid = recProc ? recProc.pid : 0;
  if (!recPid && fs.existsSync(pidFile)) recPid = parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10) || 0;
  if (recPid && DF.pidIsNode(recPid)) { try { process.kill(recPid, 'SIGKILL'); } catch {} }
  try { fs.unlinkSync(pidFile); } catch {}
  DF.say('');
  if (hostFail) { DF.say('STOPPED: ' + hostFail); process.exit(1); }
  if (playOk) DF.say('All closed. Your progress is saved (data/state.json). See you next time!');
  else DF.say('All closed. Something went wrong above; the logs are in the upload folder if you need help.');
  process.exit(playOk ? 0 : 1);
})();
