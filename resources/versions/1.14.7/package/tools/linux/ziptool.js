// Dauntless Forever - Dauntless 1.14.7 offline package
// Copyright (C) 2026 Addison2k. https://github.com/addison2k/DauntlessForever
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// linux/ziptool.js - the two zip jobs the Linux scripts need, without any dependency: reading a zip from the web
// (captures; entries are stored or deflated) and writing one (log packs, stored only). Same format as Compress-Archive.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---- read: unzip(zipFile, intoDir) - plain paths only, ../ and absolute entries are skipped
function unzip(zipFile, intoDir) {
  const buf = fs.readFileSync(zipFile);
  // find the End Of Central Directory record (scan back: there may be a comment)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);   // central directory offset
  const made = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), cmtLen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    made.push({ name, method, csize, off });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  fs.mkdirSync(intoDir, { recursive: true });
  for (const e of made) {
    if (!e.name || e.name.endsWith('/')) continue;
    const rel = path.normalize(e.name).replace(/^([./\\])+/, '');
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    const dst = path.join(intoDir, ...rel.split('/'));
    if (buf.readUInt32LE(e.off) !== 0x04034b50) throw new Error('bad entry: ' + e.name);
    const eNameLen = buf.readUInt16LE(e.off + 26), eExtraLen = buf.readUInt16LE(e.off + 28);
    const start = e.off + 30 + eNameLen + eExtraLen;
    const raw = buf.slice(start, start + e.csize);
    const data = e.method === 0 ? raw : (e.method === 8 ? zlib.inflateRawSync(raw) : null);
    if (!data) throw new Error('unsupported compression in ' + e.name);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, data);
  }
  return made.length;
}

// ---- write: zipStore(zipFile, files) - files: [{ name, data: Buffer }] or [{ name, file: path }] (stored, no compression)
function zipStore(zipFile, files) {
  const chunks = [];
  const central = [];
  let off = 0;
  const put = (b) => { chunks.push(b); off += b.length; };
  const dosTime = () => { const d = new Date(); return { t: ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff, d: (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff }; };
  for (const f of files) {
    const data = f.data != null ? f.data : fs.readFileSync(f.file);
    const name = Buffer.from(String(f.name), 'utf8');
    const { t, d } = dosTime();
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);        // version
    head.writeUInt16LE(0, 6);         // flags
    head.writeUInt16LE(0, 8);         // stored
    head.writeUInt16LE(t, 10); head.writeUInt16LE(d, 12);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
    put(head); put(name); put(data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8); cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(t, 12); cen.writeUInt16LE(d, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28);   // no extra, no comment
    cen.writeUInt32LE(off, 42);
    central.push(Buffer.concat([cen, name]));
  }
  const cdStart = off;
  for (const c of central) put(c);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(off - cdStart, 12); end.writeUInt32LE(cdStart, 16);
  put(end);
  fs.writeFileSync(zipFile, Buffer.concat(chunks));
  return files.length;
}

// crc32 (IEEE), the classic table
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
  return t;
})();
function crc32(buf) {
  let c = 0 ^ (-1);
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ (-1)) >>> 0;
}

module.exports = { unzip, zipStore, crc32 };
