// Dauntless Forever - Dauntless 1.6.2 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/setup.js - the Linux port of tools/setup.ps1 ("1 - SETUP.bat"): one-time set-up for playing Dauntless 1.6.2
// offline. Started by the launcher, with every question answered (the game folder and the player name come from it).
//   node tools/linux/setup.js             set up (safe again at any time; it only fixes what is missing)
//   node tools/linux/setup.js -Uninstall  put the game folder back the way Epic shipped it
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const DF = require('./dfport');
const C = require('./common');

const Uninstall = process.argv.includes('-Uninstall');
const backupDir = path.join(DF.ROOT, 'backup');
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
const nodeBin = DF.findNode();
const npmBin = path.join(path.dirname(nodeBin), 'npm');

DF.say('');
DF.say('=== Dauntless 1.6.2 offline - set-up (Linux) ===');
DF.say('');

const loaderSrc = path.join(DF.ROOT, 'bin', 'dxgi.dll');
const serverSrc = path.join(DF.ROOT, 'bin', 'UndauntedInternalServer.dll');

function runNode(args, opts) {
  const r = spawnSync(nodeBin, args, Object.assign({ encoding: 'utf8', cwd: DF.ROOT, timeout: 600000 }, opts || {}));
  if (r.stdout) for (const l of String(r.stdout).split(/\r?\n/)) if (l.trim()) DF.say('    ' + l.trim());
  if (r.stderr) for (const l of String(r.stderr).split(/\r?\n/)) if (l.trim()) DF.say('    ' + l.trim());
  return r;
}

// ---------------------------------------------------------------- uninstall
if (Uninstall) {
  if (DF.playerGame().length > 0) DF.fail('please close the game first, then run uninstall again.');
  for (const c of DF.serverCopies()) DF.stopPid(c.pid);
  const ucfg = DF.getCfg();
  const ugame = ucfg && ucfg.GameDir ? String(ucfg.GameDir) : '';
  if (!ugame || !fs.existsSync(path.join(ugame, 'Archon', 'Binaries', 'Win64')))
    DF.fail('there is no game folder on record. Pick it in the launcher (More > Use a game folder I already have), then run uninstall again.');
  const ubin = path.join(ugame, 'Archon', 'Binaries', 'Win64');
  DF.ensureDir(backupDir);
  const s = stamp();
  const uUnd = path.join(ubin, 'UndauntedInternalServer.dll');
  if (fs.existsSync(uUnd)) { fs.renameSync(uUnd, path.join(backupDir, `removed_${s}_UndauntedInternalServer.dll`)); DF.say('Server DLL taken out of the game folder (kept in the backup folder).'); }
  const udx = path.join(ubin, 'dxgi.dll');
  if (fs.existsSync(udx)) {
    if (DF.hash256(udx) === C.LoaderHash) { fs.renameSync(udx, path.join(backupDir, `removed_${s}_dxgi.dll`)); DF.say('Loader (dxgi.dll) taken out of the game folder (kept in the backup folder).'); }
    else DF.say("The dxgi.dll in the game folder is not this package's loader. Left in place.");
  }
  runNode([path.join(__dirname, '..', 'mod-paks.cjs'), ugame, 'remove']);
  try { fs.unlinkSync(path.join(ugame, 'Archon', 'Content', 'Paks', 'zzzz_DauntlessForever_MenuArt_P.pak')); } catch {}
  DF.say('');
  DF.say('Done. Your offline progress stays in the data folder of this package.');
  process.exit(0);
}

// ---------------------------------------------------------------- 0. the package's own files
if (DF.hash256(loaderSrc) !== C.LoaderHash || DF.hash256(serverSrc) !== C.ServerHash)
  DF.fail('files in the bin folder are missing or damaged. Use More > "Repair the launcher files" in the launcher, then run set-up again.');
if (!fs.existsSync(path.join(C.MetaDir, 'dist', 'server.js')) || !fs.existsSync(path.join(C.DeployDir, 'dist', 'server.js')))
  DF.fail('the backend programs are missing from this package. Use More > "Repair the launcher files", then run set-up again.');
if (DF.playerGame().length > 0 || DF.serverCopies().length > 0) {
  DF.say('Dauntless is running. Closing the server copies started by this package...');
  for (const c of DF.serverCopies()) DF.stopPid(c.pid);
  if (DF.playerGame().length > 0) DF.fail('please close the game first, then run set-up again.');
}

// ---------------------------------------------------------------- 1. find the game
function resolveGameDir(pick) {
  if (!pick || !fs.existsSync(pick)) return null;
  let d = fs.statSync(pick).isDirectory() ? pick : path.dirname(pick);
  for (let i = 0; i < 4 && d; i++) {
    if (fs.existsSync(path.join(d, ...C.ExeRel.split('/')))) return d;
    const p = path.dirname(d); if (p === d) break; d = p;
  }
  return null;
}
const cfg0 = DF.getCfg() || {};
let gameDir = cfg0.GameDir && fs.existsSync(path.join(cfg0.GameDir, ...C.ExeRel.split('/'))) ? cfg0.GameDir : null;
if (gameDir) DF.say('Game folder (from last time): ' + gameDir);
if (!gameDir) {
  DF.say('Looking for Dauntless 1.6.2 in your home folder...');
  const bases = [process.env.HOME, path.join(process.env.HOME || '', 'Games'), path.join(process.env.HOME || '', 'Downloads'),
    path.join(process.env.HOME || '', '.steam', 'steam', 'steamapps', 'common'), path.join(process.env.HOME || '', '.local', 'share')];
  const found = [];
  for (const b of bases.filter(Boolean)) {
    let ents = []; try { ents = fs.readdirSync(b, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (!e.isDirectory() || !/auntless/i.test(e.name)) continue;
      const g = resolveGameDir(path.join(b, e.name));
      if (g && !found.includes(g) && DF.hash256(path.join(g, ...C.ExeRel.split('/'))) === C.ExeHash) found.push(g);
    }
  }
  if (found.length) { gameDir = found[0]; DF.say('Found it: ' + gameDir); }
}
if (!gameDir) DF.fail('the game folder was not found. In the launcher use More > "Use a game folder I already have", or Download.');
const exe = path.join(gameDir, ...C.ExeRel.split('/'));
const bin = path.dirname(exe);
DF.say('Checking the game version (a few seconds)...');
if (DF.hash256(exe) !== C.ExeHash)
  DF.fail(`the game in ${gameDir} is not Dauntless 1.6.2. This package only works with that exact version.`);
DF.say('Dauntless 1.6.2: correct version.');
const probe = path.join(bin, 'write_test_' + Math.random().toString(36).slice(2, 12) + '.tmp');
try { fs.writeFileSync(probe, 'x'); fs.unlinkSync(probe); }
catch { DF.fail(`this user cannot change files in ${bin}. Move the game to a folder you own (like ~/Games).`); }

// ---------------------------------------------------------------- 1a. other projects' loaders
const otherLoaders = fs.readdirSync(bin, { withFileTypes: true })
  .filter(e => e.isFile() && (['winmm.dll', 'version.dll', 'dinput8.dll', 'winhttp.dll'].includes(e.name) || /mystic|paradox/i.test(e.name)));
if (otherLoaders.length) {
  const park = path.join(backupDir, 'other-loaders_' + stamp());
  DF.ensureDir(park);
  for (const f of otherLoaders) {
    fs.renameSync(path.join(bin, f.name), path.join(park, f.name));
    DF.say(`  Moved ${f.name} out of the game folder (kept in ${park}).`);
  }
}

// ---------------------------------------------------------------- 1b. Wine (the game's own runtime on Linux)
DF.say('');
if (!DF.FAKE) {
  const wine = DF.findWine();
  if (!wine)
    DF.fail('Wine was not found, and the game is a Windows build. Install it first:\n' +
      '         Pop!_OS / Ubuntu:  sudo apt install wine64        (a newer one: https://wiki.winehq.org/Download)\n' +
      '         then run set-up again.');
  DF.say('Wine: ' + wine.version + ' (' + wine.bin + ')');
  if (DF.wineVersionAge(wine.version) < 8) DF.say('  Note: Wine 8 or newer is recommended. Older ones may crash this game.');
}

// ---------------------------------------------------------------- 2. Node.js + the backend's own parts (native on Linux)
const nodeVer = (() => { try { return spawnSync(nodeBin, ['--version'], { encoding: 'utf8' }).stdout.trim(); } catch { return ''; } })();
if (!/^v(\d+)/.test(nodeVer)) DF.fail('Node.js was not found. Run set-up from the launcher (it ships its own Node.js).');
const major = parseInt(nodeVer.slice(1), 10);
if (major < 20) DF.fail('Node.js ' + nodeVer + ' is too old for this package (20.6 or newer). Let the launcher bundle its own Node, then run set-up again.');
DF.say('Node.js ' + nodeVer + ' : ' + nodeBin);

// the two backends need their node_modules (better-sqlite3 is a native module: on Linux its prebuilt binary is
// downloaded; when that fails, its build tools are named)
function installBackendParts(dir, what) {
  const stampFile = path.join(dir, 'node_modules', '.installed-for-node');
  const have = (() => { try { return fs.readFileSync(stampFile, 'utf8').trim(); } catch { return ''; } })();
  if (have === nodeVer && fs.existsSync(path.join(dir, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'))) {
    DF.say(what + ': parts already installed.');
    return;
  }
  DF.say(what + ': installing its parts (a one-time download)...');
  const r = spawnSync(npmBin, ['ci', '--omit=dev', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error'],
    { encoding: 'utf8', cwd: dir, timeout: 900000, env: { ...process.env, PATH: path.dirname(nodeBin) + ':' + (process.env.PATH || '') } });
  if (r.status !== 0 || !fs.existsSync(path.join(dir, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'))) {
    const hint = /prebuild|gyp|python|make|gcc|g\+\+/i.test(String(r.stderr || '') + String(r.stdout || ''))
      ? '\n         Its database part needs to be compiled when the prebuilt one does not fit. Install the build tools first (sudo apt install build-essential python3), then run set-up again.' : '';
    DF.fail(what + ': its parts could not be installed.' + hint + (String(r.stderr || '').trim() ? '\n         npm said: ' + String(r.stderr).trim().split('\n').slice(-3).join(' ').slice(0, 300) : ''));
  }
  fs.writeFileSync(stampFile, nodeVer);
  DF.say(what + ': parts installed.');
}
installBackendParts(C.MetaDir, 'The backend (accounts, inventory, progression)');
installBackendParts(C.DeployDir, 'The game-server starter');

// ---------------------------------------------------------------- 3. the two DLLs
const loaderDst = path.join(bin, 'dxgi.dll');
const serverDst = path.join(bin, 'UndauntedInternalServer.dll');
DF.ensureDir(backupDir);
if (DF.hash256(loaderDst) !== C.LoaderHash) {
  if (fs.existsSync(loaderDst) && DF.hash256(loaderDst) !== '(missing)') {
    const park = path.join(backupDir, 'dxgi_replaced_' + stamp() + '.dll');
    fs.renameSync(loaderDst, park);
    DF.say('  A different dxgi.dll was in the game folder (an older loader, or a mod like ReShade). Kept as ' + park);
  }
  fs.copyFileSync(loaderSrc, loaderDst);
  if (DF.hash256(loaderDst) !== C.LoaderHash) DF.fail('copying the loader failed.');
  DF.say('Loader: installed.');
} else DF.say('Loader: already in place.');
if (DF.hash256(serverDst) !== C.ServerHash) {
  if (fs.existsSync(serverDst) && DF.hash256(serverDst) !== '(missing)') {
    const park = path.join(backupDir, 'server_replaced_' + stamp() + '.dll');
    fs.renameSync(serverDst, park);
  }
  fs.copyFileSync(serverSrc, serverDst);
  if (DF.hash256(serverDst) !== C.ServerHash) DF.fail('copying the server DLL failed.');
  DF.say('Server DLL: installed.');
} else DF.say('Server DLL: already in place.');

// ---------------------------------------------------------------- 4. add-on paks (goat fix, holiday quests/art/maps)
runNode([path.join(__dirname, '..', 'mod-paks.cjs'), gameDir]);

// ---------------------------------------------------------------- 5. the backend's settings, keys and the server starter (tools/backend-setup.js)
// The game-server starter (the deploy backend) starts every game server copy through a small wrapper that runs it
// with Wine in the servers' own settings folder - that wrapper is the "game exe" it knows about.
const srvPfx = DF.prefixDir('srv');
const wrapper = path.join(C.DataDir, 'gameserver.sh');
let playerName = cfg0.PlayerName || '';
if (/^[A-Za-z0-9_]{3,16}$/.test(process.env.DF_PLAYER_NAME || '')) playerName = process.env.DF_PLAYER_NAME;
if (!playerName) playerName = 'Slayer';
const wine = DF.FAKE ? null : DF.findWine();
if (!DF.FAKE) {
  DF.ensureDir(C.DataDir);
  const esc = (s) => String(s).replace(/'/g, "'\\''");
  fs.writeFileSync(wrapper,
    '#!/bin/sh\n' +
    '# Made by the Dauntless Forever Linux set-up: the deploy server starts every game server copy through this.\n' +
    '# The server copies share one settings folder (like on Windows), their own Wine prefix.\n' +
    'export WINEPREFIX=\'' + esc(srvPfx) + '\'\n' +
    'export WINEDLLOVERRIDES=\'' + (process.env.WINEDLLOVERRIDES ? process.env.WINEDLLOVERRIDES + ',' : '') + 'dxgi=n,b\'\n' +
    'exec \'' + esc(wine.bin) + '\' \'' + esc(exe) + '\' "$@"\n');
  fs.chmodSync(wrapper, 0o755);
} else {
  // the test double: run the fake game with node
  DF.ensureDir(C.DataDir);
  fs.writeFileSync(wrapper, '#!/bin/sh\nexec \'' + nodeBin + '\' \'' + path.join(__dirname, 'fake-game.js') + '\' \'' + exe + '\' "$@"\n');
  fs.chmodSync(wrapper, 0o755);
}
DF.say('Backend settings and keys...');
const bs = runNode([path.join(__dirname, '..', 'backend-setup.js'), wrapper, playerName]);
if (bs.status !== 0) DF.fail('the backend settings could not be made. See the lines above.');

// ---------------------------------------------------------------- 6. private settings folder + Wine prefixes
const privCfg = path.join(C.HomeDir, 'AppData', 'Local', 'Archon', 'Saved', 'Config', 'WindowsClient');
for (const d of [privCfg, path.join(C.HomeDir, 'AppData', 'Roaming'), path.join(C.HomeDir, 'Documents')]) DF.ensureDir(d);
fs.copyFileSync(path.join(DF.ROOT, 'profile', 'Game.ini'), path.join(privCfg, 'Game.ini'));
DF.say('Preparing the game\'s own settings folders (Wine)...');
DF.ensurePrefix('main', C.HomeDir);   // the game you play
DF.ensurePrefix('srv', path.join(DF.ROOT, 'srvhome'));   // the hidden server copies
DF.say('Settings folders: ready.');

// ---------------------------------------------------------------- 7. finish
for (const d of [C.DataDir, C.LogDir, path.join(DF.ROOT, 'upload')]) DF.ensureDir(d);
DF.saveCfg({
  GameDir: gameDir, Node: nodeBin, PrereqsDone: true,
  PlayerName: playerName, SetupDate: new Date().toISOString().slice(0, 16).replace('T', ' '),
  Wine: wine ? wine.bin : 'fake', GameServer: wrapper,
});
DF.say('');
DF.say('SET-UP DONE. Press Play in the launcher to play.');
DF.say('The first start of the game takes longer: Wine builds its shader cache once.');
DF.say('');
