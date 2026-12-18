// Dauntless Forever - Dauntless 1.6.2 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/play.js - the Linux port of tools/play-162.ps1: starts the Dauntless 1.6.2 game itself, logged in to the
// local backend, with a private settings folder (its own Wine prefix). Normally started by tools/linux/start.js.
'use strict';
const fs = require('fs');
const path = require('path');
const DF = require('./dfport');
const C = require('./common');
const ZT = require('./ziptool');

(async () => {
  const cfg = DF.getCfg();
  if (!cfg) { DF.say(''); DF.say('STOPPED: set-up has not been run yet. Press Set up in the launcher first.'); process.exit(1); }
  const Bin = path.join(cfg.GameDir, 'Archon', 'Binaries', 'Win64');
  const Exe = path.join(Bin, 'Dauntless-Win64-Shipping.exe');

  if (DF.playerGame().length > 0) { DF.say(''); DF.say('STOPPED: the game is already running. Close it first.'); process.exit(1); }
  if (!(await C.metaUp())) { DF.say(''); DF.say('STOPPED: the local backend is not running. Start the game with Play in the launcher.'); process.exit(1); }
  const keyFile = path.join(C.DataDir, 'player.key');
  let key = '';
  try { key = fs.readFileSync(keyFile, 'utf8').trim(); } catch {}
  if (!key.startsWith('UUK_')) { DF.say(''); DF.say('STOPPED: your account key (data/player.key) is missing. Run Set up again.'); process.exit(1); }

  // private settings folder: your normal Dauntless settings are not touched
  const privCfg = path.join(C.HomeDir, 'AppData', 'Local', 'Archon', 'Saved', 'Config', 'WindowsClient');
  for (const d of [privCfg, path.join(C.HomeDir, 'AppData', 'Roaming'), path.join(C.HomeDir, 'Documents')]) DF.ensureDir(d);
  fs.copyFileSync(path.join(DF.ROOT, 'profile', 'Game.ini'), path.join(privCfg, 'Game.ini'));
  C.setChatConfig(privCfg, '127.0.0.1', C.MetaPort);
  C.setMenuBackground(privCfg);

  // The first argument is the backend address; the DLL in client mode points the game at it.
  let gameArgs = ['127.0.0.1:' + C.MetaPort, '-AUTH_PASSWORD=' + key, '-AUTH_LOGIN=unused', '-AUTH_TYPE=exchangecode',
    '-epicapp=appidlol', '-epicenv=Prod', '-EpicPortal', '-epicusername=usernamelol', '-epicuserid=useridlol',
    '-epiclocale=en-US', '-epicsandboxid=sandboxidlol', '-epicdeploymentid=deploymentidlol'];
  gameArgs = C.addGameLanguage(gameArgs.join(' ')).split(' ');
  // modded mode (launcher: 1.6.2 > Mods)
  const envExtra = {};
  const m = C.getModsMode();
  if (m.On) {
    if (m.Meter) { envExtra.DF_METER_DIR = path.join(C.DataDir, 'meter'); DF.say('Modded mode: the damage meter saves its numbers in the data folder.'); }
    if (C.invokeModsPrepare()) { gameArgs.push('-dfmods'); DF.say('Modded mode: UE4SS mods on.'); }
  }

  const pfx = DF.ensurePrefix('main', C.HomeDir);
  const env = DF.gameEnv(pfx, envExtra);
  const startTime = Date.now();
  const p = DF.spawnGame({ exe: Exe, args: gameArgs, pfx, env, cwd: Bin });
  DF.say('');
  DF.say('THE GAME IS STARTING (it can take a minute to show up). Have fun!');
  DF.say('The first start takes longer: Wine builds its shader cache once.');
  DF.say('If a popup about anti-cheat or "IGameClient" appears, click OK: that is normal offline.');
  await new Promise((resolve) => { p.on('exit', () => resolve()); p.on('error', () => resolve()); });
  DF.say('Game closed at ' + new Date().toTimeString().slice(0, 8) + '.');
  await new Promise((r) => setTimeout(r, 2000));

  // collect the game's logs (for asking for help)
  try {
    const RunDir = path.join(C.LogDir, 'run_' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15));
    DF.ensureDir(RunDir);
    const savedDirs = [path.join(C.HomeDir, 'AppData', 'Local', 'Archon', 'Saved')];
    const files = [];
    for (const sd of savedDirs) {
      for (const sub of ['Logs', 'Crashes']) {
        const dir = path.join(sd, sub);
        let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
        for (const e of ents) {
          const f = path.join(dir, e.name);
          try {
            const st = fs.statSync(f);
            if (st.mtimeMs >= startTime - 60000 && /\.(log|txt|xml|runtime-xml|dmp)$/i.test(e.name)) {
              const rel = 'game_' + sub + '_' + e.name.replace(/[\\/:]/g, '_');
              fs.copyFileSync(f, path.join(RunDir, rel));
            }
          } catch {}
        }
      }
    }
    for (const extra of [path.join(Bin, 'UndauntedClient.log'), path.join(C.HomeDir, 'AppData', 'Local', 'd162_dxgi.log')]) {
      try { if (fs.existsSync(extra)) fs.copyFileSync(extra, path.join(RunDir, path.basename(extra))); } catch {}
    }
    for (const e of fs.readdirSync(RunDir)) {
      const f = path.join(RunDir, e);
      try {
        let t = fs.readFileSync(f, 'utf8');
        for (const secret of [process.env.COMPUTERNAME, process.env.USERNAME || process.env.USER]) if (secret) t = t.split(secret).join('XXXX');
        t = t.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, 'JWT_XXXX')
             .replace(/UUK_[0-9A-Za-z]+/g, 'UUK_XXXX');
        fs.writeFileSync(f, t);
        files.push({ name: e, data: Buffer.from(t, 'utf8') });
      } catch {}
    }
    const zip = path.join(DF.ROOT, 'upload', 'client_logs.zip');
    try { fs.unlinkSync(zip); } catch {}
    if (files.length) ZT.zipStore(zip, files);
  } catch (e) { DF.say('Could not collect the logs: ' + e.message); }
  process.exit(0);
})();
