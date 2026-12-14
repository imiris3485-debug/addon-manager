// Minimal reader for QuestieDB baked TOC metadata store
const fs = require('fs');
const zlib = require('zlib');

function cborDecode(buf) {
  let pos = 0;
  function readLen(ai) {
    if (ai < 24) return ai;
    if (ai === 24) return buf[pos++];
    if (ai === 25) { const v = buf.readUInt16BE(pos); pos += 2; return v; }
    if (ai === 26) { const v = buf.readUInt32BE(pos); pos += 4; return v; }
    if (ai === 27) { const v = Number(buf.readBigUInt64BE(pos)); pos += 8; return v; }
    if (ai === 31) return -1;
    throw new Error('bad ai ' + ai);
  }
  function item() {
    const ib = buf[pos++];
    const mt = ib >> 5, ai = ib & 31;
    switch (mt) {
      case 0: return readLen(ai);
      case 1: return -1 - readLen(ai);
      case 2: { const n = readLen(ai); const s = buf.slice(pos, pos + n); pos += n; return s; }
      case 3: {
        const n = readLen(ai);
        if (n === -1) { let s = ''; while (buf[pos] !== 0xff) s += item(); pos++; return s; }
        const s = buf.toString('utf8', pos, pos + n); pos += n; return s;
      }
      case 4: {
        const n = readLen(ai); const a = [];
        if (n === -1) { while (buf[pos] !== 0xff) a.push(item()); pos++; return a; }
        for (let i = 0; i < n; i++) a.push(item()); return a;
      }
      case 5: {
        const n = readLen(ai); const o = {};
        if (n === -1) { while (buf[pos] !== 0xff) { const k = item(); o[k] = item(); } pos++; return o; }
        for (let i = 0; i < n; i++) { const k = item(); o[k] = item(); } return o;
      }
      case 6: readLen(ai); return item();
      case 7: {
        if (ai === 20) return false; if (ai === 21) return true;
        if (ai === 22 || ai === 23) return null;
        if (ai === 25) { const h = buf.readUInt16BE(pos); pos += 2; const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return s * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15)); }
        if (ai === 26) { const v = buf.readFloatBE(pos); pos += 4; return v; }
        if (ai === 27) { const v = buf.readDoubleBE(pos); pos += 8; return v; }
        return null;
      }
    }
  }
  return item();
}

function loadToc(path) {
  const map = new Map();
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('## X-')) continue;
    const i = line.indexOf(': ');
    if (i < 0) continue;
    map.set(line.slice(3, i), line.slice(i + 2));
  }
  return map;
}

function makeReader(map) {
  function getStored(key) {
    const v = map.get(key);
    if (v == null) return null;
    const m = /^~(\d+)~$/.exec(v);
    if (!m) return v;
    let s = '';
    for (let i = 1; i <= +m[1]; i++) s += map.get(key + '-' + i);
    return s;
  }
  const raw = (key) => { const s = getStored(key); return s == null ? null : cborDecode(Buffer.from(s, 'base64')); };
  const compressed = (key) => { const s = getStored(key); return s == null ? null : cborDecode(zlib.inflateSync(Buffer.from(s, 'base64'))); };
  return { getStored, raw, compressed };
}

module.exports = { cborDecode, loadToc, makeReader };
