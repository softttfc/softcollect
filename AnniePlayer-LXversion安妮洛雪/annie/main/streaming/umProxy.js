'use strict';
/* 加密音频的本机解密代理 —— 引擎（ffmpeg）只认 http(s) URL，所以把「CDN 密文 + 解密器」
 * 换成一个 127.0.0.1 的明文地址交给它。
 *
 * ## 为什么不是「客户端要哪段就转哪段」
 *
 * 引擎的 seek 不是流内跳转，而是**整首重开一个 ffmpeg 进程**（`-ss N`）。遇到没有
 * seektable 的 flac，ffmpeg 会**二分定位**：一次拖动就朝同一个 URL 打好几个随机字节偏移的
 * Range（实测日志 13.5 MB → 12.8 MB → 12.7 MB …）。而 QQ 的 vkey 地址对同一 URL 的重复
 * 请求会限速：先 2.2 秒，最后**一个字节都不回** → 整首 ended，连换歌都拉不动。
 *
 * ## 所以：块缓存 + 按需求调度的填充器
 *
 * - 文件按 [1 MB] 切块，密文缓存在内存（不落盘），客户端拿到的永远是解密后的明文；
 * - 客户端的每个 Range（播放器、ffprobe、二分探测）都先查块表：命中就是内存拷贝；
 * - 缺的块交给填充器，**优先级 = 最近一次请求要的块 → 从播放点顺序往前 → 回头补前面的洞**；
 * - 最多 [FILL_WORKERS] 路并发，每一路都是**大段连续读**（对 vkey 友好）；
 * - 块内**部分命中也能先发**：不用等整块 1 MB 到手（首字节 30~150 ms）。
 *
 * ## 其它必须守住的边界
 *
 * - **上游不一定按 Range 回**：回 200 时就地按偏移切一段用，绝不把整首塞进块里；
 * - **失败要快**：按「有没有进展」判死（不是按时长），判死后回 5xx 并写 `Retry-After`。
 *   绝不再静默 EOF —— 那正是引擎报 `Stream ends prematurely` 然后卡死的形态；
 * - **先等首块再发响应头**：上游一开始就死时能干净回 502；
 * - **令牌**：引擎拿到的地址不能带 ekey（会被日志/诊断包带出去），且令牌可失效。 */

const http = require('http');
const umcrypto = require('./umcrypto');

const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const TOKEN_CAP = 512;
const TOTAL_RETRY_MS = 30 * 1000;

/* 块大小：默认 1 MB。`ANNIE_UMPROXY_CHUNK` 只给自测用（小夹具也能验多块调度）。 */
const CACHE_CHUNK = Math.max(4096, Number(process.env.ANNIE_UMPROXY_CHUNK) || (1 << 20));
const CACHE_MAX_TOTAL_BYTES = 512 * 1024 * 1024;
const FILL_WORKERS = 3;
const FILL_TIMEOUT_MS = 4000;
const FILL_MAX_FAILS = 2;
const FILL_RETRY_COOLDOWN_MS = 3000;
const WANTED_AHEAD_BLOCKS = 6;
const WANTED_MAX = 64;
const WAIT_SLICE_MS = 120;
/* 上游「多久没有任何进展」才判死：慢速链路只要在走就一直等，
 * 真死的 vkey 4 秒内必然一次数据都没有，立刻失败让引擎重连。 */
const STALL_LIMIT_MS = 4000;
const UA = 'okhttp/5.5.1';

let server = null;
let port = 0;
let starting = null;
const tokens = new Map();
const wasmPath = process.env.ANNIE_UMCRYPTO_WASM || undefined;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function netFetchOf() {
  try { return require('electron').net.fetch; } catch { return globalThis.fetch; }
}

function prune() {
  const now = Date.now();
  for (const [key, value] of tokens) {
    if (now - value.at > TOKEN_TTL_MS) tokens.delete(key);
  }
  while (tokens.size > TOKEN_CAP) tokens.delete(tokens.keys().next().value);
}

/* 用过的令牌移到队尾：淘汰永远先淘汰最久没被用到的 */
function touch(key, entry) {
  tokens.delete(key);
  entry.at = Date.now();
  tokens.set(key, entry);
}

async function ensureServer() {
  if (server) return port;
  if (starting) return starting;
  starting = new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      handle(req, res).catch((e) => {
        try {
          if (!res.headersSent) res.statusCode = 500;
          res.end('umproxy: ' + e.message);
        } catch { /* 连接已断 */ }
      });
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      server = srv;
      port = srv.address().port;
      console.log('[umproxy] listening 127.0.0.1:' + port);
      resolve(port);
    });
  });
  return starting;
}

function register(descriptor) {
  prune();
  const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const plain = Number(descriptor.plainLen) || 0;
  tokens.set(token, { ...descriptor, plainTotal: plain > 0 ? plain : 0, at: Date.now() });
  return token;
}

async function localUrlFor(descriptor) {
  if (!descriptor || !descriptor.url || !descriptor.ekey) {
    throw new Error('umproxy: descriptor 缺 url 或 ekey');
  }
  const p = await ensureServer();
  const token = register(descriptor);
  return 'http://127.0.0.1:' + p + '/u/' + token;
}

async function close() {
  for (const entry of tokens.values()) {
    const c = entry.cache;
    if (c) { c.dead = true; c.blocks.clear(); notify(c); }
  }
  tokens.clear();
  const srv = server;
  server = null;
  port = 0;
  starting = null;
  if (!srv) return;
  await new Promise((resolve) => srv.close(resolve));
}

async function plainTotalOf(entry, fetchImpl) {
  if (entry.plainTotal > 0) return entry.plainTotal;
  if (entry.totalProbeAt && Date.now() - entry.totalProbeAt < TOTAL_RETRY_MS) return 0;
  entry.totalProbeAt = Date.now();
  const footer = Number(entry.footerLen) || 0;
  const accept = (cipherTotal) => {
    const plain = Math.max(0, cipherTotal - footer);
    if (plain > 0) entry.plainTotal = plain;
    return plain;
  };
  try {
    const head = await fetchImpl(entry.url, { method: 'HEAD', headers: { 'User-Agent': UA } });
    const byHead = accept(Number(head.headers.get('content-length')) || 0);
    if (byHead > 0) return byHead;
  } catch { /* HEAD 不被允许，往下退 */ }
  try {
    const probe = await fetchImpl(entry.url, { headers: { Range: 'bytes=0-0', 'User-Agent': UA } });
    const range = probe.headers.get('content-range');
    try { probe.body && probe.body.cancel(); } catch { /* 已释放 */ }
    const m = range ? /\/\s*(\d+)\s*$/.exec(range) : null;
    if (m) return accept(Number(m[1]) || 0);
    return accept(Number(probe.headers.get('content-length')) || 0);
  } catch {
    return 0;
  }
}

function parseRange(header, total) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(header || '').trim());
  if (!m) return null;
  const startText = m[1];
  const endText = m[2];
  if (!startText && !endText) return null;
  let start;
  let end;
  if (!startText) {
    const suffix = parseInt(endText, 10);
    if (!suffix) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = parseInt(startText, 10);
    end = endText ? Math.min(parseInt(endText, 10), total - 1) : total - 1;
  }
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  if (start >= total || end < start) return { unsatisfiable: true };
  return { start, end };
}

/* ---------------- 块缓存 ---------------- */

function cacheOf(entry) {
  if (!entry.cache) {
    entry.cache = {
      total: 0,
      blocks: new Map(),
      inflight: new Map(),
      wanted: [],
      demandAt: 0,
      bytes: 0,
      avail: 0,
      workers: 0,
      dead: false,
      deadAt: 0,
      reason: '',
      waiters: new Set(),
    };
  }
  return entry.cache;
}

function cacheBytes() {
  let sum = 0;
  for (const entry of tokens.values()) {
    if (entry.cache) sum += entry.cache.bytes;
  }
  return sum;
}

function notify(c) {
  for (const wake of c.waiters) {
    try { wake(); } catch { /* 已移除 */ }
  }
}

function waitMore(c) {
  return new Promise((resolve) => {
    let timer = null;
    const wake = () => {
      if (timer) clearTimeout(timer);
      c.waiters.delete(wake);
      resolve();
    };
    c.waiters.add(wake);
    timer = setTimeout(wake, WAIT_SLICE_MS);
  });
}

function blockCount(c) {
  return c.total > 0 ? Math.ceil(c.total / CACHE_CHUNK) : 0;
}

function blockFull(c, idx) {
  const slot = c.blocks.get(idx);
  if (!slot) return false;
  const base = idx * CACHE_CHUNK;
  const size = Math.min(CACHE_CHUNK, c.total - base);
  return slot.len >= size;
}

/* 派活：缺的块按 ① 最近一次请求要的块（越近越优先） ② 播放点顺序往前 ③ 回头补洞 */
function pickNext(c) {
  if (c.total <= 0) return null;
  const n = blockCount(c);
  for (const idx of c.wanted) {
    if (idx < n && !c.inflight.has(idx) && !blockFull(c, idx)) return idx;
  }
  const from = Math.max(0, Math.min(n - 1, Math.floor(c.demandAt / CACHE_CHUNK)));
  for (let i = from; i < n; i++) {
    if (!c.inflight.has(i) && !blockFull(c, i)) return i;
  }
  for (let i = 0; i < from; i++) {
    if (!c.inflight.has(i) && !blockFull(c, i)) return i;
  }
  return null;
}

/* 记下「这一轮请求要哪些块」：**最近一次请求排最前**，旧的接在后面（不丢正在等的块）。 */
function demandBlocks(c, firstIdx) {
  const n = blockCount(c);
  const next = [];
  for (let i = firstIdx; i <= firstIdx + WANTED_AHEAD_BLOCKS && next.length < WANTED_MAX; i++) {
    if (i < n) next.push(i);
  }
  for (const idx of c.wanted) {
    if (next.length >= WANTED_MAX) break;
    if (idx < n && !next.includes(idx)) next.push(idx);
  }
  c.wanted = next;
}

/* 正在等的那一块立刻提到队首（客户端的等待优先于任何顺序预取） */
function wantNow(c, idx) {
  if (idx < 0) return;
  const at = c.wanted.indexOf(idx);
  if (at === 0) return;
  if (at > 0) c.wanted.splice(at, 1);
  c.wanted.unshift(idx);
  if (c.wanted.length > WANTED_MAX) c.wanted.length = WANTED_MAX;
}

/* 往前跳的时候，把「跳过去之后才用得到」的在飞块掐掉：
 * 它们的部分数据留在缓冲里（slot.len），重新排队时从断点续，不浪费已下载的字节。 */
function preemptBehind(c, boundaryIdx) {
  let n = 0;
  for (const [idx, job] of c.inflight) {
    if (idx >= boundaryIdx) continue;
    job.preempted = true;
    try { job.ctrl.abort(); } catch { /* 已结束 */ }
    n++;
  }
  return n;
}

function kick(entry, fetchImpl) {
  const c = cacheOf(entry);
  if (c.dead) {
    if (Date.now() - c.deadAt < FILL_RETRY_COOLDOWN_MS) return;
    /* 冷却过就允许重拉：引擎 `-reconnect` 会用同一个令牌再要一次，
     * 不能一直回 5xx 把它钉死。 */
    c.dead = false;
    c.reason = '';
  }
  while (c.workers < FILL_WORKERS) {
    const idx = pickNext(c);
    if (idx == null) return;
    const job = { ctrl: new AbortController(), preempted: false };
    c.inflight.set(idx, job);
    c.workers++;
    void fillBlock(entry, fetchImpl, idx, job).finally(() => {
      c.workers--;
      c.inflight.delete(idx);
      kick(entry, fetchImpl);
    });
  }
}

async function fillBlock(entry, fetchImpl, idx, job) {
  const c = cacheOf(entry);
  const base = idx * CACHE_CHUNK;
  const size = Math.min(CACHE_CHUNK, c.total - base);
  let slot = c.blocks.get(idx);
  if (!slot) {
    slot = { buf: Buffer.alloc(size), len: 0 };
    c.blocks.set(idx, slot);
    c.bytes += size;
  }
  let fails = 0;
  while (slot.len < size && !c.dead) {
    if (job && job.preempted) return;
    if (cacheBytes() > CACHE_MAX_TOTAL_BYTES) {
      c.dead = true;
      c.deadAt = Date.now();
      c.reason = 'cache-full';
      notify(c);
      return;
    }
    const from = base + slot.len;
    const end = base + size - 1;
    try {
      const r = await fetchImpl(entry.url, {
        headers: { Range: 'bytes=' + from + '-' + end, 'User-Agent': UA },
        signal: AbortSignal.any([AbortSignal.timeout(FILL_TIMEOUT_MS), job.ctrl.signal]),
      });
      if (r.status !== 206 && r.status !== 200) {
        try { r.body && r.body.cancel(); } catch { /* 已释放 */ }
        throw new Error('upstream ' + r.status);
      }
      let raw = Buffer.from(await r.arrayBuffer());
      if (r.status === 200) {
        /* 上游忽略 Range：实体从 0 开始，按偏移切出这一段用（绝不整首塞进块） */
        if (from > 0) raw = raw.subarray(Math.min(from, raw.length));
      }
      if (!raw.length) throw new Error('empty body');
      const take = Math.min(raw.length, size - slot.len);
      raw.copy(slot.buf, slot.len, 0, take);
      slot.len += take;
      c.avail += take;
      fails = 0;
      notify(c);
    } catch (e) {
      if (job && job.preempted) return;
      fails++;
      c.reason = (e && e.message) || String(e);
      console.log('[umproxy] 取块失败 ' + fails + '/' + FILL_MAX_FAILS + ' #' + idx + ': ' + c.reason);
      if (fails >= FILL_MAX_FAILS) {
        c.dead = true;
        c.deadAt = Date.now();
        notify(c);
        return;
      }
      await sleep(250 * fails);
    }
  }
}

/* 等到「从 cursor 起至少有一个字节可读」；判死 / 无进展则返回 false */
async function waitForByte(c, cursor) {
  const t0 = Date.now();
  let mark = c.avail;
  while (true) {
    const idx = Math.floor(cursor / CACHE_CHUNK);
    const slot = c.blocks.get(idx);
    const off = cursor - idx * CACHE_CHUNK;
    if (slot && slot.len > off) return true;
    if (c.dead) return false;
    if (c.avail !== mark) {
      mark = c.avail;
    } else if (Date.now() - t0 > STALL_LIMIT_MS) {
      return false;
    }
    wantNow(c, idx);
    await waitMore(c);
  }
}

/* ---------------- HTTP 端点 ---------------- */

async function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const token = url.pathname.startsWith('/u/') ? url.pathname.slice(3) : '';
  const entry = tokens.get(token);
  if (!entry) {
    res.statusCode = 404;
    res.end('unknown token');
    return;
  }
  touch(token, entry);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('method not allowed');
    return;
  }

  const fetchImpl = netFetchOf();
  const contentType = entry.contentType || 'application/octet-stream';
  const total = await plainTotalOf(entry, fetchImpl);

  if (req.method === 'HEAD') {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    if (total) res.setHeader('Content-Length', String(total));
    res.statusCode = 200;
    res.end();
    return;
  }

  const asked = total ? parseRange(req.headers.range, total) : null;
  if (asked && asked.unsatisfiable) {
    res.statusCode = 416;
    res.setHeader('Content-Range', 'bytes */' + total);
    res.end();
    return;
  }
  const start = asked ? asked.start : 0;
  const end = asked ? asked.end : total ? total - 1 : -1;

  const c = cacheOf(entry);
  if (total && !c.total) c.total = total;
  /* 最近一次请求就是播放点：填充器的「顺序往前」从这里起跑，
   * 并且这一轮要的块排到队首；跳得越远，越先把挡在前面的在飞块掐掉。 */
  c.demandAt = start;
  const firstIdx = Math.floor(start / CACHE_CHUNK);
  demandBlocks(c, firstIdx);
  if (c.wanted[0] === firstIdx) preemptBehind(c, firstIdx);
  kick(entry, fetchImpl);

  /* **先等首字节再发头**：上游一开始就死就干净回 502，
   * 而不是先发 206 + Content-Length 再半路截断（那样引擎只会报 Stream ends prematurely）。 */
  const firstOk = await waitForByte(c, start);
  if (!firstOk) {
    res.statusCode = 502;
    res.setHeader('Retry-After', '1');
    try { res.end('upstream: ' + (c.reason || 'no data')); } catch { /* 已断 */ }
    return;
  }

  const crypto = await umcrypto.open(entry, entry.ekey, wasmPath).catch((e) => {
    if (!res.headersSent) {
      res.statusCode = 502;
      res.end('umcrypto: ' + e.message);
    }
    return null;
  });
  if (!crypto) return;

  let closed = false;
  const closeCrypto = () => {
    if (closed) return;
    closed = true;
    try { crypto.close(); } catch { /* 已释放 */ }
  };
  res.on('close', closeCrypto);

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  if (total) {
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + total);
    res.setHeader('Content-Length', String(end - start + 1));
  }
  res.statusCode = asked ? 206 : 200;
  try { res.flushHeaders(); } catch { /* 已断 */ }

  const t0 = Date.now();
  let cursor = start;
  let firstWrite = true;
  let progressAt = Date.now();
  let progressMark = c.avail;

  const drainFor = () => new Promise((resolve) => {
    const done = () => {
      res.off('drain', done);
      res.off('close', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
  });

  try {
    while (cursor <= end) {
      if (res.destroyed) return;
      const idx = Math.floor(cursor / CACHE_CHUNK);
      const base = idx * CACHE_CHUNK;
      const slot = c.blocks.get(idx);
      const off = cursor - base;
      const have = slot ? slot.len : 0;
      if (off >= have) {
        wantNow(c, idx);
        kick(entry, fetchImpl);
        if (c.dead) throw new Error(c.reason || 'upstream unavailable');
        if (c.avail !== progressMark) {
          progressMark = c.avail;
          progressAt = Date.now();
        } else if (Date.now() - progressAt > STALL_LIMIT_MS) {
          throw new Error('upstream stalled @' + cursor);
        }
        await waitMore(c);
        continue;
      }
      const take = Math.min(have - off, end - cursor + 1, slot.buf.length - off);
      if (take <= 0) throw new Error('stalled @' + cursor);
      const piece = Buffer.from(slot.buf.subarray(off, off + take));
      crypto.decrypt(piece, cursor);
      cursor += take;
      if (firstWrite) {
        firstWrite = false;
        console.log('[umproxy] first-write ' + piece.length + 'B ' + (Date.now() - t0) + 'ms @' + start);
      }
      if (!res.write(piece)) await drainFor();
    }
  } catch (e) {
    console.log('[umproxy] 中断 @' + cursor + ': ' + ((e && e.message) || e));
    if (!res.headersSent) {
      res.statusCode = 502;
      try { res.end(String((e && e.message) || e)); } catch { /* 已断 */ }
    } else {
      try { res.end(); } catch { /* 已断 */ }
    }
    closeCrypto();
    return;
  }
  try { res.end(); } catch { /* 已断 */ }
  closeCrypto();
}

module.exports = { localUrlFor, ensureServer, close, tokens };
