// Dauntless Forever - launcher tools
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// fetch-node.js - the cross-platform version of fetch-node.ps1: put the official portable Node.js (LTS, linux-x64)
// into resources/runtime/node-linux, so the Linux launcher ships it and players never have to install Node.js.
// "npm run dist:linux" runs this first; it does nothing when the folder is already there.
//
//   node tools/fetch-node.js [--major 24] [--force]
//
// Checks the tarball's SHA-256 against nodejs.org's SHASUMS256.txt. Keep the same major version between releases:
// the 1.6.2 backend's SQLite module is built for one major version.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const args = process.argv.slice(2);
const majorIdx = args.indexOf('--major');
const Major = majorIdx >= 0 ? args[majorIdx + 1] : '24';
const Force = args.includes('--force');
const Repo = path.resolve(__dirname, '..');
const Dest = path.join(Repo, 'resources', 'runtime', 'node-linux');
const say = (t) => console.log(t);
const fail = (t) => { console.log(''); console.log('STOPPED: ' + t); process.exit(1); };

function get(url, redirects) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'DauntlessForever-build' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (redirects || 0) < 5) {
        res.resume();
        return resolve(get(res.headers.location, (redirects || 0) + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' for ' + url)); }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

(async () => {
  if (fs.existsSync(path.join(Dest, 'bin', 'node')) && !Force) {
    let have = ''; try { have = fs.readFileSync(path.join(Dest, 'VERSION'), 'utf8').trim(); } catch {}
    say('Bundled Node.js ' + have + ' is already in resources/runtime/node-linux (use --force to refresh).');
    return;
  }
  say('Looking up the newest Node.js ' + Major + ' LTS...');
  const index = JSON.parse((await get('https://nodejs.org/dist/index.json')).toString('utf8'));
  const rel = index.find(r => r.version.startsWith('v' + Major + '.') && r.lts && (r.files || []).includes('linux-x64'));
  if (!rel) fail('no Node.js ' + Major + ' LTS with a linux-x64 tarball found on nodejs.org.');
  const ver = rel.version;
  const name = 'node-' + ver + '-linux-x64';
  const base = 'https://nodejs.org/dist/' + ver;
  say('Downloading ' + name + '.tar.xz (about 25 MB)...');
  const tar = await get(base + '/' + name + '.tar.xz');
  const sums = (await get(base + '/SHASUMS256.txt')).toString('utf8');
  const line = sums.split('\n').find(l => new RegExp('\\s' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\.tar\\.xz\\s*$').test(l));
  if (!line) fail('SHASUMS256.txt has no entry for ' + name + '.tar.xz.');
  const want = line.trim().split(/\s+/)[0].toUpperCase();
  const got = crypto.createHash('sha256').update(tar).digest('hex').toUpperCase();
  if (want !== got) fail('the download does not match nodejs.org\'s checksum (expected ' + want + ', got ' + got + ').');
  say('Checksum OK.');
  const tmpTar = path.join(Repo, 'resources', 'runtime', name + '.tar.xz');
  fs.mkdirSync(path.dirname(tmpTar), { recursive: true });
  fs.writeFileSync(tmpTar, tar);
  fs.rmSync(Dest, { recursive: true, force: true });
  fs.mkdirSync(Dest, { recursive: true });
  const r = spawnSync('tar', ['-xJf', tmpTar, '-C', Dest, '--strip-components=1'], { stdio: 'inherit' });
  fs.unlinkSync(tmpTar);
  if (r.status !== 0 || !fs.existsSync(path.join(Dest, 'bin', 'node'))) fail('could not unpack the tarball (is tar with xz support installed?).');
  fs.writeFileSync(path.join(Dest, 'VERSION'), ver);
  say('Node.js ' + ver + ' is in resources/runtime/node-linux.');
})().catch((e) => fail(e.message));
