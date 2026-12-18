// Dauntless Forever - Dauntless 1.6.2 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/start.js - the Linux port of tools/start.ps1 ("2 - PLAY.bat"): starts the local backend, then the game
// servers (through the deploy backend, which starts each server copy with Wine), then the game, in that order.
// When the game is closed, everything this package started is shut down again. -NoGame = Host Mode.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const DF = require('./dfport');
const C = require('./common');
const ZT = require('./ziptool');

const NoGame = process.argv.includes('-NoGame');

(async () => {
  DF.say('');
  DF.say('=== Dauntless 1.6.2 offline (Linux) ===');
  const cfg = DF.getCfg();
  if (!cfg) DF.fail('set-up has not been run yet. Press Set up in the launcher first.');
  const bin = path.join(cfg.GameDir, 'Archon', 'Binaries', 'Win64');
  if (DF.hash256(path.join(bin, 'dxgi.dll')) !== C.LoaderHash || DF.hash256(path.join(bin, 'UndauntedInternalServer.dll')) !== C.ServerHash)
    DF.fail('the game folder is missing files this package puts there (maybe the game was updated or checked). Run Set up again.');
  if (DF.hash256(path.join(cfg.GameDir, ...C.ExeRel.split('/'))) !== C.ExeHash)
    DF.fail('the game in the saved folder is no longer Dauntless 1.6.2. Run Set up again.');
  const node = DF.findNode();
  if (!node) DF.fail('Node.js was not found. Run Set up again from the launcher.');
  for (const f of [path.join(C.MetaDir, '.env'), path.join(C.DeployDir, '.env'), path.join(C.DataDir, 'player.key')])
    if (!fs.existsSync(f)) DF.fail('set-up did not finish last time. Run Set up again.');
  if (!DF.FAKE && !DF.findWine()) DF.fail('Wine was not found, and the game is a Windows build. Install it (sudo apt install wine64), then run Set up again.');
  if (!NoGame && DF.playerGame().length > 0) DF.fail('the game is already running. Close it first (or press Stop in the launcher).');

  DF.ensureDir(C.DataDir); DF.ensureDir(C.LogDir);
  // Your player name comes from the launcher (one name for every version): keep this account's name in step.
  if (/^[A-Za-z0-9_]{3,16}$/.test(process.env.DF_PLAYER_NAME || '') && process.env.DF_PLAYER_NAME !== cfg.PlayerName) {
    const r = spawnSync(node, [path.join(__dirname, '..', 'travel.js'), 'name', process.env.DF_PLAYER_NAME], { encoding: 'utf8', cwd: DF.ROOT, timeout: 120000 });
    if (r.status === 0) { cfg.PlayerName = process.env.DF_PLAYER_NAME; DF.saveCfg(cfg); DF.say('Player name: ' + cfg.PlayerName); }
  }

  // --- leftovers from a run that did not close properly
  C.stopEverything(true);
  DF.clearPorts([{ proto: 'tcp', lo: C.MetaPort, hi: C.MetaPort }, { proto: 'tcp', lo: C.DeployPort, hi: C.DeployPort }, { proto: 'udp', lo: 8770, hi: 8777 }], {});
  // add-on paks, put in place while nothing of the game runs
  spawnSync(node, [path.join(__dirname, '..', 'mod-paks.cjs'), cfg.GameDir], { encoding: 'utf8', cwd: DF.ROOT, timeout: 300000 });
  try { for (const e of fs.readdirSync(C.DeployDir)) if (/^UndauntedServer_.*\.log$/.test(e)) fs.unlinkSync(path.join(C.DeployDir, e)); } catch {}

  // DF-DOJO: PCs with less than 32 GB of memory; data/dojo.txt = on / off overrides it
  try {
    let pick = '';
    const df = path.join(C.DataDir, 'dojo.txt');
    if (fs.existsSync(df)) pick = fs.readFileSync(df, 'utf8').trim().toLowerCase();
    const gb = Math.round(require('os').totalmem() / 1073741824 * 10) / 10;
    const off = pick === 'on' ? false : pick === 'off' ? true : gb < 30;
    if (off) DF.say('    Training Dojo starts only when someone goes there (' + gb + ' GB of memory; under 32 GB it is off to save memory). A file data/dojo.txt with the word on turns it on.');
  } catch {}

  const metaLog = fs.openSync(path.join(C.LogDir, 'metagame.log'), 'a');
  const metaErr = fs.openSync(path.join(C.LogDir, 'metagame.err'), 'a');
  const depLogPath = path.join(C.LogDir, 'deploy.log');
  const depLog = fs.openSync(depLogPath, 'a');
  const depErr = fs.openSync(path.join(C.LogDir, 'deploy.err'), 'a');

  function saveServerLogs() {
    const files = [];
    const add = (p, name) => { try { if (fs.existsSync(p)) files.push({ name, data: fs.readFileSync(p) }); } catch {} };
    add(path.join(C.LogDir, 'metagame.log'), 'metagame.log');
    add(path.join(C.LogDir, 'metagame.err'), 'metagame.err');
    add(depLogPath, 'deploy.log');
    add(path.join(C.LogDir, 'deploy.err'), 'deploy.err');
    try { for (const e of fs.readdirSync(C.DeployDir)) if (/^UndauntedServer_.*\.log$/.test(e)) add(path.join(C.DeployDir, e), e); } catch {}
    try { if (files.length) ZT.zipStore(path.join(DF.ROOT, 'upload', 'server_logs.zip'), files); } catch {}
  }
  function stopAndFail(text) {
    C.stopEverything(true);
    saveServerLogs();
    DF.fail(text + '\n         The logs are in upload/server_logs.zip if you need help.');
  }

  // --- 1. backend (accounts, inventory, progression)
  DF.say('1/3 Starting the local backend...');
  // The env the backends read: Ramsgate events, the Hunt Pass season, the Game Rules.
  const env = { ...process.env };
  env.CITY_EVENTS_ON = ''; env.CITY_EVENTS_OFF = ''; env.CITY_EVENTS_AUTO = '1';
  try {
    const eventsFile = path.join(C.DataDir, 'city_events.txt');
    if (fs.existsSync(eventsFile)) {
      const text = fs.readFileSync(eventsFile, 'utf8');
      if (!/#\s*keys:\s*event=auto\b/.test(text)) env.CITY_EVENTS_AUTO = '';
      for (const line of text.split(/\r?\n/)) {
        let m = /^\s*on\s*=\s*([A-Za-z0-9_,/.\s]+)$/.exec(line); if (m) env.CITY_EVENTS_ON = m[1].replace(/\s/g, '');
        else { m = /^\s*off\s*=\s*([A-Za-z0-9_,/.\s]+)$/.exec(line); if (m) env.CITY_EVENTS_OFF = m[1].replace(/\s/g, ''); }
      }
      if (env.CITY_EVENTS_ON || env.CITY_EVENTS_OFF) DF.say('    Ramsgate events: on [' + env.CITY_EVENTS_ON + '] off [' + env.CITY_EVENTS_OFF + ']');
    }
  } catch {}
  if (env.CITY_EVENTS_AUTO) DF.say('    Ramsgate events: automatic (holidays by the calendar)');
  try {
    const seasonsDir = path.join(DF.ROOT, 'seasons');
    if (fs.existsSync(path.join(seasonsDir, 'index.json'))) {
      let seasonKey = 'mega';
      try {
        const k = fs.readFileSync(path.join(C.DataDir, 'season.txt'), 'utf8').trim();
        if (/^[A-Za-z0-9_.-]+$/.test(k) && fs.existsSync(path.join(seasonsDir, k + '.json'))) seasonKey = k;
        else if (k) DF.say("    Season '" + k + "' is not in this package; using the Mega Hunt Pass.");
      } catch {}
      env.HUNTPASS_SEASONS_DIR = seasonsDir;
      env.HUNTPASS_SEASON = seasonKey;
      try {
        const idx = JSON.parse(fs.readFileSync(path.join(seasonsDir, 'index.json'), 'utf8'));
        const st = (idx.seasons || []).find(s => s.key === seasonKey);
        if (st) DF.say('    Hunt Pass season: ' + st.title + ' (' + st.levels + ' levels)');
      } catch {}
    }
  } catch {}
  // Game Rules: defaults from rules.json, the player's picks from data/rules.txt (each becomes a RULE_ variable)
  try {
    const rulesDef = path.join(DF.ROOT, 'rules.json');
    if (fs.existsSync(rulesDef)) {
      const picked = {};
      try {
        for (const line of fs.readFileSync(path.join(C.DataDir, 'rules.txt'), 'utf8').split(/\r?\n/)) {
          const m = /^\s*([a-z_]+)\s*=\s*([0-9.]+)\s*$/.exec(line);
          if (m) picked[m[1]] = m[2];
        }
      } catch {}
      const shown = [];
      for (const r of (JSON.parse(fs.readFileSync(rulesDef, 'utf8')).rules || [])) {
        if (!/^RULE_[A-Z_]+$/.test(r.env || '')) continue;
        let val = String(r.default);
        const ok = (r.choices || []).map(c => String(c[0]));
        if (picked[r.key] && ok.includes(picked[r.key])) val = picked[r.key];
        env[r.env] = val;
        const label = (r.choices || []).find(c => String(c[0]) === val);
        if ((val !== '1' || ['free_crafting', 'unlimited_resupply', 'rare_core_kill', 'trial_boss'].includes(r.key)) && val !== '0')
          shown.push(r.title + ' ' + (label ? label[1] : val));
      }
      if (shown.length) DF.say('    Game Rules: ' + shown.join(', '));
    }
  } catch (e) { DF.say('    Could not read the Game Rules; playing with normal rules. (' + e.message + ')'); }

  const meta = spawn(node, ['--env-file=.env', 'dist/server.js'], { cwd: C.MetaDir, env, stdio: ['ignore', metaLog, metaErr] });
  try { fs.writeFileSync(path.join(C.DataDir, 'metagame.pid'), String(meta.pid)); } catch {}
  let t0 = Date.now();
  while (!(await C.metaUp())) {
    if (meta.exitCode !== null) stopAndFail('the local backend stopped right away.');
    if (Date.now() - t0 > 45000) stopAndFail('the local backend did not start within 45 seconds.');
    await new Promise((r) => setTimeout(r, 500));
  }
  DF.say('    Local backend: running.');

  // --- 2. game servers. The deploy server starts Ramsgate (8777) and the Training Dojo (8776), and a new server copy
  //        for each hunt. On Linux every copy runs through the wrapper set-up made (Wine, the servers' own prefix).
  DF.say('2/3 Starting the game servers (hidden). This takes a minute or two, please wait...');
  const modsMode = C.getModsMode();
  const modsReady = modsMode.On && C.invokeModsPrepare();
  const serverMods = modsMode.Servers && modsReady;
  if (serverMods) { env.DF_SERVER_MODS = '1'; DF.say('Modded mode: your servers run your UE4SS mods too.'); }
  else delete env.DF_SERVER_MODS;
  const deploy = spawn(node, ['--env-file=.env', 'dist/server.js'], { cwd: C.DeployDir, env, stdio: ['ignore', depLog, depErr] });
  try { fs.writeFileSync(path.join(C.DataDir, 'deploy.pid'), String(deploy.pid)); } catch {}
  t0 = Date.now();
  while (!DF.udpPortOpen(C.RamsgatePort)) {
    if (deploy.exitCode !== null) stopAndFail('the program that starts the game servers stopped.');
    if (meta.exitCode !== null) stopAndFail('the local backend stopped.');
    let depText = '';
    try { depText = fs.readFileSync(depLogPath, 'utf8'); } catch {}
    if (/Could not start the game server on port \d+: (\w+)/.test(depText)) {
      stopAndFail('the game server copies could not start (' + RegExp.$1 + '). Was the game moved? Run Set up again.');
    }
    if ((depText.match(/HAS FALLEN|Dojo Crashed/g) || []).length >= 2 || /GAME SERVER KEEPS FAILING/.test(depText))
      stopAndFail('the game server copies close right after they start. That is usually a Wine problem: run\n' +
        '         WINEPREFIX=' + DF.prefixDir('srv') + ' wine ' + path.join(cfg.GameDir, ...C.ExeRel.split('/')) + ' -server -nullrhi -log\n' +
        '         in a terminal and read what it says, then send your logs.');
    if (Date.now() - t0 > 240000) stopAndFail('the Ramsgate server was not ready after 4 minutes.');
    await new Promise((r) => setTimeout(r, 2000));
    if (Math.round((Date.now() - t0) / 1000) % 10 === 0) DF.say('    still starting... ' + Math.round((Date.now() - t0) / 1000) + ' s');
  }
  DF.say('    Game servers: ready after ' + Math.round((Date.now() - t0) / 1000) + ' s.');

  let playOk = true;
  if (NoGame) {
    // --- 3. Host Mode: no game here. Keep watch until asked to stop.
    DF.say('3/3 Host Mode: the server is up. No game window; press Play in the launcher to join it from this PC.');
    const stopFile = path.join(C.DataDir, 'hostmode_stop');
    try { fs.unlinkSync(stopFile); } catch {}
    let ramsDown = null;
    while (true) {
      if (fs.existsSync(stopFile)) { try { fs.unlinkSync(stopFile); } catch {} DF.say('Host Mode: asked to stop.'); break; }
      if (meta.exitCode !== null) stopAndFail('the local backend stopped while hosting.');
      if (deploy.exitCode !== null) stopAndFail('the program that starts the game servers stopped while hosting.');
      if (DF.udpPortOpen(C.RamsgatePort)) ramsDown = null;
      else if (!ramsDown) ramsDown = Date.now();
      else if (Date.now() - ramsDown > 180000) stopAndFail('Ramsgate has been down for 3 minutes.');
      await new Promise((r) => setTimeout(r, 3000));
    }
  } else {
    // --- 3. the game (this script waits until it is closed)
    DF.say('3/3 Starting the game...');
    const play = spawn(node, ['--', path.join(__dirname, 'play.js')], { cwd: DF.ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve) => {
      play.stdout.on('data', (d) => { for (const l of d.toString('utf8').split(/\r?\n/)) if (l.trim()) DF.say(l); });
      play.stderr.on('data', (d) => { for (const l of d.toString('utf8').split(/\r?\n/)) if (l.trim()) DF.say('    ' + l.trim()); });
      play.on('exit', (code) => { if (code !== 0) playOk = false; resolve(); });
      play.on('error', () => { playOk = false; resolve(); });
    });
  }

  // --- shut down
  DF.say('');
  DF.say('Shutting down the game servers and the local backend...');
  C.stopEverything(true);
  await new Promise((r) => setTimeout(r, 2000));
  saveServerLogs();
  DF.say('');
  if (playOk) DF.say('All closed. Your progress is saved (in the data folder). See you next time!');
  else DF.say('All closed. Something went wrong above; the logs are in the upload folder if you need help.');
  process.exit(playOk ? 0 : 1);
})();
