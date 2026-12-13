'use strict';
/* um_crypto wasm 桥的自测：与 Android 端同一份夹具，逐字节比对。
 * 固件来源：samples/sample.mflac（真机拿到的 QQ mflac）+ 接口给的 ekey。 */

const fs = require('fs');
const path = require('path');
const umcrypto = require('../annie/main/streaming/umcrypto');

const FIXTURES = path.join(__dirname, '..', 'native', 'umcrypto', 'test');

let failed = 0;
function ok(name) { console.log('  PASS ' + name); }
function bad(name, detail) { failed++; console.log('  FAIL ' + name + (detail ? ' -> ' + detail : '')); }

(async () => {
  const enc = fs.readFileSync(path.join(FIXTURES, 'qmc_head_enc.bin'));
  const dec = fs.readFileSync(path.join(FIXTURES, 'qmc_head_dec.bin'));
  const ekey = fs.readFileSync(path.join(FIXTURES, 'qmc_head.ekey'), 'utf8').trim();

  console.log('[umcrypto] wasm = ' + umcrypto.DEFAULT_WASM);
  await umcrypto.load();

  const kinds = umcrypto.supportedKinds();
  if (kinds.length && kinds.indexOf(1) >= 0) ok('wasm 报告支持的 kind: ' + kinds.join(','));
  else bad('kinds', JSON.stringify(kinds));

  const crypto = await umcrypto.open({ kind: 1 }, ekey);
  const whole = Buffer.from(enc);
  crypto.decrypt(whole, 0);
  if (whole.equals(dec)) ok('前 64 KiB 整段解密与参考明文一致'); else bad('整段解密不一致');

  const offset = 16384;
  const slice = Buffer.from(enc.slice(offset, offset + 4096));
  crypto.decrypt(slice, offset);
  if (slice.equals(dec.slice(offset, offset + 4096))) ok('按明文偏移解密（seek）一致'); else bad('偏移解密不一致');

  const again = Buffer.from(enc.slice(0, 256));
  crypto.decrypt(again, 0);
  if (again.equals(dec.slice(0, 256))) ok('句柄可重入（连续两次解密一致）'); else bad('句柄重入不一致');
  crypto.close();

  if (umcrypto.plainExtension(dec.slice(0, 16)) === 'flac') ok('明文魔数识别为 flac');
  else bad('魔数识别');

  const tail = Buffer.from(enc.slice(enc.length - Math.min(1024, enc.length)));
  const probed = await umcrypto.probeTail(tail);
  if (!probed) ok('无页脚时 probeTail 返回空（key 必须由接口给）');
  else bad('probeTail 结果异常', JSON.stringify(probed));

  const byHead = await umcrypto.probe({ head: enc.slice(0, 16), tail, total: 0 });
  if (byHead && byHead.kind === 1 && byHead.footerLen === 0) ok('带头探测认出 qmc（kind=1，无页脚）');
  else bad('带头探测', JSON.stringify(byHead));

  const fmt = umcrypto.formatOf('http://x/y.mflac?vkey=1');
  if (fmt && fmt.id === 'qmc2' && fmt.kind === 1) ok('后缀 → 格式表命中 mflac');
  else bad('格式表', JSON.stringify(fmt));
  if (!umcrypto.formatOf('http://x/y.flac')) ok('明文后缀不命中格式表');
  else bad('明文后缀误判');

  const parsed = umcrypto.parseMediaUrl('http://x/y.mflac?vkey=1#ekey=ABC%2B');
  if (parsed.url === 'http://x/y.mflac?vkey=1' && parsed.ekey === 'ABC+') ok('#ekey fragment 被拆出且不进播放地址');
  else bad('fragment 解析', JSON.stringify(parsed));

  const plainOnly = umcrypto.parseMediaUrl('http://x/y.flac?t=1');
  if (plainOnly.url === 'http://x/y.flac?t=1' && !plainOnly.ekey) ok('无 fragment 的地址原样返回');
  else bad('无 fragment 解析', JSON.stringify(plainOnly));

  const noKey = umcrypto.describeFailure('no-key', 'qmc2');
  if (noKey.includes('没有携带 ekey') && noKey.includes('#ekey=') && noKey.includes('qmc2')) ok('缺 ekey 的文案点明插件该做什么');
  else bad('缺 ekey 文案', noKey);

  const noComp = umcrypto.describeFailure('component', 'qmc2');
  if (noComp.includes('缺少解密组件') && noComp.includes('umcrypto.wasm')) ok('缺组件时指向安装包');
  else bad('缺组件文案', noComp);

  const decrypt = umcrypto.describeFailure('decrypt', 'qmc2', 'EKey is too short');
  if (decrypt === '加密音频解密失败（qmc2）：EKey is too short') ok('底层原因原样带出');
  else bad('解密失败文案', decrypt);

  console.log('[umcrypto] 解密代理（Range / seek / 上游不认 Range）');
  const http = require('http');
  const umProxy = require('../annie/main/streaming/umProxy');

  function cdn(rangeOk) {
    return new Promise((resolve) => {
      const stats = { head: 0, get: 0 };
      const srv = http.createServer((req, res) => {
        if (req.method === 'HEAD') {
          stats.head++;
          res.writeHead(200, { 'Content-Length': String(enc.length) });
          res.end();
          return;
        }
        stats.get++;
        const m = rangeOk ? /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '')) : null;
        if (!m) {
          res.writeHead(200, { 'Content-Length': String(enc.length) });
          res.end(enc);
          return;
        }
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), enc.length - 1) : enc.length - 1;
        if (start >= enc.length) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + enc.length });
          res.end();
          return;
        }
        const body = enc.subarray(start, end + 1);
        res.writeHead(206, {
          'Content-Range': 'bytes ' + start + '-' + end + '/' + enc.length,
          'Content-Length': String(body.length),
        });
        res.end(body);
      });
      srv.listen(0, '127.0.0.1', () => resolve({ srv, stats, port: srv.address().port }));
    });
  }

  async function grab(url, range) {
    const resp = await fetch(url, range ? { headers: { Range: range } } : {});
    const bytes = Buffer.from(await resp.arrayBuffer());
    return { status: resp.status, headers: resp.headers, bytes };
  }

  function same(label, got, want) {
    if (got.length === want.length && got.equals(want)) ok(label);
    else bad(label, 'got ' + got.length + 'B want ' + want.length + 'B');
  }

  const plainLen = dec.length;
  const entryBase = { kind: 1, footerLen: 0, plainLen, ekey, contentType: 'audio/flac' };

  // 1) 正常 CDN（按 Range 回 206）
  {
    const up = await cdn(true);
    const url = await umProxy.localUrlFor({ ...entryBase, url: 'http://127.0.0.1:' + up.port + '/a.mflac' });
    const all = await grab(url);
    if (all.status === 200 && all.headers.get('content-length') === String(plainLen)) ok('整段请求：200 + Content-Length');
    else bad('整段请求状态', all.status + ' / ' + all.headers.get('content-length'));
    same('整段请求：明文与参考逐字节一致', all.bytes, dec);

    const headBytes = await grab(url, 'bytes=0-15');
    if (headBytes.status === 206 && headBytes.headers.get('content-range') === 'bytes 0-15/' + plainLen) {
      ok('头部 16B：206 + Content-Range 正确');
    } else bad('头部 16B', headBytes.status + ' / ' + headBytes.headers.get('content-range'));
    same('头部 16B：明文与参考一致（扩展名判定靠它）', headBytes.bytes, dec.subarray(0, 16));

    const seek = await grab(url, 'bytes=30000-');
    if (seek.status === 206 && seek.headers.get('content-range') === 'bytes 30000-' + (plainLen - 1) + '/' + plainLen) {
      ok('seek 到 30000：206 + Content-Range 正确');
    } else bad('seek 状态', seek.status + ' / ' + seek.headers.get('content-range'));
    same('seek 到 30000：明文与参考一致（拖进度条靠它）', seek.bytes, dec.subarray(30000));

    const suffix = await grab(url, 'bytes=-1024');
    if (suffix.status === 206 && suffix.headers.get('content-range') === 'bytes ' + (plainLen - 1024) + '-' + (plainLen - 1) + '/' + plainLen) {
      ok('后缀 1024B：206 + Content-Range 正确');
    } else bad('后缀状态', suffix.status + ' / ' + suffix.headers.get('content-range'));
    same('后缀 1024B：明文与参考一致', suffix.bytes, dec.subarray(plainLen - 1024));

    const over = await grab(url, 'bytes=0-99999999');
    if (over.status === 206 && over.headers.get('content-range') === 'bytes 0-' + (plainLen - 1) + '/' + plainLen) {
      ok('end 越界被夹到末尾（不是 416）');
    } else bad('end 夹取', over.status + ' / ' + over.headers.get('content-range'));
    same('end 越界时字节数仍等于全文', over.bytes, dec);

    const bad16 = await grab(url, 'bytes=' + plainLen + '-');
    if (bad16.status === 416 && bad16.headers.get('content-range') === 'bytes */' + plainLen) ok('start 越界回 416');
    else bad('start 越界', bad16.status + ' / ' + bad16.headers.get('content-range'));

    if (up.stats.head === 0) ok('descriptor 给了 plainLen 时不再向上游要长度（零额外往返）');
    else bad('不应发 HEAD', 'head=' + up.stats.head);
    up.srv.close();
  }

  // 2) 上游忽略 Range（回 200 整个文件）—— 最容易出噪声的那条
  {
    const up = await cdn(false);
    const url = await umProxy.localUrlFor({ ...entryBase, url: 'http://127.0.0.1:' + up.port + '/b.mflac' });
    const seek = await grab(url, 'bytes=30000-');
    if (seek.status === 206 && seek.headers.get('content-range') === 'bytes 30000-' + (plainLen - 1) + '/' + plainLen) {
      ok('上游回 200 时仍按请求窗口作答（206 + 正确 Content-Range）');
    } else bad('上游回 200', seek.status + ' / ' + seek.headers.get('content-range'));
    same('上游回 200 时明文偏移不错位（跳过前 30000B）', seek.bytes, dec.subarray(30000));
    const middle = await grab(url, 'bytes=4096-8191');
    same('上游回 200 时中间窗口逐字节一致', middle.bytes, dec.subarray(4096, 8192));
    up.srv.close();
  }

  // 3) descriptor 没给明文长度 → 代理自己探总长，且只探一次
  {
    const up = await cdn(true);
    const url = await umProxy.localUrlFor({
      ...entryBase,
      plainLen: 0,
      url: 'http://127.0.0.1:' + up.port + '/c.mflac',
    });
    const one = await grab(url, 'bytes=0-1023');
    const two = await grab(url, 'bytes=2048-4095');
    if (one.status === 206 && two.status === 206) ok('plainLen 缺省时靠上游长度仍能答 Range');
    else bad('plainLen 缺省', one.status + ' / ' + two.status);
    same('plainLen 缺省时首段一致', one.bytes, dec.subarray(0, 1024));
    same('plainLen 缺省时第二段一致', two.bytes, dec.subarray(2048, 4096));
    if (up.stats.head === 1) ok('总长只探一次（第二个请求命中缓存）');
    else bad('总长探测次数', 'head=' + up.stats.head);
    up.srv.close();
  }

  // 4) 令牌用一次也不会被立刻淘汰（活动令牌保活）
  {
    const before = umProxy.tokens.size;
    await umProxy.localUrlFor({ ...entryBase, url: 'http://127.0.0.1:1/x.mflac' });
    if (umProxy.tokens.size === before + 1) ok('令牌登记后仍在表内');
    else bad('令牌登记', before + ' -> ' + umProxy.tokens.size);
  }

  // 5) 端到端：`#ekey` 加密地址 → 代理地址 → 明文魔数定后缀 → seek 拿到正确明文
  {
    const up = await cdn(true);
    const streaming = require('../annie/main/streaming/index.js');
    const source = 'http://127.0.0.1:' + up.port + '/e2e.mflac';
    const out = await streaming.__rewriteEncrypted({
      url: source + '#ekey=' + encodeURIComponent(ekey),
      playable: true,
    });
    if (out && out.encrypted === true && /^http:\/\/127\.0\.0\.1:\d+\/u\//.test(out.url)) {
      ok('端到端：加密地址被换成 127.0.0.1 明文地址');
    } else bad('端到端换址', JSON.stringify(out && out.url));
    if (out && out.format === 'flac') ok('端到端：后缀取自明文魔数（不再是 mp3 兜底）');
    else bad('端到端后缀', out && out.format);
    if (out && out.sourceUrl === source) ok('端到端：源地址保留且不带 ekey');
    else bad('端到端 sourceUrl', out && out.sourceUrl);
    const seek = await grab(out.url, 'bytes=50000-');
    same('端到端：拖进度条拿到正确的明文', seek.bytes, dec.subarray(50000));
    up.srv.close();
  }

  console.log(failed === 0 ? '\n[umcrypto] ALL PASS' : '\n[umcrypto] ' + failed + ' FAILED');
  await umProxy.close();
  await new Promise((r) => setTimeout(r, 100));
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('[umcrypto] ERROR ' + (e && e.message));
  process.exit(1);
});
