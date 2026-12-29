// 多曲目稳定性复测：实时取各平台真实歌曲ID，再对 v1.7.0 逐档验证
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const https = require('https');
const http = require('http');

const FILE = process.argv[2];
const SONGS = process.argv.slice(3);
if (!SONGS.length) SONGS.push('稻香', '夜空中最亮的星', '起风了');

const get = (u, headers) => new Promise(resolve => {
  try {
    const url = new URL(u);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'GET', headers: Object.assign({ 'User-Agent': 'Mozilla/5.0', Accept: '*/*' }, headers || {}), timeout: 15000 }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', d => raw += d);
      res.on('end', () => resolve(raw));
    });
    req.on('error', () => resolve(''));
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.end();
  } catch (e) { resolve(''); }
});

const probe = (u) => new Promise(resolve => {
  try {
    const url = new URL(u);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'GET', headers: { 'User-Agent': 'lx-music-desktop/2.12.6', Range: 'bytes=0-15' }, timeout: 12000 }, res => {
      let buf = Buffer.alloc(0);
      res.on('data', d => { buf = Buffer.concat([buf, d]); if (buf.length >= 16) res.destroy(); });
      res.on('close', () => {
        const m = buf.slice(0, 4).toString('latin1');
        let fmt = '?';
        if (m === 'fLaC') fmt = 'FLAC';
        else if (m.slice(0, 3) === 'ID3' || (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0)) fmt = 'MP3';
        else if (m === 'OggS') fmt = 'OGG';
        else if (buf.slice(4, 8).toString('latin1') === 'ftyp') fmt = 'M4A';
        else if (buf.slice(0, 1).toString() === '<') fmt = 'HTML';
        const cr = res.headers['content-range'];
        const total = Number(cr ? String(cr).split('/')[1] : res.headers['content-length'] || 0);
        resolve({ fmt, bytes: total, status: res.statusCode });
      });
      res.on('error', () => resolve({ fmt: 'err', bytes: 0, status: 0 }));
    });
    req.on('error', () => resolve({ fmt: 'err', bytes: 0, status: 0 }));
    req.on('timeout', () => { req.destroy(); resolve({ fmt: 'timeout', bytes: 0, status: 0 }); });
    req.end();
  } catch (e) { resolve({ fmt: 'ex', bytes: 0, status: 0 }); }
});

// 各平台搜索取真实 ID
async function idsFor(name) {
  const out = {};
  const q = encodeURIComponent(name);
  const qq = await get(`https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=3&w=${q}&format=json&cr=1&new_json=1`);
  try {
    const j = JSON.parse(qq.replace(/^callback\(|\)$/g, ''));
    const list = (j.data && j.data.song && j.data.song.list) || [];
    const hit = list.find(s => s.name && s.name.indexOf(name) >= 0) || list[0];
    if (hit) out.tx = { songmid: hit.mid || hit.songmid, songId: hit.mid || hit.songmid, name: hit.name, singer: (hit.singer || []).map(s => s.name).join('/'), interval: hit.interval };
  } catch (e) {}
  const wy = await get(`https://music.163.com/api/search/get/web?s=${q}&type=1&limit=3`);
  try {
    const j = JSON.parse(wy);
    const list = (j.result && j.result.songs) || [];
    const hit = list.find(s => s.name === name) || list[0];
    if (hit) out.wy = { songId: String(hit.id), id: String(hit.id), name: hit.name, singer: (hit.artists || []).map(a => a.name).join('/'), interval: Math.round((hit.duration || 0) / 1000) };
  } catch (e) {}
  const kg = await get(`https://mobilecdn.kugou.com/api/v3/search/song?keyword=${q}&page=1&pagesize=5&showtype=1`);
  try {
    const j = JSON.parse(kg);
    const list = (j.data && j.data.info) || [];
    const hit = list.find(s => s.songname && s.songname.indexOf(name) >= 0) || list[0];
    if (hit) out.kg = { hash: hit.hash, name: hit.songname, singer: hit.singername, interval: hit.duration };
  } catch (e) {}
  return out;
}

const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {}, group() {}, groupEnd() {} };
const soft = [];
process.on('uncaughtException', e => soft.push(String((e && e.message) || e).slice(0, 80)));
process.on('unhandledRejection', e => soft.push('rej' + String((e && e.message) || e).slice(0, 80)));

function load(file) {
  let code = fs.readFileSync(file, 'utf8');
  if (code.charCodeAt(0) === 0xFEFF) code = code.slice(1);
  const state = { handlers: [], inited: null };
  const lx = {
    EVENT_NAMES: { request: 'request', inited: 'inited', updateAlert: 'updateAlert' },
    env: 'desktop', version: '2.12.6',
    currentScriptInfo: { name: '', description: '', version: '', author: '', homepage: '', rawScript: '' },
    on(ev, h) { if (ev === 'request') state.handlers.push(h); },
    send(ev, d) { if (ev === 'inited') state.inited = d; },
    request(url, opts, cb) {
      if (typeof opts === 'function') { cb = opts; opts = {}; }
      try {
        const u = new URL(url);
        const lib = u.protocol === 'https:' ? https : http;
        const payload = opts && opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : null;
        const headers = Object.assign({ 'User-Agent': 'lx-music-desktop/2.12.6' }, (opts && opts.headers) || {});
        if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
        const req = lib.request(url, { method: (opts && opts.method) || 'GET', headers, timeout: 15000 }, res => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', d => raw += d);
          res.on('end', () => cb(null, { statusCode: res.statusCode, headers: res.headers, body: raw }, raw));
        });
        req.on('error', e => cb(e, null, ''));
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.end(payload || undefined);
      } catch (e) { cb(e, null, ''); }
    },
    utils: {
      crypto: { md5: s => require('crypto').createHash('md5').update(String(s)).digest('hex'), randomBytes: n => require('crypto').randomBytes(n).toString('hex'), aesEncrypt: () => Buffer.from(''), rsaEncrypt: () => Buffer.from('') },
      buffer: { from: (...a) => Buffer.from(...a), bufToString: (b, f) => Buffer.from(b).toString(f || 'utf8') },
    },
  };
  const sb = { lx, console: quiet, setTimeout, clearTimeout, setInterval, clearInterval, Buffer, URL, URLSearchParams, TextEncoder, TextDecoder, process: { env: {} } };
  sb.globalThis = sb; sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(code, sb, { filename: file, timeout: 30000 });
  return state;
}

const to = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('to')), ms))]);

(async () => {
  const t0 = Date.now();
  const st = load(FILE);
  for (let i = 0; i < 8 && !st.inited; i++) await new Promise(r => setTimeout(r, 400));
  console.log(`加载耗时 ${Date.now() - t0}ms handlers=${st.handlers.length} 声明=${Object.keys((st.inited && st.inited.sources) || {}).join(',')}`);
  const h = st.handlers[st.handlers.length - 1];
  let pass = 0, total = 0;
  for (const song of SONGS) {
    const ids = await idsFor(song);
    console.log(`\n### ${song}  ID: wy=${ids.wy && ids.wy.songId} tx=${ids.tx && ids.tx.songmid} kg=${ids.kg && ids.kg.hash ? ids.kg.hash.slice(0, 8) : '-'}`);
    for (const src of ['wy', 'tx', 'kg']) {
      const mi = ids[src];
      if (!mi) { console.log(`  ${src}: 未取到ID，跳过`); continue; }
      const iv = mi.interval || 240;
      for (const q of ['flac', '320k']) {
        total++;
        const t1 = Date.now();
        let u = null;
        try { u = await to(Promise.resolve(h({ source: src, action: 'musicUrl', info: { type: q, musicInfo: mi } })), 20000); } catch (e) {}
        if (!u) { console.log(`  ${src}/${q} FAIL (${Date.now() - t1}ms)`); continue; }
        const p = await probe(String(u));
        const kbps = p.bytes ? Math.round(p.bytes * 8 / iv / 1000) : 0;
        const min = q === 'flac' ? 500 : 180;
        const ok = p.bytes && p.fmt !== 'HTML' && kbps >= min;
        if (ok) pass++;
        console.log(`  ${src}/${q} ${ok ? 'OK  ' : 'BAD '} ${p.fmt} ${(p.bytes / 1048576).toFixed(2)}MB ${kbps}kbps ${Date.now() - t1}ms`);
      }
    }
  }
  console.log(`\n==== 结果 ${pass}/${total} 通过  ${Math.round((Date.now() - t0) / 1000)}s`);
  process.exit(0);
})();
