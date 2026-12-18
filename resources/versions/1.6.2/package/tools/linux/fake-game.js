// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/fake-game.js - only used with DF_FAKE_GAME=1: stands in for Dauntless-Win64-Shipping.exe so the whole
// start/play flow can be tested on a machine without Wine or the game. Never runs in a normal install.
'use strict';
const fs = require('fs');
const path = require('path');
const dgram = require('dgram');

const args = process.argv.slice(2);            // [ <exe path>, ...game args ]
const isServer = args.some(a => /^-server$/i.test(a));
const dirEnv = process.env.D1147_DIR || process.cwd();
const port = Number(process.env.D1147_PORT) || (args.length > 2 && /^\d+$/.test(args[2]) ? Number(args[2]) : (/^\d+$/.test(args[1] || '') ? Number(args[1]) : 0));   // 1.6.2 passes the port as the 2nd game arg (after the key)

function logTo(rel, text) {
  try { fs.mkdirSync(path.dirname(path.join(dirEnv, rel)), { recursive: true }); fs.appendFileSync(path.join(dirEnv, rel), text + '\n'); } catch {}
}

if (isServer && port) {
  const sock = dgram.createSocket('udp4');
  const die = () => { try { sock.close(); } catch {} process.exit(0); };
  process.on('SIGTERM', die); process.on('SIGINT', die);
  sock.on('error', () => { console.error('fake game: UDP port ' + port + ' in use'); die(); });
  sock.bind(port, '127.0.0.1', () => {
    setTimeout(() => {
      console.log('fake server copy up on UDP ' + port);
      logTo(path.join('logs', 'server_' + port + '.log'), 'LISTENING on UDP port ' + port);   // what the 1.14.7 loader writes
      try { fs.appendFileSync(path.join(process.cwd(), 'UndauntedServer_' + port + '.log'), 'Listen Status: 1\n'); } catch {}   // what the 1.6.2 deploy reads
    }, 1500);
  });
  setInterval(() => {}, 60000);   // stay up
} else {
  const secs = Number(process.env.DF_FAKE_CLIENT_SECS) || 600;
  const stopFile = path.join(dirEnv, 'data', 'fake_client_stop');
  console.log('fake game: starting (' + secs + ' s at most). The game window would open now.');
  const t0 = Date.now();
  const t = setInterval(() => {
    try { if (fs.existsSync(stopFile)) { fs.unlinkSync(stopFile); clearInterval(t); console.log('fake game: closed'); process.exit(0); } } catch {}
    if (Date.now() - t0 > secs * 1000) { clearInterval(t); console.log('fake game: closed'); process.exit(0); }
  }, 500);
  process.on('SIGTERM', () => { clearInterval(t); process.exit(0); });
}
