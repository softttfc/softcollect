'use strict';
/* 多块调度自测：把块调小（ANNIE_UMPROXY_CHUNK）让 64 KB 夹具分成多块，验证
 * ① 跳到后面的块不必等前面的块（wanted/demand 优先级真的会跳）
 * ② 跳过去之后回头补洞（backfill）
 * ③ 无论客户端怎么乱序打，CDN 上每一块只被请求一次 */
process.env.ANNIE_UMPROXY_CHUNK = '16384';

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

function cdn(delayMs) {
  return new Promise((resolve) => {
    const stats = { ranges: [] };
    const srv = http.createServer((req, res) => {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      const start = m && m[1] ? parseInt(m[1], 10) : 0;
      const end = m && m[2] ? Math.min(parseInt(m[2], 10), enc.length - 1) : enc.length - 1;
      stats.ranges.push(start);
      const body = enc.subarray(start, end + 1);
      setTimeout(() => {
        if (res.destroyed) return;
        res.writeHead(m ? 206 : 200, {
          'Content-Range': m ? 'bytes ' + start + '-' + end + '/' + enc.length : undefined,
          'Content-Length': String(body.length),
        });
        res.end(body);
      }, delayMs);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, stats, port: srv.address().port }));
  });
}

async function getRange(url, range, ms = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: range ? { Range: range } : {} });
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, buf, ms: Date.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}

(async () => {
  await umcrypto.load();
  const up = await cdn(60);
  const local = await umProxy.localUrlFor({
    kind: 1, footerLen: 0, plainLen: dec.length, ekey,
    url: 'http://127.0.0.1:' + up.port + '/a.mflac', contentType: 'application/octet-stream',
  });

  // 第一块
  const b0 = await getRange(local, 'bytes=0-999');
  if (b0.status === 206 && b0.buf.equals(dec.subarray(0, 1000))) ok('块 0 命中');
  else bad('块 0', b0.status + ' ' + b0.buf.length);

  up.stats.ranges.length = 0;

  // 直接跳到第 3 块（49152 起）：必须**先**取 49152，而不是先补 16384/32768
  const jump = await getRange(local, 'bytes=49152-');
  if (jump.status === 206 && jump.buf.equals(dec.subarray(49152))) ok('跳到第 3 块：内容正确');
  else bad('跳块内容', jump.status + ' ' + jump.buf.length);
  if (up.stats.ranges[0] === 49152) ok('跳块优先级生效：CDN 第一条请求就是 49152');
  else bad('跳块顺序', JSON.stringify(up.stats.ranges.slice(0, 4)));

  // 回头补洞：要第 1 块，必须能拿到（填充器/按需都行）
  const back = await getRange(local, 'bytes=16384-17383');
  if (back.status === 206 && back.buf.equals(dec.subarray(16384, 17384))) ok('回头补洞（块 1）内容正确');
  else bad('补洞内容', back.status + ' ' + back.buf.length);

  // 每一块最多被请求一次（vkey 友好的硬指标）
  const uniq = new Set(up.stats.ranges);
  const dup = up.stats.ranges.length - uniq.size;
  if (dup === 0) ok('CDN 上每一块只请求一次（无重复烧 vkey）');
  else bad('重复请求', dup + ' 次，ranges=' + JSON.stringify(up.stats.ranges));

  // 全量一致性
  const whole = await getRange(local, null, 20000);
  if (whole.buf.equals(dec)) ok('全量明文与参考一致');
  else bad('全量', whole.status + ' ' + whole.buf.length);

  up.srv.close();
  await umProxy.close();
  setTimeout(() => process.exit(failed === 0 ? 0 : 1), 150);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
