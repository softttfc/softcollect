'use strict';
/* storeSafety.js 纯 Node 单测（CI 无 npm ci，只引内置模块）
 * 跑法：node scripts/store-safety-test.js
 * 风格对齐 scripts/json-file-test.js：自研断言 + os.tmpdir 真实文件 + 退出码。 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { quarantineCorruptStore, maybeSnapshotStore } = require('../annie/main/storeSafety');

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.error('  FAIL', name); }
}
function eq(a, b, name) {
  ok(a === b, name + ' (got=' + JSON.stringify(a) + ', want=' + JSON.stringify(b) + ')');
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'annie-store-safety-'));
console.log('[store-safety-test] tmp =', root);

/* ---------------- quarantineCorruptStore ---------------- */
console.log('quarantineCorruptStore:');
const qdir = path.join(root, 'q');
const store = path.join(root, 'library.json');
fs.writeFileSync(store, '{broken!!!', 'utf8');

const r1 = quarantineCorruptStore(store, 'Unexpected token }', { dir: qdir, keep: 3 });
ok(r1.ok && fs.existsSync(r1.file), 'Q1 坏文件被隔离且文件存在');
eq(fs.readFileSync(r1.file, 'utf8'), '{broken!!!', 'Q2 隔离副本内容与原件一致');
const reasonFile = path.join(qdir, path.basename(r1.file).replace(/\.json$/, '.reason.txt'));
ok(fs.existsSync(reasonFile) && /Unexpected token/.test(fs.readFileSync(reasonFile, 'utf8')), 'Q3 同名 reason 文本记录错误');

const r2 = quarantineCorruptStore(store, 'again', { dir: qdir, keep: 3 });
eq(r2.duplicated, true, 'Q4 同 mtime+size 重复隔离幂等（duplicated=true）');
eq(fs.readdirSync(qdir).filter((n) => /^library\.corrupt-.*\.json$/.test(n)).length, 1, 'Q5 幂等后隔离 JSON 仍只有 1 份');

const qdir2 = path.join(root, 'q2');
for (let i = 0; i < 5; i++) {
  const f = path.join(root, 'lib-' + i + '.json');
  fs.writeFileSync(f, '{bad-' + 'x'.repeat(i * 10) + '}', 'utf8'); // 不同 size → 不同隔离文件名
  quarantineCorruptStore(f, 'e' + i, { dir: qdir2, keep: 3 });
}
eq(fs.readdirSync(qdir2).filter((n) => /^library\.corrupt-.*\.json$/.test(n)).length, 3, 'Q6 轮转仅保留最新 3 份隔离 JSON');
eq(fs.readdirSync(qdir2).filter((n) => /\.reason\.txt$/.test(n)).length, 3, 'Q7 被删隔离的 reason 文本同步清理');

eq(quarantineCorruptStore(path.join(root, 'nope.json'), 'x', { dir: qdir }).skipped, 'missing', 'Q8 缺失文件返回 skipped=missing');

/* ---------------- maybeSnapshotStore ---------------- */
console.log('maybeSnapshotStore:');
const sdir = path.join(root, 'snap');
const good = path.join(root, 'good-library.json');
fs.writeFileSync(good, JSON.stringify({ favorites: [1, 2], playlists: [], metaCache: {} }), 'utf8');
const t0 = new Date(2026, 11, 28, 15, 0, 0).getTime(); // 本地时间构造，避免时区硬编码

const s1 = maybeSnapshotStore(good, sdir, { version: '5.2.1', nowMs: t0, keep: 5, minIntervalMs: 86400000 });
ok(s1.taken && /^library-5\.2\.1-\d{8}-\d{6}\.json$/.test(path.basename(s1.file)), 'S1 首次快照文件名=版本+时间戳');
eq(JSON.parse(fs.readFileSync(s1.file, 'utf8')).favorites.length, 2, 'S2 快照内容为完整可解析库');

const s2 = maybeSnapshotStore(good, sdir, { version: '5.2.1', nowMs: t0 + 3600000, keep: 5, minIntervalMs: 86400000 });
eq(s2.taken, false, 'S3 24h 内同版本不重复快照');
eq(s2.reason, 'fresh', 'S4 跳过原因 fresh');

const s3 = maybeSnapshotStore(good, sdir, { version: '5.2.2', nowMs: t0 + 3600000, keep: 5 });
ok(s3.taken && /^library-5\.2\.2-/.test(path.basename(s3.file)), 'S5 版本变化立即拍升级后快照');

const s4 = maybeSnapshotStore(good, sdir, { version: '5.2.2', nowMs: t0 + 40 * 3600000, keep: 5, minIntervalMs: 86400000 });
ok(s4.taken, 'S6 距最新快照超过 24h 再次快照');
eq(fs.readdirSync(sdir).filter((n) => /^library-.*\.json$/.test(n)).length, 3, 'S7 快照目录共 3 份（未触发 keep=5 轮转）');

const bad2 = path.join(root, 'bad-library.json');
fs.writeFileSync(bad2, 'not-json', 'utf8');
const sBad = maybeSnapshotStore(bad2, path.join(root, 'snap-bad'), { version: '5.2.1', nowMs: t0 });
eq(sBad.taken, false, 'S8 坏 JSON 拒绝快照（taken=false）');
eq(sBad.reason, 'invalid-json', 'S9 原因 invalid-json');

const sdir2 = path.join(root, 'snap2');
for (let i = 0; i < 4; i++) {
  maybeSnapshotStore(good, sdir2, { version: '5.2.1', nowMs: t0 + i * 2000, minIntervalMs: 0, keep: 2 });
}
eq(fs.readdirSync(sdir2).filter((n) => /^library-.*\.json$/.test(n)).length, 2, 'S10 间隔为 0 时逐次拍摄并轮转保留 2 份');

/* ---------------- 路径边界（删除只发生在目录内） ---------------- */
console.log('safety boundaries:');
const outside = path.join(root, 'outside.json');
fs.writeFileSync(outside, 'keep-me', 'utf8');
quarantineCorruptStore(store, 'x', { dir: qdir, keep: 1 }); // qdir 轮转不得影响 root
ok(fs.existsSync(outside) && fs.readFileSync(outside, 'utf8') === 'keep-me', 'B1 轮转删除不越出目标目录');

fs.rmSync(root, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
