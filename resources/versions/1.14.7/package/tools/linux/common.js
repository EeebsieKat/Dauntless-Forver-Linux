// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/common.js - the Linux port of tools/common.ps1: this game build, the files set-up puts into the game folder,
// the chat config, the game language and the mods switches. Loaded by the other linux scripts.
// The hashes come from version.json (the same file the launcher checks), so they can never drift from the package.
'use strict';
const fs = require('fs');
const path = require('path');
const DF = require('./dfport');

const VJ = (() => { try { return JSON.parse(fs.readFileSync(path.join(DF.ROOT, 'version.json'), 'utf8')); } catch { return {}; } })();
const byRel = (rel) => (((VJ.package && VJ.package.installedFiles) || []).find(f => String(f.rel).replace(/\\/g, '/') === rel) || {}).sha256 || '';

const ExeRel = VJ.exeRel || 'Archon/Binaries/Win64/Dauntless-Win64-Shipping.exe';
const ExeHash = String(VJ.exeSha256 || '').toUpperCase();
const EpicEosHash = 'CBC0E5C922CEB88A9FA99121008AE9CD76244B17753701D9D25C6B596EA2FBFC';   // Epic's EOSSDK-Win64-Shipping.dll
const StandInHash = byRel('Archon/Binaries/Win64/EOSSDK-Win64-Shipping.dll');          // bin/EOSSDK-...dll (offline sign-in)
const LoaderHash = byRel('Archon/Binaries/Win64/dxgi.dll');                             // bin/dxgi.dll (the server loader)
// Every pak set-up puts into Archon/Content/Paks (names and descriptions from common.ps1; hashes from version.json)
const PAK_WHAT = {
  'zzzzzzzzzzzzzzzz_QuestDialogueFallback1147_P.pak': 'Quest text fix (KombatKing)',
  'zzzzzzzz_Equipment1147_P.pak': 'Equipment fix (KombatKing)',
  'zzzz_Mega1147_Middleman_P.pak': 'Middleman fusion timer (KombatKing), re-roll price and icon',
  'zzzz_Mega1147_HuntPass_P.pak': 'Hunt Pass seasons (KombatKing)',
  'zzzzzzzzzzzzzzzz_HammerReload1147_P.pak': 'War Hammer reload fix (KombatKing)',
  'zzzzzzzzzzzzzzzz_ItemExpiry1147_P.pak': 'Item expiry fix (KombatKing)',
  'zzzzzzzzzzzzzzzz_RamsStore1147_P.pak': 'Rams store price icon',
  'zzzzzzzzzzzzzzzz_EventStore1147_P.pak': 'Event store and Stylist2k shop pictures',
  'zzzzzzzzzzzzzzzz_Stylist1147_P.pak': 'Stylist2k vendor and her shop screen',
  'zzzzzzzzzzzzzzzz_OopsAllCharrogg1147_P.pak': 'Oops All Charrogg hunt',
};
const GamePaks = Object.entries(PAK_WHAT)
  .map(([name, what]) => ({ Name: name, Hash: byRel('Archon/Content/Paks/' + name), Old: [], What: what }))
  .filter(p => p.Hash);
const CapturesUrl = 'https://github.com/EisigesEis/DauntlessEndpointDocumentation/archive/refs/heads/main.zip';

// Game language (launcher Settings): data/game_language.txt, same file and codes as on Windows
const GameLanguages = ['en', 'de', 'es', 'fr', 'it', 'pt-BR', 'ru', 'pl', 'tr', 'ja', 'ko', 'zh-Hans'];
function getGameLanguage() {
  for (const f of [path.join(DF.ROOT, 'data', 'game_language.txt'), path.join(DF.ROOT, '..', '1.6.2', 'data', 'game_language.txt')]) {
    try {
      const text = fs.readFileSync(f, 'utf8');
      for (const l of text.split(/\r?\n/)) {
        const t = l.trim();
        if (!t || t.startsWith('#')) continue;
        const hit = GameLanguages.find(g => g.toLowerCase() === t.toLowerCase());
        return hit || '';
      }
      return '';
    } catch {}
  }
  return '';
}
// Add-GameLanguage: the game's arguments with the language added (the launcher's Settings page looks for this name)
function addGameLanguage(gameArgs) {
  const lang = getGameLanguage();
  if (!lang) return gameArgs;
  DF.say('Game language: ' + lang);
  return gameArgs.replace(/\s*-epiclocale=\S+/g, '') + ' -epiclocale=' + lang + ' -CULTURE=' + lang;
}

// DF-CHAT-1147: the game's chat settings in its private Engine.ini (XMPP over WebSocket to our backend)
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

// Modded mode (the launcher Mods page writes data/mods.txt)
function getModsMode() {
  const m = { On: false, Servers: false, BossBar: true, TrialsRetry: false };
  try {
    for (const l of fs.readFileSync(path.join(DF.ROOT, 'data', 'mods.txt'), 'utf8').split(/\r?\n/)) {
      const t = l.trim().toLowerCase();
      if (t === 'mods=on') m.On = true;
      if (t === 'servers=on') m.Servers = true;
      if (t === 'bossbar=off') m.BossBar = false;
      if (t === 'trialsretry=on') m.TrialsRetry = true;
    }
  } catch {}
  if (!m.On) { m.Servers = false; m.BossBar = false; }
  return m;
}

// the eos_offline settings: the player name line
function setEosName(ini, name) {
  const lines = fs.existsSync(ini) ? fs.readFileSync(ini, 'utf8').split(/\r?\n/) : ['; eos_offline settings. Lines starting with ; are comments.'];
  let done = false;
  const out = lines.map(l => (/^DisplayName=/.test(l) && !done) ? (done = true, 'DisplayName=' + name) : l);
  if (!done) out.push('DisplayName=' + name);
  DF.writeAsciiCrlf(ini, out.join('\r\n') + '\r\n');
}

module.exports = {
  ExeRel, ExeHash, EpicEosHash, StandInHash, LoaderHash, GamePaks, CapturesUrl,
  GameLanguages, getGameLanguage, addGameLanguage, setChatConfig, getModsMode, setEosName,
};
