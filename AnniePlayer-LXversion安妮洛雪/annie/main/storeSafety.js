'use strict';
/* V5.2.2 P0：library.json 存储安全闭环（纯 Node 模块，AGENTS.md 规范 12）
 *
 * 两个能力：
 *  1) quarantineCorruptStore —— loadStore 解析失败时隔离原件副本（幂等 + 轮转），
 *     防止「解析失败 → 内存空库 → flush 原子覆盖」把损坏现场和收藏/歌单一起抹掉。
 *  2) maybeSnapshotStore —— 启动/版本升级后对「合法」library.json 做原子快照，
 *     按版本变化或时间间隔触发，目录内按份数轮转，给用户/诊断包保留回滚点。
 *
 * 设计约束：
 *  - 只依赖 fs/path，禁止顶层 require('electron')，可直接被 scripts/store-safety-test.js 与 CI 引用；
 *  - 快照只复制「JSON 合法且为对象」的库，坏文件绝不进快照目录（坏文件走隔离区）；
 *  - 所有删除只允许发生在显式传入的目录内，且文件名匹配固定前缀正则，不碰目录外任何路径。
 */

const fs = require('fs');
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;

function pad2(n) { return String(n).padStart(2, '0'); }

/** 本地时间紧凑戳：yyyyMMdd-HHmmss（与 parseStamp 互为往返）。 */
function compactTs(d) {
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
    '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

/** 从快照文件名末尾解析时间戳；解析失败回退文件 mtime。 */
function snapshotTime(name, st) {
  const m = /(\d{8})-(\d{6})\.json$/.exec(name);
  if (m) {
    const s = m[1] + m[2];
    const t = new Date(
      +s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8),
      +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)
    ).getTime();
    if (Number.isFinite(t)) return t;
  }
  return st ? st.mtimeMs : 0;
}

/** 从快照文件名解析 app 版本：library-<version>-<yyyyMMdd-HHmmss>.json。 */
function snapshotVersion(name) {
  const m = /^library-(.+)-\d{8}-\d{6}\.json$/.exec(name);
  return m ? m[1] : '';
}

function safeStat(file) {
  try { return fs.statSync(file); } catch { return null; }
}

/**
 * 按 mtime 降序轮转删除目录中匹配 regex 的多余文件（保留最新 keep 个）。
 * 隔离 JSON 被删时连带删除同名 .reason.txt。返回被删文件名列表。
 */
function rotateMatching(dir, regex, keep) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const items = names
    .filter((n) => regex.test(n))
    .map((n) => {
      const file = path.join(dir, n);
      const st = safeStat(file);
      return st ? { name: n, file, mtimeMs: st.mtimeMs } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const removed = [];
  for (const it of items.slice(Math.max(0, keep))) {
    try { fs.unlinkSync(it.file); removed.push(it.name); } catch { /* 单个删除失败不阻断轮转 */ }
    if (/\.json$/.test(it.name)) {
      const reason = path.join(dir, it.name.replace(/\.json$/, '.reason.txt'));
      try { if (fs.existsSync(reason)) fs.unlinkSync(reason); } catch { /* ignore */ }
    }
  }
  return removed;
}

/**
 * 隔离损坏的 library.json。
 * 目标名含原文件 mtimeMs+size，同一损坏文件重复启动时幂等（不产生多份）。
 * @returns {{ok:boolean,file?:string,duplicated?:boolean,removed?:string[],skipped?:string}}
 */
function quarantineCorruptStore(storePath, reason, opts) {
  opts = opts || {};
  const keep = Number.isInteger(opts.keep) && opts.keep > 0 ? opts.keep : 3;
  if (!storePath || !fs.existsSync(storePath)) return { ok: false, skipped: 'missing' };
  const st = safeStat(storePath);
  if (!st || !st.isFile()) return { ok: false, skipped: 'not-file' };

  const dir = opts.dir || path.join(path.dirname(storePath), 'store-quarantine');
  fs.mkdirSync(dir, { recursive: true });

  const base = 'library.corrupt-' + Math.round(st.mtimeMs) + '-' + st.size;
  const jsonName = base + '.json';
  const jsonDst = path.join(dir, jsonName);
  const duplicated = fs.existsSync(jsonDst);
  if (!duplicated) {
    fs.copyFileSync(storePath, jsonDst); // 复制而非移动：原文件保留到首次成功 flush，现场最大化
    try {
      fs.writeFileSync(path.join(dir, base + '.reason.txt'), String(reason || 'unknown parse error') + '\n', 'utf8');
    } catch { /* 原因文本写失败不影响隔离主产物 */ }
  }
  const removed = rotateMatching(dir, /^library\.corrupt-.*\.json$/, keep);
  return { ok: true, file: jsonDst, duplicated, removed };
}

/** 严格校验：文件存在、是对象 JSON（数组/原始值视为非法库结构）。 */
function isValidJsonStore(storePath) {
  try {
    const v = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return !!(v && typeof v === 'object' && !Array.isArray(v));
  } catch { return false; }
}

/**
 * 启动/升级前快照。
 * 触发：无快照 / 最新快照版本 != 当前 version / 距最新快照达到 minIntervalMs（默认 24h）。
 * @returns {{taken:boolean,reason?:string,file?:string,removed?:string[]}}
 */
function maybeSnapshotStore(storePath, backupDir, opts) {
  opts = opts || {};
  const keep = Number.isInteger(opts.keep) && opts.keep > 0 ? opts.keep : 5;
  const minIntervalMs = Number.isFinite(opts.minIntervalMs) ? opts.minIntervalMs : DAY_MS;
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const version = String(opts.version || '0');

  if (!storePath || !fs.existsSync(storePath)) return { taken: false, reason: 'missing' };
  const st = safeStat(storePath);
  if (!st || !st.isFile()) return { taken: false, reason: 'not-file' };
  if (!isValidJsonStore(storePath)) return { taken: false, reason: 'invalid-json' };

  fs.mkdirSync(backupDir, { recursive: true });
  let names = [];
  try { names = fs.readdirSync(backupDir).filter((n) => /^library-.*\.json$/.test(n)); } catch { names = []; }
  const snaps = names
    .map((n) => {
      const file = path.join(backupDir, n);
      const s = safeStat(file);
      return s ? { name: n, file, t: snapshotTime(n, s), version: snapshotVersion(n) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.t - a.t);
  const latest = snaps[0] || null;

  if (latest && latest.version === version && nowMs - latest.t < minIntervalMs) {
    return { taken: false, reason: 'fresh', file: latest.file };
  }

  const dst = path.join(backupDir, 'library-' + version + '-' + compactTs(new Date(nowMs)) + '.json');
  const tmp = dst + '.tmp-' + process.pid;
  fs.copyFileSync(storePath, tmp);
  fs.renameSync(tmp, dst); // 原子替换，避免半截快照
  const removed = rotateMatching(backupDir, /^library-.*\.json$/, keep);
  return { taken: true, file: dst, removed };
}

/* ---------------- P1-3 快照列表与恢复（纯磁盘层；内存 _storeMem 替换由 main.js 调用方负责） ---------------- */

/** 快照文件名白名单校验：拒绝一切路径分隔符与 ../ 穿越。 */
function isValidSnapshotName(name) {
  if (typeof name !== 'string' || name.length > 160 || name !== path.basename(name)) return false;
  return /^library-[A-Za-z0-9._-]+-\d{8}-\d{6}\.json$/.test(name);
}

function resolveSafeSnapshotFile(backupDir, name) {
  if (!isValidSnapshotName(name)) throw new Error('非法快照文件名');
  const dir = path.resolve(String(backupDir || ''));
  const full = path.resolve(dir, name);
  if (path.dirname(full) !== dir) throw new Error('快照路径越界');
  return full;
}

/** 列出普通自动/手动快照（不含 pre-restore- 保护副本），按快照时间倒序，最多返回前 20 个。 */
function listStoreSnapshots(backupDir, limit = 20) {
  let names = [];
  try { names = fs.readdirSync(backupDir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!isValidSnapshotName(n)) continue;
    const st = safeStat(path.join(backupDir, n));
    if (!st || !st.isFile()) continue;
    out.push({ name: n, version: snapshotVersion(n), timeMs: snapshotTime(n, st), sizeBytes: st.size, mtimeMs: Math.round(st.mtimeMs) });
  }
  return out.sort((a, b) => b.timeMs - a.timeMs).slice(0, Math.max(1, limit));
}

/** 强制立即备份当前库（同一秒内连点也不覆盖上一张快照；坏库拒拍）。 */
function forceSnapshotStore(storePath, backupDir, opts = {}) {
  let nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const version = String(opts.version || '0');
  for (let i = 0; i < 60; i++) {
    const candidate = path.join(backupDir, 'library-' + version + '-' + compactTs(new Date(nowMs)) + '.json');
    if (!fs.existsSync(candidate)) break;
    nowMs += 1000;
  }
  return maybeSnapshotStore(storePath, backupDir, { version, minIntervalMs: 0, nowMs, keep: opts.keep });
}

/**
 * 从快照恢复 library.json（磁盘层）：
 * 1) 校验文件名与快照内容合法性（非法直接抛错，不碰任何现有文件）；
 * 2) 若当前库合法，先原子复制为 backupDir/pre-restore-<时间戳>.json（前缀不匹配普通快照正则，不占 5 份名额），保护副本单独保留 3 份；
 * 3) 原子写回快照内容到 storePath。
 * 注意：调用方（main.js）必须随后同步替换内存 _storeMem 并清零 _storeDirty，再重启，防止旧内存 flush 覆盖。
 */
function restoreStoreSnapshot(storePath, backupDir, name, opts = {}) {
  const full = resolveSafeSnapshotFile(backupDir, name);
  if (!fs.existsSync(full)) throw new Error('快照文件不存在');
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(full, 'utf8')); }
  catch (e) { throw new Error('快照文件损坏，无法解析：' + (e && e.message)); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('快照格式非法（非对象）');

  fs.mkdirSync(backupDir, { recursive: true });
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const keepPreRestore = Number.isInteger(opts.keepPreRestore) && opts.keepPreRestore > 0 ? opts.keepPreRestore : 3;

  let preRestoreName = null;
  if (fs.existsSync(storePath) && isValidJsonStore(storePath)) {
    let ts = nowMs;
    for (let i = 0; i < 60; i++) {
      preRestoreName = 'pre-restore-' + compactTs(new Date(ts)) + '.json';
      if (!fs.existsSync(path.join(backupDir, preRestoreName))) break;
      ts += 1000;
    }
    const preDst = path.join(backupDir, preRestoreName);
    const preTmp = preDst + '.tmp-' + process.pid;
    fs.copyFileSync(storePath, preTmp);
    fs.renameSync(preTmp, preDst);
    rotateMatching(backupDir, /^pre-restore-.*\.json$/, keepPreRestore);
  }

  const tmp = storePath + '.restore-tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(parsed), 'utf8');
  fs.renameSync(tmp, storePath);

  return {
    ok: true,
    store: parsed,
    restoredFrom: name,
    preRestoreName,
    restoredStats: {
      tracks: Array.isArray(parsed.tracks) ? parsed.tracks.length : 0,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.length : 0,
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists.length : 0
    }
  };
}

module.exports = {
  DAY_MS,
  compactTs,
  snapshotTime,
  snapshotVersion,
  rotateMatching,
  quarantineCorruptStore,
  maybeSnapshotStore,
  isValidSnapshotName,
  listStoreSnapshots,
  forceSnapshotStore,
  restoreStoreSnapshot,
};
