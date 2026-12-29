// LXSourceForge 音源批量实测器 v2：并发 + 真实ID取链 + Range 探测 + 码率门禁
// 用法: node tester.js <dirOrFile> <outJsonl> [concurrency]
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const https = require('https');
const http = require('http');

const target = process.argv[2];
const outFile = process.argv[3] || path.join(__dirname, 'test-results.jsonl');
const CONC = Number(process.argv[4] || 4);
const INTERVAL = 269; // 晴天 4:29
const HANDLER_MS = 12000;
const PROBE_MS = 12000;

const list = [];
if (fs.statSync(target).isDirectory()) {
  for (const n of fs.readdirSync(target)) if (n.endsWith('.js') && !n.startsWith('_')) list.push(path.join(target, n));
} else list.push(target);

const done = new Set();
if (fs.existsSync(outFile)) {
  for (const line of fs.readFileSync(outFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.file) done.add(r.file); } catch (e) {}
  }
}

const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {}, group() {}, groupEnd() {}, groupCollapsed() {} };

function makeSandbox(state) {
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
        const req = lib.request(url, { method: (opts && opts.method) || 'GET', headers, timeout: 12000 }, res => {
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
  return sb;
}

const probe = (u) => new Promise(resolve => {
  try {
    const url = new URL(u);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'GET', headers: { 'User-Agent': 'lx-music-desktop/2.12.6', Range: 'bytes=0-15' }, timeout: PROBE_MS }, res => {
      let buf = Buffer.alloc(0);
      res.on('data', d => { buf = Buffer.concat([buf, d]); if (buf.length >= 16) res.destroy(); });
      res.on('close', () => {
        const magic = buf.slice(0, 4).toString('latin1');
        let fmt = '?';
        if (magic === 'fLaC') fmt = 'FLAC';
        else if (magic.slice(0, 3) === 'ID3' || (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0)) fmt = 'MP3';
        else if (magic === 'RIFF') fmt = 'WAV';
        else if (magic === 'OggS') fmt = 'OGG';
        else if (buf.slice(4, 8).toString('latin1') === 'ftyp') fmt = 'M4A';
        else if (buf.slice(0, 1).toString('latin1') === '<') fmt = 'HTML';
        else if (buf.slice(0, 1).toString('latin1') === '{') fmt = 'JSON';
        const cr = res.headers['content-range'];
        const total = Number(cr ? String(cr).split('/')[1] : res.headers['content-length'] || 0);
        resolve({ fmt, bytes: total, status: res.statusCode });
      });
      res.on('error', () => resolve({ fmt: 'probe_err', bytes: 0, status: 0 }));
    });
    req.on('error', e => resolve({ fmt: 'probe_err:' + e.code, bytes: 0, status: 0 }));
    req.on('timeout', () => { req.destroy(); resolve({ fmt: 'probe_timeout', bytes: 0, status: 0 }); });
    req.end();
  } catch (e) { resolve({ fmt: 'probe_ex', bytes: 0, status: 0 }); }
});

const MI = {
  wy: { songId: '3465688742', id: '3465688742', name: '晴天', singer: '周杰伦' },
  tx: { songmid: '0039MnYb0qxYhV', songId: '0039MnYb0qxYhV', name: '晴天', singer: '周杰伦' },
  kw: { songmid: '51685512', rid: '51685512', name: '晴天', singer: '周杰伦' },
  kg: { hash: 'B3A52A7A958BF0AED0EBFBA2E9A818B7', name: '晴天', singer: '周杰伦' },
  mg: { copyrightId: '60083105381', songmid: '60083105381', name: '晴天', singer: '周杰伦' },
};
const MIN_BITRATE = { flac: 500, '320k': 180 };
// 音源脚本内部常有未捕获的异步异常（DNS 失败、定时器回调），必须隔离，不能让整批测试崩掉
const softErrors = [];
process.on('uncaughtException', e => { softErrors.push(String((e && e.message) || e).slice(0, 120)); });
process.on('unhandledRejection', e => { softErrors.push('rej:' + String((e && e.message) || e).slice(0, 120)); });
const timeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);

async function testOne(file) {
  const rec = { file: path.basename(file), size: fs.statSync(file).size, sources: [], handlers: 0, results: {} };
  let code = fs.readFileSync(file, 'utf8');
  if (code.charCodeAt(0) === 0xFEFF) code = code.slice(1);
  const state = { handlers: [], inited: null };
  const sb = makeSandbox(state);
  try { vm.createContext(sb); vm.runInContext(code, sb, { filename: file, timeout: 25000 }); }
  catch (e) { rec.loadErr = String(e.message).slice(0, 120); return rec; }
  for (let w = 0; w < 6 && !state.inited; w++) await new Promise(r => setTimeout(r, 500));
  const sInfo = (state.inited && state.inited.sources) || {};
  rec.declared = Object.keys(sInfo);
  rec.handlers = state.handlers.length;
  rec.qualitys = {};
  for (const s of rec.declared) rec.qualitys[s] = ((sInfo[s] || {}).qualitys) || [];
  if (!state.handlers.length) { rec.noHandler = true; return rec; }
  rec.sources = rec.declared.length ? rec.declared : ['wy', 'tx', 'kw', 'kg', 'mg'];

  for (const src of ['wy', 'tx', 'kw', 'kg']) {
    if (!rec.sources.includes(src)) continue;
    for (const q of ['flac', '320k']) {
      const key = src + '/' + q;
      let got = null, ms = 0;
      for (let i = state.handlers.length - 1; i >= 0 && !got; i--) {
        const t0 = Date.now();
        try {
          const u = await timeout(Promise.resolve(state.handlers[i]({ source: src, action: 'musicUrl', info: { type: q, musicInfo: MI[src] } })), HANDLER_MS);
          if (u && /^https?:/.test(String(u))) { got = String(u); ms = Date.now() - t0; }
        } catch (e) {}
      }
      if (!got) { rec.results[key] = { verdict: 'FAIL' }; continue; }
      const p = await probe(got);
      const mb = p.bytes ? p.bytes / 1048576 : 0;
      const kbps = p.bytes ? Math.round(p.bytes * 8 / INTERVAL / 1000) : 0;
      let verdict;
      if (p.status >= 400) verdict = 'HTTP' + p.status;
      else if (!p.bytes) verdict = 'NOLEN';
      else if (p.fmt === 'HTML' || p.fmt === 'JSON') verdict = 'NOT_AUDIO';
      else if (kbps < MIN_BITRATE[q]) verdict = 'SHORT';
      else verdict = 'OK';
      let host = '';
      try { host = new URL(got).host; } catch (e) {}
      rec.results[key] = { verdict, fmt: p.fmt, mb: +mb.toFixed(2), kbps, ms, host, url: got.slice(0, 160) };
    }
  }
  return rec;
}

(async () => {
  const queue = list.filter(f => !done.has(path.basename(f)));
  console.log(`待测 ${queue.length} 个源，并发 ${CONC}`);
  let idx = 0;
  const writeLock = { p: Promise.resolve() };
  async function worker(id) {
    while (idx < queue.length) {
      const f = queue[idx++];
      const t0 = Date.now();
      let rec;
      try { rec = await testOne(f); } catch (e) { rec = { file: path.basename(f), fatal: String(e.message).slice(0, 120) }; }
      rec.elapsed = Math.round((Date.now() - t0) / 1000);
      writeLock.p = writeLock.p.then(() => fs.appendFileSync(outFile, JSON.stringify(rec) + '\n'));
      await writeLock.p;
      const ok = Object.entries(rec.results || {}).filter(([k, v]) => v.verdict === 'OK').map(([k]) => k);
      console.log(`[w${id}] ${rec.file} ${rec.elapsed}s ok=${ok.length}${ok.length ? ' ' + ok.join(',') : ''}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, queue.length || 1) }, (_, i) => worker(i + 1)));
  fs.appendFileSync(outFile, JSON.stringify({ __finished: true, at: new Date().toISOString(), softErrors: softErrors.slice(0, 30) }) + '\n');
  console.log('ALL_DONE');
  process.exit(0);
})();
