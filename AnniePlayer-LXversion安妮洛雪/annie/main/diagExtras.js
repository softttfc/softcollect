'use strict';
/* P1-1 诊断包 2.0 扩展逻辑（纯 Node 模块，AGENTS.md 规范 12）
 * 只依赖 fs/path，不顶层 require('electron')，可被 scripts/p1-diag-snapshot-test.js 纯 Node 单测。
 *
 * 目标：在不改动诊断包原有文件结构的前提下，追加一个 diag-events.json，提供：
 *  - 自动更新链路事件与错误（updateEvents 由 main.js 环形缓冲提供）
 *  - 流媒体/在线音源取址失败计数与最近失败原因（脱敏，不带 ekey/token/签名 URL 参数）
 *  - 存储安全现场摘要（快照清单、隔离清单与失败原因文本；隔离 JSON 原件含曲库内容，永不打包）
 */

const fs = require('fs');
const path = require('path');

function createRing(limit = 50) {
  const cap = Number.isInteger(limit) && limit > 0 ? limit : 50;
  const items = [];
  return {
    push(item) { items.push(item); if (items.length > cap) items.splice(0, items.length - cap); },
    list() { return items.slice(); },
    size() { return items.length; }
  };
}

/** URL 只保留 origin + pathname（彻底去掉 query/hash，避免 ekey/token/签名泄露），限长 200。 */
function sanitizeUrl(u) {
  const s = String(u == null ? '' : u).trim();
  if (!s) return '';
  try {
    const url = new URL(s);
    return (url.origin + url.pathname).slice(0, 200);
  } catch {
    return s.split(/[?#]/)[0].slice(0, 200);
  }
}

/** 文本脱敏：内嵌 URL 去 query/hash，敏感键值打码，整体截断。 */
function sanitizeText(s, maxLen = 400) {
  let t = String(s == null ? '' : (s && (s.stack || s.message) || s));
  t = t.replace(/https?:\/\/[^\s"'<>）)]+/gi, (m) => sanitizeUrl(m));
  // 键值参数形式 token=xxx / ekey: xxx（键名带边界，避免误伤 monkey/keyname 等普通词）
  t = t.replace(/((?:^|[\s?&=,;:]|['"])(?:ekey|token|sign|signature|auth|password)\s*[=:]\s*)[^\s,;&)"']+/gi, '$1[redacted]');
  return t.slice(0, maxLen);
}

/** 只读判断取址结果是否成功（不改写结果对象）。成功为 { ok:true, reason:'' }。 */
function inspectResolveResult(result) {
  if (!result || typeof result !== 'object') return { ok: false, reason: 'empty-result' };
  if (result.playable === false) {
    return { ok: false, reason: sanitizeText(result.error || result.reason || 'playable=false', 200) };
  }
  if (typeof result.url === 'string' && result.url.trim()) return { ok: true, reason: '' };
  return { ok: false, reason: sanitizeText(result.error || result.message || 'empty-url', 200) };
}

function readDirSummary(dir, filterFn, withReason) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!filterFn(n)) continue;
    const full = path.join(dir, n);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      const item = { name: n, sizeBytes: st.size, mtimeMs: Math.round(st.mtimeMs) };
      if (withReason) {
        try {
          const rf = full.replace(/\.json$/, '.reason.txt');
          if (fs.existsSync(rf)) item.reason = String(fs.readFileSync(rf, 'utf8')).slice(0, 300);
        } catch { }
      }
      out.push(item);
    } catch { }
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 10);
}

/** 存储安全摘要：快照与隔离文件清单 + 隔离原因文本（不含隔离 JSON 正文，保护曲库隐私）。 */
function buildStoreSafetySummary(userDataDir) {
  return {
    snapshots: readDirSummary(path.join(userDataDir, 'store-backups'), (n) => /^library-.*\.json$/.test(n), false),
    quarantine: readDirSummary(path.join(userDataDir, 'store-quarantine'), (n) => /^library\.corrupt-.*\.json$/.test(n), true)
  };
}

/** 生成诊断包新增 zip 条目（仅追加 diag-events.json，原有 9 个条目保持不动）。 */
function buildDiagEventsEntry({ updateEvents = [], streamFails = [], streamCounts = { ok: 0, fail: 0 }, storeSummary = { snapshots: [], quarantine: [] } } = {}) {
  const payload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    note: '隔离原件保留在用户本机 store-quarantine 目录（含曲库数据，诊断包不打包其正文）；URL 已去除 query/hash。',
    updater: { count: updateEvents.length, events: updateEvents },
    streamResolve: { counts: streamCounts, recentFailures: streamFails },
    storeSafety: storeSummary
  };
  return { name: 'diag-events.json', content: JSON.stringify(payload, null, 2) };
}

module.exports = {
  createRing,
  sanitizeUrl,
  sanitizeText,
  inspectResolveResult,
  buildStoreSafetySummary,
  buildDiagEventsEntry
};
