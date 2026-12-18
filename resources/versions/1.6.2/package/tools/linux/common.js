// Dauntless Forever - Dauntless 1.6.2 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/common.js - the Linux port of tools/common.ps1 (1.6.2): this game build, the files set-up puts into the game
// folder, the chat config, the menu background, the game language and the mods switches. Hashes come from version.json.
'use strict';
const fs = require('fs');
const path = require('path');
const DF = require('./dfport');

const VJ = (() => { try { return JSON.parse(fs.readFileSync(path.join(DF.ROOT, 'version.json'), 'utf8')); } catch { return {}; } })();
const byRel = (rel) => (((VJ.package && VJ.package.installedFiles) || []).find(f => String(f.rel).replace(/\\/g, '/') === rel) || {}).sha256 || '';

const ExeRel = VJ.exeRel || 'Archon/Binaries/Win64/Dauntless-Win64-Shipping.exe';
const ExeHash = String(VJ.exeSha256 || '').toUpperCase();
const LoaderHash = byRel('Archon/Binaries/Win64/dxgi.dll');                    // bin/dxgi.dll (the loader)
const ServerHash = byRel('Archon/Binaries/Win64/UndauntedInternalServer.dll'); // bin/UndauntedInternalServer.dll
const MetaPort = 61000, DeployPort = 61001, RamsgatePort = 8777;
const MetaDir = path.join(DF.ROOT, 'backend', 'metagame');
const DeployDir = path.join(DF.ROOT, 'backend', 'deploy');
const DataDir = path.join(DF.ROOT, 'data');
const LogDir = path.join(DF.ROOT, 'logs');
const HomeDir = path.join(DF.ROOT, 'home');   // the private settings home (the game's own Wine prefix points here)

// the local backend answers here (Test-Meta)
function metaUp() {
  return new Promise((resolve) => {
    const req = require('http').get({ host: '127.0.0.1', port: MetaPort, path: '/dauntless-status', timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}
// Stop-Everything: the package's own stop - server copies, then the backend pids (only when they are node)
function stopEverything(quiet) {
  const copies = DF.serverCopies();
  if (copies.length && !quiet) DF.say('Closing ' + copies.length + ' game server copy(ies)...');
  for (const c of copies) DF.stopPid(c.pid);
  for (const pf of ['metagame.pid', 'deploy.pid']) {
    const f = path.join(DataDir, pf);
    try {
      const pid = parseInt(fs.readFileSync(f, 'utf8').trim(), 10);
      if (pid && DF.pidIsNode(pid)) DF.stopPid(pid);
      fs.unlinkSync(f);
    } catch {}
  }
}

// Game language: data/game_language.txt -> -CULTURE / -epiclocale (Add-GameLanguage; the launcher looks for this name)
const GameLanguages = ['en', 'de', 'es', 'fr', 'it', 'pt-BR', 'ru', 'pl', 'tr', 'ja', 'ko', 'zh-Hans'];
function getGameLanguage() {
  try {
    const text = fs.readFileSync(path.join(DataDir, 'game_language.txt'), 'utf8');
    for (const l of text.split(/\r?\n/)) {
      const t = l.trim();
      if (!t || t.startsWith('#')) continue;
      const hit = GameLanguages.find(g => g.toLowerCase() === t.toLowerCase());
      return hit || '';
    }
  } catch {}
  return '';
}
function addGameLanguage(gameArgs) {
  const lang = getGameLanguage();
  if (!lang) return gameArgs;
  DF.say('Game language: ' + lang);
  return gameArgs.replace(/\s*-epiclocale=\S+/g, '') + ' -epiclocale=' + lang + ' -CULTURE=' + lang;
}

// DF-CHAT-162: the game's chat settings in its private Engine.ini (XMPP over WebSocket, served by the metagame)
function setChatConfig(cfgDir, chatHost, chatPort) {
  const eng = path.join(cfgDir, 'Engine.ini');
  const lines = fs.existsSync(eng) ? fs.readFileSync(eng, 'utf8').split(/\r?\n/) : [];
  const keep = [];
  let skip = false;
  for (const l of lines) {
    if (/^\[(OnlineSubsystemMcp\.XMPP|WebSockets\.LibWebSockets)\]/.test(l)) { skip = true; continue; }
    if (skip && /^\[/.test(l)) skip = false;
    if (!skip) keep.push(l);
  }
  const add = ['[OnlineSubsystemMcp.XMPP]', 'ServerAddr="ws://' + chatHost + '"', 'ServerPort=' + chatPort, 'bUseSSL=false', '',
    '[WebSockets.LibWebSockets]', 'bDisableDomainWhitelist=true', ''];
  DF.writeAsciiCrlf(eng, add.concat(keep).join('\r\n') + '\r\n');
}

// Set-MenuBackground: the main-menu background picked in the launcher (data/menu_background.txt) -> LocalMapOptions
function setMenuBackground(cfgDir) {
  try {
    const text = fs.readFileSync(path.join(DataDir, 'menu_background.txt'), 'utf8');
    const on = [], off = [];
    for (const l of text.split(/\r?\n/)) {
      let m = /^\s*on\s*=\s*(.+)$/.exec(l); if (m) on.push(...m[1].split(',').map(s => s.trim()).filter(Boolean));
      else { m = /^\s*off\s*=\s*(.+)$/.exec(l); if (m) off.push(...m[1].split(',').map(s => s.trim()).filter(Boolean)); }
    }
    const lines = [];
    if (on.length) lines.push('on=' + on.join(','));
    if (off.length) lines.push('off=' + off.join(','));
    const eng = path.join(cfgDir, 'Engine.ini');
    const cur = fs.existsSync(eng) ? fs.readFileSync(eng, 'utf8').split(/\r?\n/) : [];
    const keep = cur.filter(l => !/^[?#]/.test(l) && !/^\s*(on|off)\s*=/.test(l) && !/LocalMapOptions/.test(l));
    const out = [];
    let placed = false;
    for (const l of keep) {
      out.push(l);
      if (!placed && /^\[\/Script\/EngineSettings\.GameMapsSettings\]/.test(l) && lines.length) { out.push('LocalMapOptions=?OverridenFeaturesOn=' + on.join(',') + (off.length ? '?OverridenFeaturesOff=' + off.join(',') : '')); placed = true; }
    }
    DF.writeAsciiCrlf(eng, out.join('\r\n') + '\r\n');
  } catch {}
}

// Modded mode (the launcher Mods page writes data/mods.txt; tools/ue4ss.cjs does the work)
function getModsMode() {
  const m = { On: false, Servers: false, Meter: true, HealthBar: true };
  try {
    for (const l of fs.readFileSync(path.join(DataDir, 'mods.txt'), 'utf8').split(/\r?\n/)) {
      const t = l.trim().toLowerCase();
      if (t === 'mods=on') m.On = true;
      if (t === 'servers=on') m.Servers = true;
      if (t === 'meter=off') m.Meter = false;
      if (t === 'healthbar=off') m.HealthBar = false;
    }
  } catch {}
  if (!m.On) { m.Servers = false; m.Meter = false; m.HealthBar = false; }
  return m;
}
// runs "ue4ss.cjs prepare"; true when UE4SS is ready to load
function invokeModsPrepare() {
  try {
    const r = require('child_process').execFileSync(DF.findNode(), [path.join(__dirname, '..', 'ue4ss.cjs'), 'prepare'], { encoding: 'utf8', cwd: DF.ROOT, timeout: 60000 });
    const j = JSON.parse(String(r).trim().split('\n').pop());
    if (j.ok && j.on) return true;
    if (j.error) DF.say('Mods: ' + j.error + ' UE4SS mods are off this time.');
  } catch { DF.say('Mods: could not get UE4SS ready. UE4SS mods are off this time.'); }
  return false;
}

module.exports = {
  ExeRel, ExeHash, LoaderHash, ServerHash, MetaPort, DeployPort, RamsgatePort, MetaDir, DeployDir, DataDir, LogDir, HomeDir,
  metaUp, stopEverything, getGameLanguage, addGameLanguage, setChatConfig, setMenuBackground, getModsMode, invokeModsPrepare,
};
