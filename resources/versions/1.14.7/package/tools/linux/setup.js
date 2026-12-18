// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/setup.js - the Linux port of tools/setup.ps1 ("1 - SETUP.bat"): one-time set-up for playing Dauntless 1.14.7
// offline. Started by the launcher after the download, with every question answered (the launcher passes the game
// folder and the player name). Safe to run again at any time; it only fixes what is missing.
//   node tools/linux/setup.js            set up
//   node tools/linux/setup.js -Uninstall put the game folder back the way Epic shipped it
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const DF = require('./dfport');
const C = require('./common');
const ZT = require('./ziptool');

const Auto = !process.argv.includes('-Uninstall');
const Uninstall = process.argv.includes('-Uninstall');
const backupDir = path.join(DF.ROOT, 'backup');
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);

DF.say('');
DF.say('=== Dauntless 1.14.7 offline - set-up (Linux) ===');
DF.say('');

// ---------------------------------------------------------------- uninstall (only takes out what is ours)
if (Uninstall) {
  if (DF.playerGame().length > 0) DF.fail('please close the game first, then run uninstall again.');
  for (const c of DF.serverCopies()) DF.stopPid(c.pid);
  const ucfg = DF.getCfg();
  let ugame = ucfg && ucfg.GameDir ? String(ucfg.GameDir) : '';
  if (!ugame || !fs.existsSync(path.join(ugame, 'Archon', 'Binaries', 'Win64')))
    DF.fail('there is no game folder on record. Pick it in the launcher (More > Use a game folder I already have), then run uninstall again.');
  const ubin = path.join(ugame, 'Archon', 'Binaries', 'Win64');
  DF.ensureDir(backupDir);
  const s = stamp();
  // offline sign-in: put Epic's original back if it is there
  const ueos = path.join(ubin, 'EOSSDK-Win64-Shipping.dll');
  const uepic = ueos + '.epic';
  if (DF.hash256(ueos) === C.EpicEosHash) DF.say("Epic's sign-in file is already in place.");
  else if (fs.existsSync(uepic)) {
    if (fs.existsSync(ueos)) { const p = path.join(backupDir, `removed_${s}_EOSSDK-Win64-Shipping.dll`); fs.renameSync(ueos, p); }
    fs.renameSync(uepic, ueos);
    DF.say("Epic's sign-in file is back.");
  } else DF.say("Epic's original sign-in file (.dll.epic) is not in the game folder, so the offline one stays. Verify the game files to get Epic's back.");
  // dxgi.dll: only take it out when it is this package's loader (a different one is someone else's mod)
  const udx = path.join(ubin, 'dxgi.dll');
  if (fs.existsSync(udx)) {
    if (DF.hash256(udx) === C.LoaderHash) { fs.renameSync(udx, path.join(backupDir, `removed_${s}_dxgi.dll`)); DF.say('Server loader (dxgi.dll) taken out of the game folder (kept in the backup folder).'); }
    else DF.say("The dxgi.dll in the game folder is not this package's loader (maybe a mod like ReShade, or an older loader). Left in place.");
  }
  for (const gp of C.GamePaks) {
    const upak = path.join(ugame, 'Archon', 'Content', 'Paks', gp.Name);
    if (!fs.existsSync(upak)) continue;
    if (DF.hash256(upak) === gp.Hash) { fs.renameSync(upak, path.join(backupDir, `removed_${s}_${gp.Name}`)); DF.say(gp.What + ' taken out of the game folder (kept in the backup folder).'); }
    else DF.say('The ' + gp.Name + ' in the game folder is not this package\'s file. Left in place.');
  }
  DF.say('');
  DF.say('Done. Your offline progress stays in the data folder of this package.');
  process.exit(0);
}

// ---------------------------------------------------------------- 0. the package's own files
const standIn = path.join(DF.ROOT, 'bin', 'EOSSDK-Win64-Shipping.dll');
const loader = path.join(DF.ROOT, 'bin', 'dxgi.dll');
if (DF.hash256(standIn) !== C.StandInHash || DF.hash256(loader) !== C.LoaderHash ||
    C.GamePaks.some(gp => DF.hash256(path.join(DF.ROOT, 'bin', gp.Name)) !== gp.Hash))
  DF.fail('files in the bin folder are missing or damaged. Use More > "Repair the launcher files" in the launcher, then run set-up again.');
if (DF.playerGame().length > 0 || DF.serverCopies().length > 0) {
  DF.say('Dauntless is running. Closing the server copies started by this package...');
  for (const c of DF.serverCopies()) DF.stopPid(c.pid);
  if (DF.playerGame().length > 0) DF.fail('please close the game first, then run set-up again.');
}

// ---------------------------------------------------------------- 1. find the game (the launcher records it in config.json)
function resolveGameDir(pick) {
  if (!pick || !fs.existsSync(pick)) return null;
  let d = fs.statSync(pick).isDirectory() ? pick : path.dirname(pick);
  for (let i = 0; i < 4 && d; i++) {
    if (fs.existsSync(path.join(d, ...C.ExeRel.split('/')))) return d;
    const p = path.dirname(d); if (p === d) break; d = p;
  }
  return null;
}
const cfg = DF.getCfg() || {};
let gameDir = cfg.GameDir && fs.existsSync(path.join(cfg.GameDir, ...C.ExeRel.split('/'))) ? cfg.GameDir : null;
if (gameDir) DF.say('Game folder (from last time): ' + gameDir);
if (!gameDir) {
  DF.say('Looking for Dauntless 1.14.7 in your home folder...');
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
  if (found.length >= 1) {
    gameDir = found[0];
    DF.say('Found it: ' + gameDir);
    if (found.length > 1) DF.say('  (also found: ' + found.slice(1).join(', ') + ')');
  }
}
if (!gameDir)
  DF.fail('the game folder was not found. In the launcher use More > "Use a game folder I already have", or Download.');
const exe = path.join(gameDir, ...C.ExeRel.split('/'));
const bin = path.dirname(exe);
DF.say('Checking the game version (a few seconds)...');
if (DF.hash256(exe) !== C.ExeHash)
  DF.fail(`the game in ${gameDir} is not Dauntless 1.14.7 (build 647472). This package only works with that exact version.\n         Run "Check the game files" (More menu) or download it again.`);
DF.say('Dauntless 1.14.7: correct version.');
const probe = path.join(bin, 'write_test_' + Math.random().toString(36).slice(2, 12) + '.tmp');
try { fs.writeFileSync(probe, 'x'); fs.unlinkSync(probe); }
catch { DF.fail(`this user cannot change files in ${bin}. Move the game to a folder you own (like ~/Games).`); }

// ---------------------------------------------------------------- 1a. other projects' loaders in the game folder
const otherLoaders = fs.readdirSync(bin, { withFileTypes: true })
  .filter(e => e.isFile() && (['winmm.dll', 'version.dll', 'dinput8.dll', 'winhttp.dll'].includes(e.name) || /mystic|paradox/i.test(e.name)));
if (otherLoaders.length > 0) {
  const park = path.join(backupDir, 'other-loaders_' + stamp());
  DF.ensureDir(park);
  for (const f of otherLoaders) {
    fs.renameSync(path.join(bin, f.name), path.join(park, f.name));
    DF.say(`  Moved ${f.name} out of the game folder: it loads another project's code into the game, which crashes this version. Kept in ${park}.`);
  }
}
for (const gfx of ['d3d11.dll', 'd3d12.dll', 'dxgi.dll.reshade']) {
  if (fs.existsSync(path.join(bin, gfx))) DF.say(`  Note: ${gfx} is in the game folder (ReShade or another graphics mod). Left in place; if the game crashes at start, move it out.`);
}

// ---------------------------------------------------------------- 1b. game prerequisites: on Linux, Wine provides the Windows runtime (vcruntime, xinput, xaudio)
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

// ---------------------------------------------------------------- 2. Node.js (runs the small local backend)
const node = DF.findNode();
try {
  const v = require('child_process').execFileSync(node, ['--version'], { encoding: 'utf8' }).trim();
  const major = parseInt(String(v).replace(/^v/, ''), 10) || 0;
  if (major && major < 16) DF.fail(`Node.js ${v} is too old. Let the launcher bundle its own Node (reinstall the launcher), then run set-up again.`);
  DF.say('Node.js ' + v + ' : ' + node);
} catch { DF.fail('Node.js was not found. Run set-up from the launcher (it ships its own Node.js).'); }

// ---------------------------------------------------------------- 3. offline sign-in (replaces Epic's sign-in file, keeps the original)
const eosDll = path.join(bin, 'EOSSDK-Win64-Shipping.dll');
const eosEpic = eosDll + '.epic';
DF.ensureDir(backupDir);
let h = DF.hash256(eosDll);
if (h === C.StandInHash) DF.say('Offline sign-in: already in place.');
else {
  if (h === C.EpicEosHash) {
    if (fs.existsSync(eosEpic)) fs.renameSync(eosEpic, path.join(backupDir, 'old_epic_copy_' + stamp() + '.dll'));
    fs.renameSync(eosDll, eosEpic);
  } else if (DF.hash256(eosEpic) === C.EpicEosHash) {
    if (h !== '(missing)') fs.renameSync(eosDll, path.join(backupDir, 'eos_replaced_' + stamp() + '.dll'));
  } else {
    DF.fail(`EOSSDK-Win64-Shipping.dll in ${bin} is not Epic's original and no original (.dll.epic) is there. Re-download or check the game files, then run set-up again.`);
  }
  fs.copyFileSync(standIn, eosDll);
  if (DF.hash256(eosDll) !== C.StandInHash) DF.fail('copying the offline sign-in file failed.');
  DF.say("Offline sign-in: installed (Epic's original kept as EOSSDK-Win64-Shipping.dll.epic).");
}

// ---------------------------------------------------------------- 4. server loader (only active when this package starts a server copy)
const dxgi = path.join(bin, 'dxgi.dll');
h = DF.hash256(dxgi);
if (h === C.LoaderHash) DF.say('Server loader: already in place.');
else {
  if (h !== '(missing)') {
    const park = path.join(backupDir, 'dxgi_replaced_' + stamp() + '.dll');
    fs.renameSync(dxgi, park);
    DF.say(`  A different dxgi.dll was in the game folder (an older loader, or a mod like ReShade). Kept as ${park}`);
  }
  fs.copyFileSync(loader, dxgi);
  if (DF.hash256(dxgi) !== C.LoaderHash) DF.fail('copying the server loader failed.');
  DF.say('Server loader: installed. (It does nothing unless PLAY starts a server copy.)');
}

// ---------------------------------------------------------------- 4b. the paks (Archon/Content/Paks)
const paksDir = path.join(gameDir, 'Archon', 'Content', 'Paks');
if (!fs.existsSync(paksDir)) DF.fail(`there is no Archon/Content/Paks folder in ${gameDir}. Re-download or check the game files, then run set-up again.`);
for (const gp of C.GamePaks) {
  const pakSrc = path.join(DF.ROOT, 'bin', gp.Name);
  const pakDst = path.join(paksDir, gp.Name);
  h = DF.hash256(pakDst);
  if (h === gp.Hash) { DF.say(gp.What + ': already in place.'); continue; }
  if (h !== '(missing)') {
    const park = path.join(backupDir, 'pak_replaced_' + stamp() + '_' + gp.Name);
    fs.renameSync(pakDst, park);
    DF.say('  A different file with the same name was in the Paks folder. Kept as ' + park);
  }
  fs.copyFileSync(pakSrc, pakDst);
  if (DF.hash256(pakDst) !== gp.Hash) DF.fail('copying the ' + gp.What + ' failed.');
  DF.say(gp.What + ': installed.');
}

// ---------------------------------------------------------------- 5. backend replies recorded from the live servers (public, downloaded once)
function downloadTo(url, toFile) {
  return new Promise((resolve, reject) => {
    const get = (u, redirects) => https.get(u, { headers: { 'User-Agent': 'DauntlessForever-Linux' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) { res.resume(); return get(res.headers.location, redirects + 1); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' for ' + u)); }
      const out = fs.createWriteStream(toFile);
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(toFile)));
      out.on('error', reject);
    }).on('error', reject);
    get(url, 0);
  });
}
const capDir = path.join(DF.ROOT, 'captures');
const capturesOk = () => {
  try { for (const d of fs.readdirSync(capDir, { withFileTypes: true })) if (d.isDirectory() && fs.existsSync(path.join(capDir, d.name, 'Login', 'README.md'))) return true; } catch {}
  return false;
};
if (capturesOk()) { DF.say('Backend reference data: already downloaded.'); afterCaptures(); }
else {
  DF.say('Downloading the backend reference data (public DauntlessEndpointDocumentation, a few MB)...');
  DF.ensureDir(capDir);
  const zip = path.join(capDir, 'main.zip');
  downloadTo(C.CapturesUrl, zip).then(() => {
    try { ZT.unzip(zip, capDir); fs.unlinkSync(zip); }
    catch (e) { DF.say('  Unpacking failed: ' + e.message); }
    if (!capturesOk())
      DF.fail('could not get the backend reference data. Check the internet connection, then run set-up again.');
    DF.say('Backend reference data: downloaded.');
    afterCaptures();
  }).catch((e) => {
    DF.fail('could not get the backend reference data (' + e.message + '). Check the internet connection, then run set-up again.');
  });
}

function afterCaptures() {
  // ---------------------------------------------------------------- 6. player name (the launcher passes it in DF_PLAYER_NAME)
  const eosDir = path.join(DF.ROOT, 'eos');
  DF.ensureDir(eosDir);
  const ini = path.join(eosDir, 'eos_offline.ini');
  let name = '';
  try { const m = /^DisplayName=(.+)$/m.exec(fs.readFileSync(ini, 'utf8')); if (m) name = m[1].trim(); } catch {}
  if (/^[A-Za-z0-9_]{3,16}$/.test(process.env.DF_PLAYER_NAME || '')) name = process.env.DF_PLAYER_NAME;
  if (!name) name = 'Slayer';
  C.setEosName(ini, name);
  DF.say('Player name: ' + name);

  // ---------------------------------------------------------------- 7. Wine prefixes (this is also where a broken Wine shows up)
  DF.say('Preparing the game\'s own settings folders (Wine)...');
  const homeDir = path.join(DF.ROOT, 'home');
  const srvHome = path.join(DF.ROOT, 'srvhome');
  DF.ensurePrefix('main', homeDir);       // the game you play
  DF.ensurePrefix('srv', srvHome);        // the hidden server copy of Ramsgate
  DF.say('Settings folders: ready.');

  // ---------------------------------------------------------------- 8. finish
  for (const d of ['data', 'logs', 'upload']) DF.ensureDir(path.join(DF.ROOT, d));
  const wine = DF.FAKE ? null : DF.findWine();
  DF.saveCfg({ GameDir: gameDir, Node: node, PrereqsDone: true, SetupDate: new Date().toISOString().slice(0, 16).replace('T', ' '), Wine: wine ? wine.bin : 'fake' });

  DF.say('');
  DF.say('SET-UP DONE. Press Play in the launcher to play.');
  DF.say('The first start of the game takes longer: Wine builds its shader cache once.');
  DF.say('');
}
