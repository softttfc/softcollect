'use strict';
/* 复现「拖进度条把 vkey 打光」：CDN 每 N 次请求后彻底不回（模拟 QQ 限速/vkey 失效），
 * 客户端按 ffmpeg 的方式打随机 Range。修好后：CDN 只被顺序拉一遍，random seek 全走本地块。 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const umcrypto = require('../annie/main/streaming/umcrypto');
const umProxy = require('../annie/main/streaming/umProxy');

const FIX = path.join(__dirname, '..', 'native', 'umcrypto', 'test');
const enc = fs.readFileSync(path.join(FIX, 'qmc_head_enc.bin'));
const dec = fs.readFileSync(path.join(FIX, 'qmc_head_dec.bin'));
const ekey = fs.readFileSync(path.join(FIX, 'qmc_head.ekey'), 'utf8').trim();

let failed = 0;
function ok(n) { console.log('  PASS ' + n); }
function bad(n, d) { failed++; console.log('  FAIL ' + n + (d ? ' -> ' + d : '')); }

/* aliveAfter: 超过这个次数就挂住不回（模拟 vkey 失效） */
function cdn(aliveAfter) {
  return new Promise((resolve) => {
    const stats = { get: 0, head: 0 };
    const srv = http.createServer((req, res) => {
      if (req.method === 'HEAD') {
        stats.head++;
        res.writeHead(200, { 'Content-Length': String(enc.length) });
        res.end();
        return;
      }
      stats.get++;
      if (stats.get > aliveAfter) return; // 永不回：连接挂住
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      const start = m ? (m[1] ? parseInt(m[1], 10) : 0) : 0;
      const end = m && m[2] ? Math.min(parseInt(m[2], 10), enc.length - 1) : enc.length - 1;
      const body = enc.subarray(start, end + 1);
      res.writeHead(m ? 206 : 200, {
        'Content-Range': m ? 'bytes ' + start + '-' + end + '/' + enc.length : undefined,
        'Content-Length': String(body.length),
      });
      let off = 0;
      const tick = setInterval(() => {
        if (off >= body.length || res.destroyed) { clearInterval(tick); try { res.end(); } catch { } return; }
        const n = Math.min(8192, body.length - off);
        try { res.write(body.subarray(off, off + n)); } catch { clearInterval(tick); return; }
        off += n;
      }, 5);
      res.on('close', () => clearInterval(tick));
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, stats, port: srv.address().port }));
  });
}

async function getRange(url, range, ms = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: range ? { Range: range } : {} });
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, len: buf.length, buf };
  } finally {
    clearTimeout(timer);
  }
}

function same(label, got, want) {
  if (got.length === want.length && got.equals(want)) ok(label);
  else bad(label, 'got ' + got.length + 'B want ' + want.length + 'B');
}

(async () => {
  await umcrypto.load();

  // 1) CDN 只容忍 1 次 GET：顺序拉一遍用掉它，之后 random seek 必须全走本地
  {
    const up = await cdn(1);
    const local = await umProxy.localUrlFor({
      kind: 1, footerLen: 0, plainLen: dec.length, ekey,
      url: 'http://127.0.0.1:' + up.port + '/a.mflac', contentType: 'application/octet-stream',
    });
    const whole = await getRange(local, null);
    same('整段：明文与参考一致', whole.buf, dec);

    const seeks = [40000, 10000, 30000, 60000, 20000, 50000];
    let allOk = true;
    for (const s of seeks) {
      const r = await getRange(local, 'bytes=' + s + '-');
      if (!(r.status === 206 && r.buf.equals(dec.subarray(s)))) { allOk = false; bad('seek ' + s, r.status + ' ' + r.len + 'B'); }
    }
    if (allOk) ok('CDN 只回了 1 次，' + seeks.length + ' 次随机 seek 全部由本地块作答');
    const mid = await getRange(local, 'bytes=20000-20999');
    same('中间窗口：明文与参考一致', mid.buf, dec.subarray(20000, 21000));
    if (up.stats.get === 1) ok('CDN GET 次数 = 1（vkey 只花一次）');
    else bad('CDN GET 次数', String(up.stats.get));
    up.srv.close();
  }

  // 2) CDN 一开始就死：必须**快速失败**（5xx），不能挂住
  {
    const up = await cdn(0);
    const local = await umProxy.localUrlFor({
      kind: 1, footerLen: 0, plainLen: dec.length, ekey,
      url: 'http://127.0.0.1:' + up.port + '/b.mflac', contentType: 'application/octet-stream',
    });
    const t0 = Date.now();
    let failedFast = false;
    try {
      const r = await getRange(local, 'bytes=0-', 12000);
      failedFast = r.status >= 500 || r.len < dec.length;
    } catch {
      failedFast = true;
    }
    const ms = Date.now() - t0;
    if (failedFast && ms < 11000) ok('CDN 全死时快速失败（' + ms + 'ms，不再静默 EOF 挂 15 秒）');
    else bad('快速失败', ms + 'ms');
    up.srv.close();
  }

  await umProxy.close();
  setTimeout(() => process.exit(failed === 0 ? 0 : 1), 150);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
