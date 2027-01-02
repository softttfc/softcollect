'use strict';
/* 外观分享包（.annietheme）纯函数白名单校验 + IPC 注册工厂。
 * 纪律：顶层只允许 require 内置模块与纯数据模块，禁止 require('electron')（CI 无 npm ci 直接跑纯 Node 测试）。 */
const fs = require('fs');
const { COLOR_PRESETS } = require('./lyrics-v2-presets.cjs');

const PACK_KIND = 'annie-theme';
const PACK_VERSION = 1;
const MAX_PACK_BYTES = 256 * 1024; // 256KB 硬上限：纯参数包正常 < 20KB，绝不内嵌图片

const PALETTES = ['gold', 'aurora', 'jade', 'day'];
const ACCENT_KEYS = ['default', 'coral', 'sunset', 'gold', 'jade', 'azure', 'violet', 'custom'];
const VIZ_COLORS = ['cover', 'coverMulti', 'rainbow', 'heat', 'accent'];
const IMM_MODES = ['classic', 'vinyl'];
const GRADIENT_MODES = ['line', 'word', 'solid'];
const PRESET_IDS = new Set(COLOR_PRESETS.map((p) => p.id).concat(['annie-legacy']));

function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function isHex6(v) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v); }
function hexLower(v) { return isHex6(v) ? v.toLowerCase() : undefined; }
function numIn(v, lo, hi) {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(lo, Math.min(hi, n));
}
function boolVal(v) { return typeof v === 'boolean' ? v : undefined; }
function enumVal(list) { return (v) => (typeof v === 'string' && list.includes(v) ? v : undefined); }
function cleanName(v) {
  const s = String(v == null ? '' : v).replace(/[\r\n\t\u0000-\u001f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return s || '我的外观';
}

/** 由主色派生亮副色（混白提亮，ratio 默认 0.24），输出 #rrggbb。 */
function deriveAccent2(hex, ratio = 0.24) {
  const base = isHex6(hex) ? hex.slice(1) : 'fa2d55';
  const r = ratio == null || !Number.isFinite(Number(ratio)) ? 0.24 : Math.max(0, Math.min(1, Number(ratio)));
  const n = parseInt(base, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (255 - c) * r));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

/** 只按固定白名单 key 提取，天然免疫 __proto__ 污染与未知键注入。 */
function pickSchema(src, schema) {
  const out = {};
  if (!isObj(src)) return out;
  for (const k of Object.keys(schema)) {
    const val = schema[k](src[k]);
    if (val !== undefined) out[k] = val;
  }
  return out;
}

const UI_SCHEMA = {
  palette: enumVal(PALETTES),
  accent: enumVal(ACCENT_KEYS),
  accentCustom: hexLower,
  amViz: boolVal,
  amVizColor: enumVal(VIZ_COLORS),
  amImmMode: enumVal(IMM_MODES),
  lyricScale: (v) => numIn(v, 0.5, 2),
  lyricGlow: boolVal,
  lyricGlowStrength: (v) => numIn(v, 0, 1),
};

const VINYL_SCHEMA = {
  cover: (v) => numIn(v, 50, 90),
  scale: (v) => numIn(v, 0.55, 1.6),
  op: (v) => numIn(v, 0.25, 1),
  speed: (v) => numIn(v, 4, 60),
  pos: enumVal(['center', 'corner']),
  hole: enumVal(['1', '0']),
};

const AM_LYRIC_SCHEMA = {
  scale: (v) => numIn(v, 0.7, 1.6),
  lineHeight: (v) => numIn(v, 1.2, 2.2),
  wordLimit: (v) => { const n = numIn(v, 0, 12); return n === undefined ? undefined : Math.round(n); },
  immScale: (v) => numIn(v, 0.7, 1.6),
  immLineHeight: (v) => numIn(v, 1.2, 2.2),
  immWordLimit: (v) => { const n = numIn(v, 0, 12); return n === undefined ? undefined : Math.round(n); },
};

// 字体名允许 ASCII 字母数字 + 空格 + 引号 + 逗号 + 点 + 连字符 + CJK 统一表意文字，其余符号一律拒绝（禁 url()/分号/括号 CSS 注入）
function fontFamilyClean(v) {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (!s || s.length > 120) return undefined;
  if (/url|[{};()<>\\]/i.test(s)) return undefined;
  if (!/^[a-zA-Z0-9\s"',.\-_\u4e00-\u9fff]+$/.test(s)) return undefined;
  return s;
}

const V2_SCHEMA = {
  theme: (v) => (typeof v === 'string' && PRESET_IDS.has(v) ? v : undefined),
  unplayed: hexLower, sungStart: hexLower, sungMid: hexLower, sungEnd: hexLower,
  translation: hexLower, stroke: hexLower, shadow: hexLower, glowColor: hexLower,
  unplayedAlpha: (v) => numIn(v, 0, 1), translationAlpha: (v) => numIn(v, 0, 1),
  backgroundAlpha: (v) => numIn(v, 0, 0.85), textAlpha: (v) => numIn(v, 0.1, 1),
  strokeWidth: (v) => numIn(v, 0, 4), shadowBlur: (v) => numIn(v, 0, 20),
  letterSpacing: (v) => numIn(v, 0, 0.15), lineGap: (v) => numIn(v, 0, 24),
  fontSize: (v) => numIn(v, 16, 72), fontWeight: (v) => numIn(v, 300, 900),
  inlineScale: (v) => numIn(v, 0.4, 1),
  gradientMode: enumVal(GRADIENT_MODES),
  fontFamily: fontFamilyClean,
  glow: boolVal, showTranslation: boolVal, showRomaji: boolVal, swapLanguages: boolVal,
  inlineSecondary: boolVal, coverColor: boolVal,
};


function sanitizeUi(u) { return pickSchema(u, UI_SCHEMA); }
function sanitizeVinyl(v) { return pickSchema(v, VINYL_SCHEMA); } // 严格不含 tex / texHist（盘面图片 dataURL）
function sanitizeAmLyric(a) { return pickSchema(a, AM_LYRIC_SCHEMA); }
function sanitizeLyricsV2(s) { return pickSchema(s, V2_SCHEMA); }

/** 组装 .annietheme 对象（导出前与导入后都过同一套白名单清洗）。 */
function buildThemePack({ name, ui, vinyl, amLyric, lyricsV2 } = {}) {
  return {
    kind: PACK_KIND,
    version: PACK_VERSION,
    name: cleanName(name),
    exportedAt: new Date().toISOString(),
    ui: sanitizeUi(ui),
    vinyl: sanitizeVinyl(vinyl),
    amLyric: sanitizeAmLyric(amLyric),
    lyricsV2: sanitizeLyricsV2(lyricsV2),
  };
}

/** 解析并校验 .annietheme 文本（严格校验 kind/version/大小/至少一个有效外观字段）。 */
function parseThemePack(textOrObj) {
  let obj = textOrObj;
  if (typeof textOrObj === 'string') {
    if (Buffer.byteLength(textOrObj, 'utf8') > MAX_PACK_BYTES) return { ok: false, error: '文件过大（上限 256KB），可能不是纯外观包' };
    try { obj = JSON.parse(textOrObj); } catch { return { ok: false, error: '文件不是有效的 JSON，已拒绝导入' }; }
  } else if (isObj(textOrObj)) {
    try { if (Buffer.byteLength(JSON.stringify(textOrObj), 'utf8') > MAX_PACK_BYTES) return { ok: false, error: '文件过大（上限 256KB），可能不是纯外观包' }; } catch { return { ok: false, error: '内容无法序列化' }; }
  }
  if (!isObj(obj)) return { ok: false, error: '外观包格式不正确（顶层不是对象）' };
  if (obj.kind !== PACK_KIND) return { ok: false, error: '这不是安妮外观包（缺少 annie-theme 标识）' };
  if (obj.version !== PACK_VERSION) return { ok: false, error: '不支持的外观包版本：' + String(obj.version) };
  const pack = {
    kind: PACK_KIND, version: PACK_VERSION, name: cleanName(obj.name),
    ui: sanitizeUi(obj.ui), vinyl: sanitizeVinyl(obj.vinyl), amLyric: sanitizeAmLyric(obj.amLyric), lyricsV2: sanitizeLyricsV2(obj.lyricsV2)
  };
  const total = Object.keys(pack.ui).length + Object.keys(pack.vinyl).length + Object.keys(pack.amLyric).length + Object.keys(pack.lyricsV2).length;
  if (!total) return { ok: false, error: '外观包内没有可识别的有效外观字段' };
  return { ok: true, pack };
}

function atomicWriteText(filePath, text) {
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, filePath);
}

/** 注册导出/导入 IPC（依赖注入 ipcMain/dialog/lyricsV2，便于纯 Node 假 IPC 测试）。 */
function registerThemePackIpc({ ipcMain, dialog, getMainWindow, lyricsV2 }) {
  ipcMain.handle('themePack:export', async (_e, localPayload) => {
    try {
      const lp = isObj(localPayload) ? localPayload : {};
      const v2Settings = lyricsV2 && typeof lyricsV2.getState === 'function' ? (lyricsV2.getState().settings || {}) : {};
      const pack = buildThemePack({ name: lp.name, ui: lp.ui, vinyl: lp.vinyl, amLyric: lp.amLyric, lyricsV2: v2Settings });
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      const opts = {
        title: '导出外观分享包',
        defaultPath: pack.name + '.annietheme',
        filters: [{ name: '安妮外观包 (.annietheme)', extensions: ['annietheme'] }, { name: 'JSON 文件', extensions: ['json'] }]
      };
      const res = await (win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts));
      if (!res || res.canceled || !res.filePath) return { ok: false, canceled: true };
      atomicWriteText(res.filePath, JSON.stringify(pack, null, 2));
      return { ok: true, path: res.filePath, name: pack.name };
    } catch (err) {
      return { ok: false, error: '导出失败：' + String((err && err.message) || err) };
    }
  });

  ipcMain.handle('themePack:import', async () => {
    try {
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      const opts = { title: '导入外观分享包', properties: ['openFile'], filters: [{ name: '安妮外观包', extensions: ['annietheme', 'json'] }] };
      const res = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts));
      if (!res || res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
      const filePath = res.filePaths[0];
      const st = fs.statSync(filePath);
      if (st.size > MAX_PACK_BYTES) return { ok: false, error: '文件过大（上限 256KB），已拒绝读取' };
      const parsed = parseThemePack(fs.readFileSync(filePath, 'utf8'));
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const pack = parsed.pack;
      let appliedV2Keys = 0;
      if (lyricsV2 && typeof lyricsV2.handleControl === 'function' && Object.keys(pack.lyricsV2).length) {
        lyricsV2.handleControl('set-settings', { patch: pack.lyricsV2 });
        appliedV2Keys = Object.keys(pack.lyricsV2).length;
      }
      return { ok: true, pack, name: pack.name, appliedV2Keys, path: filePath };
    } catch (err) {
      return { ok: false, error: '导入失败：' + String((err && err.message) || err) };
    }
  });
}

module.exports = {
  PACK_KIND, PACK_VERSION, MAX_PACK_BYTES,
  isHex6, deriveAccent2, buildThemePack, parseThemePack,
  sanitizeUi, sanitizeVinyl, sanitizeAmLyric, sanitizeLyricsV2,
  registerThemePackIpc
};
