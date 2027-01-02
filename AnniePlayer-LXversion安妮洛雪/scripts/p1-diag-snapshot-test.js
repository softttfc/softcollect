'use strict';
/* P1-1 diagExtras + P1-3 storeSafety 快照扩展纯 Node 单测（CI 无 npm ci，只引内置模块）
 * 跑法：node scripts/p1-diag-snapshot-test.js */
const fs = require('fs');
const path = require('path');
const os = require('os');
const diag = require('../annie/main/diagExtras');
const ss = require('../annie/main/storeSafety');

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.error('  FAIL', name); }
}
function eq(a, b, name) {
  ok(a === b, name + ' (got=' + JSON.stringify(a) + ', want=' + JSON.stringify(b) + ')');
}
function throws(fn, name) {
  let did = false;
  try { fn(); } catch { did = true; }
  ok(did, name);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'annie-p1-test-'));
console.log('[p1-diag-snapshot-test] tmp =', root);

/* ---------------- diagExtras ---------------- */
console.log('diagExtras:');
{
  const r = diag.createRing(3);
  for (let i = 1; i <= 5; i++) r.push(i);
  eq(r.size(), 3, '环形缓冲保留上限 3 条');
  eq(JSON.stringify(r.list()), '[3,4,5]', '环形缓冲保留最新 3 条内容');

  const su = diag.sanitizeUrl('https://cdn.example.com/a/b.mp3?ekey=SECRET123&token=abc#ekey=frag');
  eq(su, 'https://cdn.example.com/a/b.mp3', 'URL 去除 query/hash 与 ekey');
  ok(!su.includes('SECRET123') && !su.includes('abc'), 'URL 不含敏感串');

  const st = diag.sanitizeText('失败 https://cdn.qq.com/x.mflac?ekey=TOPSECRET999&sign=abc123 ekey=PLAINTOKEN456 token=tok12345');
  ok(!st.includes('TOPSECRET999') && !st.includes('PLAINTOKEN456') && !st.includes('tok12345') && !st.includes('abc123'), '文本脱敏去除所有 ekey/token/sign 值');
  ok(st.includes('[redacted]'), '键值参数替换为 [redacted]');
  eq(diag.sanitizeText('monkey=1&keyboard=2'), 'monkey=1&keyboard=2', '不误伤 monkey 等含 key 的普通词');

  eq(diag.inspectResolveResult({ url: 'http://a/b.mp3' }).ok, true, '有 url 判为取址成功');
  const f1 = diag.inspectResolveResult({ playable: false, error: 'vip only' });
  ok(f1.ok === false && f1.reason === 'vip only', 'playable=false 判为取址失败并带原因');
  eq(diag.inspectResolveResult({ url: '' }).ok, false, '空 url 判为失败');
  eq(diag.inspectResolveResult(null).ok, false, 'null 结果判为失败');
  ok(!diag.inspectResolveResult({ error: 'fail ekey=TOPSECRETKEY' }).reason.includes('TOPSECRETKEY'), '失败原因文本经过脱敏');

  const bdir = path.join(root, 'store-backups');
  const qdir = path.join(root, 'store-quarantine');
  fs.mkdirSync(bdir, { recursive: true });
  fs.mkdirSync(qdir, { recursive: true });
  fs.writeFileSync(path.join(bdir, 'library-5.2.2-20270101-120000.json'), '{"favorites":[]}', 'utf8');
  fs.writeFileSync(path.join(qdir, 'library.corrupt-123-45.json'), '{"secret":"SECRET_FAV_PATH_XYZ"}', 'utf8');
  fs.writeFileSync(path.join(qdir, 'library.corrupt-123-45.reason.txt'), 'Unexpected token 解析失败详情', 'utf8');

  const summary = diag.buildStoreSafetySummary(root);
  eq(summary.snapshots.length, 1, '快照摘要列出快照文件');
  eq(summary.quarantine.length, 1, '隔离摘要列出隔离文件');
  ok(summary.quarantine[0].reason && summary.quarantine[0].reason.includes('解析失败详情'), '隔离摘要附带 .reason 文本');
  ok(!JSON.stringify(summary).includes('SECRET_FAV_PATH_XYZ'), '隔离 JSON 正文隐私绝不进摘要/诊断包');

  const entry = diag.buildDiagEventsEntry({ updateEvents: [{ status: 'error' }], streamFails: [{ platform: 'kw' }], storeSummary: summary });
  eq(entry.name, 'diag-events.json', '新增 zip 条目名为 diag-events.json');
  const parsed = JSON.parse(entry.content);
  ok(parsed.updater.events.length === 1 && parsed.streamResolve.recentFailures.length === 1 && parsed.storeSafety.snapshots.length === 1, 'diag-events.json 结构可解析且字段齐全');
}

/* ---------------- storeSafety 快照扩展 ---------------- */
console.log('storeSafety snapshot extension:');
{
  const w = path.join(root, 'work-store');
  fs.mkdirSync(w, { recursive: true });
  const lib = path.join(w, 'library.json');
  const bdir = path.join(w, 'store-backups');

  eq(ss.isValidSnapshotName('../library-5.2.2-20270101-000000.json'), false, '拒绝 ../ 路径穿越名');
  eq(ss.isValidSnapshotName('sub/library-5.2.2-20270101-000000.json'), false, '拒绝含子目录分隔符名');
  eq(ss.isValidSnapshotName('evil.json'), false, '拒绝非快照命名');
  eq(ss.isValidSnapshotName('library-5.2.2-20270101-000000.json'), true, '合法快照名放行');

  const outside = path.join(root, 'outside-target.json');
  fs.writeFileSync(outside, '{"outside":true}', 'utf8');
  throws(() => ss.restoreStoreSnapshot(lib, bdir, '../outside-target.json'), '恢复路径穿越输入直接抛错');

  // 拍基线快照 A
  fs.writeFileSync(lib, JSON.stringify({ tracks: ['t1', 't2'], favorites: ['t1'], playlists: [{ name: 'p1' }] }), 'utf8');
  const tBase = new Date(2027, 0, 1, 12, 0, 0).getTime();
  const snapA = ss.forceSnapshotStore(lib, bdir, { version: '5.2.2', nowMs: tBase });
  ok(snapA.taken, '基线快照 A 拍摄成功');

  // 把当前库改成 B
  fs.writeFileSync(lib, JSON.stringify({ tracks: ['t1', 't2', 't3'], favorites: ['t1', 't2'], playlists: [] }), 'utf8');

  // 坏快照测试：先改坏一个快照文件，恢复应抛错且当前 B 库不变
  const badSnap = path.join(bdir, 'library-9.9.9-20270101-115900.json');
  fs.writeFileSync(badSnap, '{broken', 'utf8');
  throws(() => ss.restoreStoreSnapshot(lib, bdir, 'library-9.9.9-20270101-115900.json'), '坏 JSON 快照恢复抛错');
  eq(JSON.parse(fs.readFileSync(lib, 'utf8')).tracks.length, 3, '坏快照失败后当前库未被改动');
  fs.unlinkSync(badSnap);

  // 正常恢复 A
  const rr = ss.restoreStoreSnapshot(lib, bdir, path.basename(snapA.file), { nowMs: tBase + 60000 });
  eq(rr.ok, true, '恢复快照返回 ok');
  eq(JSON.stringify(rr.store), fs.readFileSync(lib, 'utf8'), '返回的内存替换对象与写盘快照内容完全一致（供 main.js 直接赋给 _storeMem）');
  eq(JSON.parse(fs.readFileSync(lib, 'utf8')).tracks.length, 2, '恢复后磁盘库回到快照 A');
  eq(JSON.parse(fs.readFileSync(lib, 'utf8')).playlists.length, 1, '恢复后歌单同步回到快照 A');
  ok(rr.preRestoreName && rr.preRestoreName.startsWith('pre-restore-'), '恢复前自动保存 pre-restore 保护副本');
  const preObj = JSON.parse(fs.readFileSync(path.join(bdir, rr.preRestoreName), 'utf8'));
  eq(preObj.tracks.length, 3, 'pre-restore 保护副本保存的是恢复前的库 B');

  const listed = ss.listStoreSnapshots(bdir);
  ok(listed.every(x => x.name.startsWith('library-') && !x.name.startsWith('pre-restore-')), '快照列表只列普通快照，不混入保护副本');

  // 同秒连点立即备份不覆盖
  const f1 = ss.forceSnapshotStore(lib, bdir, { version: '5.2.2', nowMs: tBase + 120000 });
  const f2 = ss.forceSnapshotStore(lib, bdir, { version: '5.2.2', nowMs: tBase + 120000 });
  ok(f1.file !== f2.file && fs.existsSync(f1.file) && fs.existsSync(f2.file), '同一秒连点两次立即备份生成两个独立文件');

  // 普通快照 keep=5 轮转不影响 pre-restore；pre-restore keep=3 轮转也不影响普通快照
  for (let i = 0; i < 8; i++) ss.forceSnapshotStore(lib, bdir, { version: '5.2.2', nowMs: tBase + 300000 + i * 2000, keep: 5 });
  const normalCount = ss.listStoreSnapshots(bdir, 50).length;
  eq(normalCount, 5, '普通快照轮转保留 5 份');
  const preCountAfterNormalRotate = fs.readdirSync(bdir).filter(n => n.startsWith('pre-restore-')).length;
  ok(preCountAfterNormalRotate >= 1, '普通快照轮转未删除 pre-restore 保护副本');

  for (let i = 0; i < 5; i++) ss.restoreStoreSnapshot(lib, bdir, path.basename(f1.file), { nowMs: tBase + 400000 + i * 3000, keepPreRestore: 3 });
  const preFiles = fs.readdirSync(bdir).filter(n => n.startsWith('pre-restore-') && n.endsWith('.json'));
  eq(preFiles.length, 3, 'pre-restore 保护副本单独轮转保留 3 份');
  eq(ss.listStoreSnapshots(bdir, 50).length, 5, '多次恢复后普通快照仍完整保留 5 份');
}

/* ---------------- diagZip 兼容打包验证（原有文件名保留 + diag-events.json） ---------------- */
console.log('diagZip compatibility:');
{
  const { buildZip } = require('../annie/main/diagZip');
  const names = ['info.json', 'devices.json', 'settings.json', 'engine-log.txt', 'engine-errors.txt', 'renderer-errors.txt', 'engine-crash.log', 'main-process-errors.txt'];
  const items = names.map((n) => ({ name: n, content: '{}' })).concat([diag.buildDiagEventsEntry({})]);
  const zipBuf = buildZip(items);
  ok(Buffer.isBuffer(zipBuf) && zipBuf.length > 100 && zipBuf[0] === 0x50 && zipBuf[1] === 0x4b, '生成有效 ZIP（PK 头）');
  const ascii = zipBuf.toString('latin1');
  ok(names.every((n) => ascii.includes(n)) && ascii.includes('diag-events.json'), 'ZIP 内原有文件名全部保留且包含 diag-events.json');
}

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
