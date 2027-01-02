'use strict';
/* Annie Lyric V2 integration module.
 * Owns the single transparent lyric BrowserWindow, mirrors the harness-v2
 * window manager (lock/pass-through, top control bar hit-testing, manual
 * edge resize, content-hug fit, A± window scaling, hide => destroy),
 * and loads the unchanged variant-b-v2 renderer.
 * Data source: Annie main renderer pushes dlyrics:line payloads (see proUi.js). */
const fs = require('fs');
const path = require('path');
const { INITIAL_FONT_SIZE, INITIAL_WINDOW_WIDTH, INITIAL_WINDOW_HEIGHT } = require('./lyrics-v2-size.cjs');
const { COLOR_PRESETS, applyPreset, DEFAULT_V2_SETTINGS } = require('./lyrics-v2-presets.cjs');
const { detectInstrumental } = require('./lyrics-v2-detect.cjs');
const { recoverBounds, recordOf } = require('./lyrics-v2-display.cjs');

const FONT_MIN = 16, FONT_MAX = 72, MIN_WINDOW_W = 160, MIN_WINDOW_H = 66, TOP_BAR_H = 44, MIN_FIT_H = 28;
const MODES = ['classic', 'multi', 'single'];
// 源码内版本常量：不依赖构建期写入的 version.json，保证上游 npm run dist / release.yml 打包后版本号准确。
const LYRICS_V2_VERSION = '0.1.32';

function readVersion() {
  return LYRICS_V2_VERSION;
}

module.exports = function createLyricsV2({ app, BrowserWindow, ipcMain, screen }) {
  const VERSION = readVersion();
  const statePath = () => path.join(app.getPath('userData'), 'lyrics-v2-state.json');
  const crashPath = () => path.join(app.getPath('userData'), 'lyrics-v2-crash.log');
  const now = () => performance.now();
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const clampFadeOpacity = (value, fallback) => { const n = Number(value); return Number.isFinite(n) ? clamp(n, 0, 1) : fallback; };
  const normalizeInlineScale = (value) => { const n = Number(value); return (value != null && value !== '' && Number.isFinite(n)) ? clamp(n, 0.4, 1) : (Number(DEFAULT_V2_SETTINGS.inlineScale) || 0.62); };

  const state = {
    enabled: false, locked: false, alwaysOnTop: true, mode: 'classic',
    visible: false, revision: 0, basePos: 0, baseAt: now(), playing: false, rate: 1,
    boundsByMode: {}, displayByMode: {}, restoredBounds: false, track: null, loading: false, loadingTimer: null,
    settings: { ...DEFAULT_V2_SETTINGS, theme: 'annie-legacy', preset: 'annie-legacy', fontSize: INITIAL_FONT_SIZE, frameCap: 60, backgroundAlpha: 0, screenProtection: false, status: 'no-lyrics' }
  };
  let win = null, drag = null, hoverWatch = null, cursorWatch = null, windowScaleAnchor = null, saveTimer = null, statusTimer = null, quitting = false;
  // v0.1.28: logical (requested) window width. Re-feeding win.getBounds().width into setBounds on Windows at 125% DPI
  // grows the window by ~1px per call (DWM frame rounding), so width changes always go through this single value.
  let winWidth = 0;
  let watchedMain = null, autoHiddenFullscreen = false, restoreEnabled = false;
  function watchMainWindow() {
    try {
      const mw = mainWindowGetter && mainWindowGetter();
      if (!mw || mw.isDestroyed() || mw === watchedMain) return;
      watchedMain = mw;
      mw.on('enter-full-screen', () => { if (state.settings.fullscreenHide !== false && state.enabled) { autoHiddenFullscreen = true; hideModule(); } });
      mw.on('leave-full-screen', () => { if (autoHiddenFullscreen) { autoHiddenFullscreen = false; showModule(); } });
    } catch { }
  }

  function crashLog(kind, detail) {
    try {
      const f = crashPath();
      fs.mkdirSync(path.dirname(f), { recursive: true });
      // 限长保护：超过 1MB 截断重写，防止反复崩溃无限膨胀
      try { if (fs.existsSync(f) && fs.statSync(f).size > 1024 * 1024) fs.writeFileSync(f, '', 'utf8'); } catch { }
      fs.appendFileSync(f, JSON.stringify({ at: new Date().toISOString(), kind, detail, version: VERSION }) + '\n');
    } catch { }
  }
  function loadSaved() {
    try {
      const raw = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
      if (!raw || typeof raw !== 'object') return;
      restoreEnabled = raw.enabled === true;
      state.locked = !!raw.locked; state.alwaysOnTop = raw.alwaysOnTop !== false;
      state.mode = MODES.includes(raw.mode) ? raw.mode : 'classic';
      state.boundsByMode = raw.boundsByMode || {};
      state.displayByMode = raw.displayByMode && typeof raw.displayByMode === 'object' ? raw.displayByMode : {};
      if (raw.settings && typeof raw.settings === 'object') {
        state.settings = { ...state.settings, ...raw.settings };
        // v0.1.21: preset translations now follow the highlight (sungStart) colour. Migrate saved preset state only
        // when the translation colour was never customised (still equals that preset's old grey translation value).
        const th = raw.settings.theme || raw.settings.preset;
        const p = COLOR_PRESETS.find((x) => x.id === th);
        if (th && th !== 'annie-legacy' && p && raw.settings.translation === p.translation) { state.settings.translation = p.sungStart; state.settings.translationAlpha = 0.9; }
        state.settings.hoverOpacity = clampFadeOpacity(state.settings.hoverOpacity, DEFAULT_V2_SETTINGS.hoverOpacity);
        state.settings.pauseOpacity = clampFadeOpacity(state.settings.pauseOpacity, DEFAULT_V2_SETTINGS.pauseOpacity);
        state.settings.inlineSecondary = !!state.settings.inlineSecondary;
        state.settings.inlineScale = normalizeInlineScale(state.settings.inlineScale);
      }
    } catch { }
  }
  function persistNow() {
    try {
      if (win && !win.isDestroyed()) state.boundsByMode[state.mode] = win.getBounds();
      fs.mkdirSync(path.dirname(statePath()), { recursive: true });
      const tmp = statePath() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({
        version: VERSION, enabled: state.enabled, locked: state.locked, alwaysOnTop: state.alwaysOnTop, mode: state.mode,
        boundsByMode: state.boundsByMode, displayByMode: state.displayByMode, settings: state.settings
      }, null, 2));
      fs.renameSync(tmp, statePath());
    } catch (e) { console.error('[lyrics-v2] persist', e); }
  }
  function persistDebounced() { clearTimeout(saveTimer); saveTimer = setTimeout(persistNow, 220); }

  function effectiveStatus() {
    if (!state.track) return 'no-lyrics';
    if (!state.track.lrc) return state.loading ? 'loading' : 'no-lyrics';
    return detectInstrumental(state.track) ? 'instrumental' : 'ready';
  }
  function effectiveSettings() { return { ...state.settings, fontSize: state.settings.fontSize || INITIAL_FONT_SIZE, status: effectiveStatus() }; }
  function positionAt(t = now()) { return state.playing ? state.basePos + (t - state.baseAt) * state.rate : state.basePos; }
  function makeSnapshot(reason = 'state') {
    return {
      type: 'snapshot', revision: ++state.revision, reason, version: VERSION,
      track: state.track, position: positionAt(), playing: state.playing, rate: state.rate, offsetMs: 0,
      mode: state.mode, locked: state.locked, visible: state.visible, enabled: state.enabled,
      alwaysOnTop: state.alwaysOnTop, restoredBounds: state.restoredBounds, settings: effectiveSettings()
    };
  }
  function sendLyric(payload) { try { if (win && !win.isDestroyed()) win.webContents.send('lyric:event', payload); } catch { } }
  function sendToMain(channel, payload) { try { const mw = mainWindowGetter && mainWindowGetter(); if (mw && !mw.isDestroyed()) mw.webContents.send(channel, payload); } catch { } }
  let mainWindowGetter = null;

  function clampBounds(b) {
    const d = screen.getDisplayMatching({ ...b, width: Math.max(1, b.width), height: Math.max(1, b.height) }).workArea;
    const kw = Math.min(b.width, d.width), kh = Math.min(b.height, d.height);
    return { x: Math.round(Math.min(d.x + d.width - kw, Math.max(d.x, b.x))), y: Math.round(Math.min(d.y + d.height - kh, Math.max(d.y, b.y))), width: Math.round(kw), height: Math.round(kh) };
  }
  /* ---------- multi-display placement (v0.1.27) ---------- */
  function screenDisplays() {
    try { const list = typeof screen.getAllDisplays === 'function' ? screen.getAllDisplays() : null; if (Array.isArray(list) && list.length) return list; } catch { }
    try { const p = screen.getPrimaryDisplay(); return p ? [p] : []; } catch { return []; }
  }
  function primaryDisplayId() { try { const p = screen.getPrimaryDisplay(); return p && p.id != null ? String(p.id) : ''; } catch { return ''; } }
  /** Remember which display the window is on (id + work area) together with its bounds for the mode. */
  function rememberWindowPlacement() {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds(); let d = null;
    try { d = screen.getDisplayMatching(b); } catch { }
    state.boundsByMode[state.mode] = { ...b, width: winWidth > 0 ? winWidth : b.width };
    const rec = recordOf(d); if (rec) state.displayByMode[state.mode] = rec;
  }
  /** Display topology changed (monitor unplugged/added/resolution or DPI changed): keep the window reachable. */
  function recoverWindowOnDisplayChange() {
    if (!win || win.isDestroyed()) return;
    const current = win.getBounds();
    const placement = recoverBounds({ displays: screenDisplays(), bounds: current, record: state.displayByMode[state.mode] || null, primaryId: primaryDisplayId() });
    if (!placement) return;
    state.displayByMode[state.mode] = { id: placement.displayId, workArea: placement.workArea };
    if (!placement.changed) { persistDebounced(); return; }
    stopDrag();
    state.boundsByMode[state.mode] = { ...placement.bounds };
    windowScaleAnchor = null;
    winWidth = placement.bounds.width;
    win.setBounds(placement.bounds);
    persistDebounced();
    // Same event the renderer already handles for window-fit: re-runs its layout refit, no new interaction.
    sendLyric({ type: 'window-fit', bounds: win.getBounds() });
  }

  function stopDrag() {
    windowScaleAnchor = null;
    if (!drag) return;
    const wasResize = drag.type === 'resize';
    clearInterval(drag.timer); drag = null;
    if (wasResize) sendLyric({ type: 'manual-resize', active: false });
  }
  function startDrag(type, edge) {
    if (!win || win.isDestroyed()) return; stopDrag();
    const start = screen.getCursorScreenPoint(), b = win.getBounds();
    if (type === 'resize') sendLyric({ type: 'manual-resize', active: true, edge: edge || '' });
    drag = { type, edge: edge || '', start, bounds: b, started: now(), lastX: null, lastY: null, timer: setInterval(() => {
      if (!win || win.isDestroyed()) return stopDrag();
      const cur = screen.getCursorScreenPoint(), dx = cur.x - drag.start.x, dy = cur.y - drag.start.y, b0 = drag.bounds;
      if (drag.type === 'move') {
        const x = Math.round(b0.x + dx), y = Math.round(b0.y + dy);
        if (x !== drag.lastX || y !== drag.lastY) { drag.lastX = x; drag.lastY = y; win.setBounds({ x, y, width: b0.width, height: b0.height }); }
      } else {
        const e = drag.edge; let x = b0.x, y = b0.y, width = b0.width, height = b0.height;
        if (e.includes('e')) width = b0.width + dx; if (e.includes('w')) { width = b0.width - dx; x = b0.x + dx; }
        if (e.includes('s')) height = b0.height + dy; if (e.includes('n')) { height = b0.height - dy; y = b0.y + dy; }
        if (width < MIN_WINDOW_W) { if (e.includes('w')) x = b0.x + b0.width - MIN_WINDOW_W; width = MIN_WINDOW_W; }
        if (height < MIN_WINDOW_H) { if (e.includes('n')) y = b0.y + b0.height - MIN_WINDOW_H; height = MIN_WINDOW_H; }
        winWidth = Math.round(width);
        win.setBounds({ x: Math.round(x), y: Math.round(y), width: winWidth, height: Math.round(height) });
      }
      if (now() - drag.started > 20000) stopDrag();
    }, 16) };
  }
  function growWindow(factor) {
    if (!win || win.isDestroyed()) return; factor = clamp(Number(factor) || 1, 1, 3);
    const b = win.getBounds(), d = screen.getDisplayMatching(b).workArea;
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const w = Math.min(d.width, Math.round(b.width * factor)), h = Math.min(d.height, Math.round(b.height * factor));
    let x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
    x = Math.min(d.x + d.width - w, Math.max(d.x, x)); y = Math.min(d.y + d.height - h, Math.max(d.y, y));
    winWidth = w;
    win.setBounds({ x, y, width: w, height: h });
    sendLyric({ type: 'window-grow', bounds: win.getBounds() }); persistDebounced();
  }
  function fitWindow(cw, ch) {
    if (!win || win.isDestroyed()) return;
    cw = Number(cw); ch = Number(ch);
    if (!Number.isFinite(cw) || !Number.isFinite(ch) || cw <= 0 || ch <= 0) return;
    const b = win.getBounds(), d = screen.getDisplayMatching(b).workArea;
    const width = Math.round(Math.max(MIN_WINDOW_W, Math.min(d.width, cw)));
    const height = Math.round(Math.max(MIN_WINDOW_H, Math.min(d.height, TOP_BAR_H + ch)));
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const x = Math.round(Math.min(d.x + d.width - width, Math.max(d.x, cx - width / 2)));
    const y = Math.round(Math.min(d.y + d.height - height, Math.max(d.y, cy - height / 2)));
    winWidth = width;
    win.setBounds({ x, y, width, height }); windowScaleAnchor = null; state.restoredBounds = true;
    sendLyric({ type: 'window-fit', bounds: win.getBounds() }); persistDebounced();
  }
  /* v0.1.28: tighten the window height around the painted lyric text (renderer measures, main only clamps and keeps the vertical centre). */
  function fitHeight(height) {
    if (!win || win.isDestroyed()) return;
    height = Number(height);
    if (!Number.isFinite(height) || height <= 0) return;
    const b = win.getBounds(), d = screen.getDisplayMatching(b).workArea;
    const next = Math.round(Math.max(MIN_FIT_H, Math.min(d.height, height)));
    if (Math.abs(next - b.height) <= 1) return; // 1px tolerance: Windows DPI rounding can make the achieved height differ by 1px
    const cy = b.y + b.height / 2;
    const y = Math.round(Math.min(d.y + d.height - next, Math.max(d.y, cy - next / 2)));
    win.setBounds({ x: b.x, y, width: winWidth > 0 ? winWidth : b.width, height: next });
    persistDebounced();
    sendLyric({ type: 'window-fit', bounds: win.getBounds() });
  }
  function scaleWindow(fromFont, toFont) {
    if (!win || win.isDestroyed()) return;
    fromFont = Number(fromFont); toFont = Number(toFont);
    if (!Number.isFinite(fromFont) || !Number.isFinite(toFont) || fromFont <= 0 || toFont <= 0) return;
    if (!windowScaleAnchor) windowScaleAnchor = { bounds: win.getBounds(), font: fromFont };
    const b = windowScaleAnchor.bounds, d = screen.getDisplayMatching(b).workArea;
    const factor = clamp(toFont / windowScaleAnchor.font, .1, 6);
    const width = Math.round(Math.max(MIN_WINDOW_W, Math.min(d.width, b.width * factor)));
    // v0.1.28: the window height hugs the text (no reserved 44px bar band), so it scales by the same factor as width/font.
    const height = Math.round(Math.max(MIN_FIT_H, Math.min(d.height, b.height * factor)));
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const x = Math.round(Math.min(d.x + d.width - width, Math.max(d.x, cx - width / 2)));
    const y = Math.round(Math.min(d.y + d.height - height, Math.max(d.y, cy - height / 2)));
    winWidth = width;
    win.setBounds({ x, y, width, height });
    sendLyric({ type: 'window-scaled', bounds: win.getBounds() }); persistDebounced();
  }
  function positionBottomCenter() {
    if (!win || win.isDestroyed()) return false;
    const b = win.getBounds(), d = screen.getDisplayMatching(b).workArea;
    const w = winWidth > 0 ? winWidth : b.width;
    const x = Math.round(d.x + (d.width - w) / 2), y = Math.round(d.y + d.height - b.height - 1);
    win.setBounds({ x: Math.max(d.x, Math.min(d.x + d.width - w, x)), y: Math.max(d.y, y), width: w, height: b.height });
    windowScaleAnchor = null; rememberWindowPlacement(); persistNow();
    sendLyric({ type: 'window-fit', bounds: win.getBounds() });
    return true;
  }
  function setHoverWatch(active) {
    if (!active) { if (hoverWatch) { clearInterval(hoverWatch); hoverWatch = null; } return; }
    if (hoverWatch) return;
    hoverWatch = setInterval(() => {
      if (!win || win.isDestroyed() || state.locked) { setHoverWatch(false); return; }
      const b = win.getBounds(), p = screen.getCursorScreenPoint();
      const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
      const inZone = inside && (p.y - b.y) <= b.height * 0.30 + 1.5;
      if (!inZone) { setHoverWatch(false); sendLyric({ type: 'hover-zone', active: false }); }
    }, 40);
  }
  /* v0.1.31: fallback for move-only forwarding on a click-through window. The renderer starts
   * this watch when a forwarded pointerenter arrives; it runs only while the physical cursor is
   * inside the lyric rectangle and stops as soon as it is outside. It never enables interaction
   * and is independent from the panel-only hoverWatch above. */
  function stopCursorWatch() { if (cursorWatch) { clearInterval(cursorWatch); cursorWatch = null; } }
  function sampleCursorHover(ensureWatch = false) {
    if (!win || win.isDestroyed() || !state.enabled || !state.visible) { stopCursorWatch(); return false; }
    const b = win.getBounds(), p = screen.getCursorScreenPoint();
    const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
    sendLyric({ type: 'cursor-inside', inside });
    if (!inside) { stopCursorWatch(); return false; }
    if (ensureWatch && !cursorWatch) {
      cursorWatch = setInterval(() => sampleCursorHover(false), 50);
      if (cursorWatch.unref) cursorWatch.unref();
    }
    return true;
  }
  function startCursorWatch() {
    if (cursorWatch || !win || win.isDestroyed() || !state.enabled || !state.visible) return;
    sampleCursorHover(true);
  }

  function setLocked(locked, { fromLyric = false } = {}) {
    if (fromLyric && !locked) return; // renderer has no unlock entry
    state.locked = !!locked; stopDrag(); if (state.locked) setHoverWatch(false);
    // v0.1.31: locked still forwards move-only events for hover fade; clicks keep passing through and interaction stays disabled.
    if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(true, { forward: true });
    startCursorWatch();
    sendLyric(makeSnapshot('lock'));
    sendToMain('lyrics-v2:state', makeSnapshot('lock'));
    persistDebounced();
  }
  function setAlwaysOnTop(v) {
    state.alwaysOnTop = !!v; if (win && !win.isDestroyed()) win.setAlwaysOnTop(state.alwaysOnTop);
    sendLyric(makeSnapshot('top')); sendToMain('lyrics-v2:state', makeSnapshot('top')); persistDebounced();
  }
  function pushSettings(keepWindow = false) {
    sendLyric({ type: 'settings', settings: effectiveSettings(), keepWindow });
    sendToMain('lyrics-v2:state', makeSnapshot('settings')); persistDebounced();
  }
  function applySettings(patch = {}) {
    state.settings = { ...state.settings, ...patch };
    if (state.settings.frameCap !== 0) state.settings.frameCap = clamp(Number(state.settings.frameCap) || 60, 24, 240);
    state.settings.fontSize = clamp(Number(state.settings.fontSize) || INITIAL_FONT_SIZE, FONT_MIN, FONT_MAX);
    state.settings.hoverOpacity = clampFadeOpacity(state.settings.hoverOpacity, DEFAULT_V2_SETTINGS.hoverOpacity);
    state.settings.pauseOpacity = clampFadeOpacity(state.settings.pauseOpacity, DEFAULT_V2_SETTINGS.pauseOpacity);
    state.settings.coverColor = !!state.settings.coverColor;
    state.settings.keepManualHeight = !!state.settings.keepManualHeight;
    state.settings.inlineSecondary = !!state.settings.inlineSecondary;
    state.settings.inlineScale = normalizeInlineScale(state.settings.inlineScale);
    if (win && !win.isDestroyed()) { try { win.setContentProtection(!!state.settings.screenProtection); } catch { } }
    pushSettings();
  }
  function sanitizeCoverPalette(arr) {
    if (!Array.isArray(arr)) return null;
    const clean = arr.filter((v) => /^#[0-9a-f]{6}$/i.test(String(v || ''))).slice(0, 3).map((v) => String(v).toLowerCase());
    return clean.length ? clean : null;
  }
  function buildTrack(p) {
    const raw = String(p.raw || ''), trans = String(p.tlyric || ''), roma = String(p.rlyric || '');
    return { id: String(p.trackId || p.title || 'unknown'), lrc: raw, tlyric: trans, rlyric: roma, duration: Number(p.durationMs) || 0, coverPalette: sanitizeCoverPalette(p.coverPalette) };
  }
  function trackKeyOf(t) { return t ? `${t.id}|${t.lrc.length}|${t.tlyric.length}|${t.rlyric.length}` : ''; }

  /* payload from Annie main renderer (proUi.js). pos is seconds. */
  function onMainPayload(p) {
    if (!p || typeof p !== 'object') return;
    const track = buildTrack(p);
    const keyChanged = trackKeyOf(track) !== trackKeyOf(state.track);
    if (keyChanged) {
      state.track = track;
      clearTimeout(state.loadingTimer);
      if (!track.lrc) {
        state.loading = true;
        state.loadingTimer = setTimeout(() => { state.loading = false; if (win && !win.isDestroyed()) sendLyric(makeSnapshot('status')); sendToMain('lyrics-v2:state', makeSnapshot('status')); }, 1400);
      } else { state.loading = false; }
    } else {
      // 非切歌时同步异步后到的封面调色板（切歌 key 不含 palette，避免触发整首歌词 fullLoad 重排）
      state.track.coverPalette = track.coverPalette;
    }
    if (Number.isFinite(Number(p.posMs))) state.basePos = Math.max(0, Number(p.posMs));
    else if (Number.isFinite(Number(p.pos))) state.basePos = Math.max(0, Number(p.pos) * 1000);
    state.baseAt = now();
    state.playing = !!p.playing;
    state.rate = 1;
    if (!state.enabled || !state.visible) return;
    const snap = makeSnapshot(keyChanged ? 'track' : 'sync');
    sendLyric(snap);
    if (!keyChanged) sendLyric({ type: 'clock', position: snap.position, playing: state.playing, rate: 1 });
    sendToMain('lyrics-v2:state', snap);
  }

  function createLyricWindow() {
    if (win && !win.isDestroyed()) return;
    const d = screen.getPrimaryDisplay().workArea;
    // Initial default (B plan): Kugou double-line reference 900×150, horizontally centred, bottom-aligned to the work area.
    const width = Math.round(Math.min(d.width, INITIAL_WINDOW_WIDTH)), height = Math.round(Math.min(d.height, INITIAL_WINDOW_HEIGHT));
    const defaults = { width, height, x: Math.round(d.x + (d.width - width) / 2), y: Math.round(d.y + d.height - height) };
    // v0.1.27: restore on the display the window was last on; if that display is gone, recover onto a
    // connected one. A fresh install (no saved bounds) still uses the 900x150 bottom-centred default.
    const savedBounds = state.boundsByMode[state.mode];
    let bounds;
    if (savedBounds) {
      const placement = recoverBounds({ displays: screenDisplays(), bounds: savedBounds, record: state.displayByMode[state.mode] || null, primaryId: primaryDisplayId() });
      if (placement) { bounds = placement.bounds; state.displayByMode[state.mode] = { id: placement.displayId, workArea: placement.workArea }; }
      else bounds = clampBounds(defaults);
    } else {
      bounds = clampBounds(defaults);
      const rec = recordOf(screen.getPrimaryDisplay()); if (rec) state.displayByMode[state.mode] = rec;
    }
    state.boundsByMode[state.mode] = { ...bounds };
    winWidth = bounds.width;
    state.restoredBounds = true; // initial size is defined by the AnyListen formula, never by hugging the loading text
    win = new BrowserWindow({
      ...bounds, show: false, frame: false, transparent: true, resizable: false, movable: true,
      alwaysOnTop: state.alwaysOnTop, skipTaskbar: true, hasShadow: false, minimizable: false, maximizable: false,
      fullscreenable: false, backgroundColor: '#00000000', title: '安妮桌面歌词 V2',
      webPreferences: { preload: path.join(__dirname, 'lyrics-v2-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false, spellcheck: false }
    });
    try { win.setMenuBarVisibility(false); } catch { }
    try { win.setContentProtection(!!state.settings.screenProtection); } catch { }
    // v0.1.31: always forward move-only events (also while locked) so hover fade works without enabling clicks.
    win.setIgnoreMouseEvents(true, { forward: true });
    win.once('ready-to-show', () => { if (win && !win.isDestroyed()) { win.showInactive(); startCursorWatch(); } });
    win.webContents.on('console-message', (_e, level, message, line, sourceId) => { if (level >= 2) console.error(`[lyrics-v2] ${message} (${sourceId}:${line})`); });
    win.webContents.on('render-process-gone', (_e, details) => {
      crashLog('render-process-gone', { ...details, version: VERSION });
      if (details.reason !== 'clean-exit' && state.enabled && !quitting) {
        setTimeout(() => { if (!quitting && state.enabled && (!win || win.isDestroyed())) { win = null; createLyricWindow(); } }, 450);
      }
    });
    win.on('moved', () => { if (win && !win.isDestroyed()) { rememberWindowPlacement(); persistDebounced(); } });
    win.on('resized', () => { if (win && !win.isDestroyed()) { rememberWindowPlacement(); persistDebounced(); } });
    win.on('closed', () => {
      const wasVisible = state.enabled;
      stopDrag(); setHoverWatch(false); stopCursorWatch(); win = null;
      if (wasVisible && !quitting) { state.enabled = false; state.visible = false; sendToMain('dlyrics:closed'); sendToMain('lyrics-v2:state', makeSnapshot('closed')); persistDebounced(); }
    });
    win.loadFile(path.join(__dirname, '..', 'renderer', 'lyrics-v2', 'index.html')).catch((e) => crashLog('load-file', String(e && e.stack || e)));
  }
  function destroyLyricWindow() { stopDrag(); setHoverWatch(false); stopCursorWatch(); if (win && !win.isDestroyed()) win.destroy(); win = null; }
  function hideModule() {
    state.enabled = false; state.visible = false; state.restoredBounds = true;
    destroyLyricWindow(); persistNow();
    sendToMain('lyrics-v2:state', makeSnapshot('hide'));
  }
  function showModule() {
    state.enabled = true; state.visible = true;
    if (!win || win.isDestroyed()) createLyricWindow(); else { try { win.showInactive(); } catch { } }
    const snap = makeSnapshot('show');
    sendLyric(snap); sendToMain('lyrics-v2:state', snap);
    persistDebounced();
  }
  function toggle() { if (win && !win.isDestroyed()) { hideModule(); return { ok: true, shown: false, version: VERSION }; } showModule(); return { ok: true, shown: true, version: VERSION }; }

  function handleControl(cmd, payload = {}) {
    payload = payload || {};
    watchMainWindow();
    if (cmd === 'set-mode') { const next = MODES.includes(payload.mode) ? payload.mode : 'classic'; if (next !== state.mode) { state.mode = next; persistDebounced(); const snap = makeSnapshot('mode'); sendLyric(snap); sendToMain('lyrics-v2:state', snap); } return null; }
    if (cmd === 'set-lock' || cmd === 'toggle-lock') { const want = cmd === 'toggle-lock' ? !state.locked : !!payload.locked; setLocked(want, { fromLyric: !!payload.fromLyric }); return makeSnapshot('lock'); }
    if (cmd === 'set-always-on-top') { setAlwaysOnTop(!!payload.value); return makeSnapshot('top'); }
    if (cmd === 'set-font-size') {
      const v = clamp(Number(payload.value) || (state.settings.fontSize || INITIAL_FONT_SIZE), FONT_MIN, FONT_MAX);
      if (Math.abs(v - state.settings.fontSize) > 0.001) {
        state.settings.fontSize = v;
        // B plan: font changes only persist the font here. A± / settings steps scale the window
        // proportionally through the renderer's scale-window request (single anchor per sequence);
        // auto-fit from a manual drag (source:'resize') never asks for a window scale.
        pushSettings();
      }
      return null;
    }
    if (cmd === 'set-settings') { applySettings(payload.patch || {}); return null; }
    if (cmd === 'apply-preset') { const next = applyPreset(state.settings, payload.id); if (next !== state.settings) { state.settings = next; pushSettings(); } return null; }
    if (cmd === 'reset-settings') {
      const keepKeys = ['fontSize', 'frameCap', 'showTranslation', 'showRomaji', 'swapLanguages', 'inlineSecondary', 'inlineScale', 'emptyMode', 'showInstrumental', 'hideInstrumental', 'instrumentalText', 'screenProtection', 'coverColor', 'keepManualHeight', 'fullscreenHide'];
      const next = { ...state.settings };
      for (const k of ['theme', 'preset', 'unplayed', 'unplayedAlpha', 'sungStart', 'sungMid', 'sungEnd', 'translation', 'translationAlpha', 'stroke', 'strokeWidth', 'shadow', 'shadowBlur', 'glow', 'glowColor', 'gradientMode', 'fontFamily', 'fontWeight', 'backgroundAlpha', 'textAlpha', 'letterSpacing', 'lineGap']) next[k] = k === 'theme' || k === 'preset' ? 'annie-legacy' : DEFAULT_V2_SETTINGS[k];
      state.settings = next; pushSettings(); return null;
    }
    if (cmd === 'open-settings') { sendToMain('lyrics-v2:open-settings', {}); return null; }
    if (cmd === 'resize-start') { startDrag('resize', payload.edge); return null; }
    if (cmd === 'resize-end' || cmd === 'move-end') { stopDrag(); persistNow(); return null; }
    if (cmd === 'set-interactive') { if (!state.locked && win && !win.isDestroyed()) { if (payload.active) win.setIgnoreMouseEvents(false); else win.setIgnoreMouseEvents(true, { forward: true }); } return null; }
    if (cmd === 'move-start') { startDrag('move'); return null; }
    if (cmd === 'grow-window') { growWindow(payload.factor); return null; }
    if (cmd === 'fit-window') { fitWindow(payload.contentWidth, payload.contentHeight); return null; }
    if (cmd === 'fit-height') { fitHeight(payload.height); return null; }
    if (cmd === 'scale-window') { scaleWindow(payload.fromFont, payload.toFont); return null; }
    if (cmd === 'position-bottom-center') return positionBottomCenter();
    if (cmd === 'controls-hover') { setHoverWatch(!!payload.active && !state.locked); return null; }
    if (cmd === 'start-hover-watch') { startCursorWatch(); return null; }
    if (cmd === 'check-hover-now') { sampleCursorHover(true); return null; }
    if (cmd === 'get-state') return makeSnapshot('get');
    if (cmd === 'show') { showModule(); return makeSnapshot('show'); }
    if (cmd === 'hide' || cmd === 'close') { hideModule(); return makeSnapshot('hide'); }
    return null;
  }

  function register() {
    loadSaved();
    const watchTimer = setInterval(watchMainWindow, 1000); if (watchTimer.unref) watchTimer.unref();
    if (typeof screen.on === 'function') {
      const onDisplayChange = () => { try { recoverWindowOnDisplayChange(); } catch (e) { console.error('[lyrics-v2] display-change', e); } };
      for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, onDisplayChange);
    }
    ipcMain.handle('lyrics-v2:command', (_e, m) => (m && m.cmd ? handleControl(m.cmd, m.payload) : null));
    ipcMain.handle('lyrics-v2:get-state', () => ({ ...makeSnapshot('get'), version: VERSION }));
    ipcMain.handle('lyrics-v2:perf', () => ({
      t: Date.now(),
      metrics: app.getAppMetrics().map((x) => ({ pid: x.pid, type: x.type, serviceName: x.serviceName || null, cpuPct: x.cpu ? x.cpu.percentCPUUsage : 0, wsKiB: x.memory ? x.memory.workingSetSize : 0, privKiB: x.memory && x.memory.privateBytes != null ? x.memory.privateBytes : 0 })),
      wins: BrowserWindow.getAllWindows().map((w) => { let pid = 0; try { pid = w.webContents.getOSProcessId(); } catch { } return { id: w.id, title: w.getTitle(), pid, visible: w.isVisible(), bounds: w.getBounds() }; })
    }));
    ipcMain.handle('lyrics-v2:get-presets', () => ({
      presets: COLOR_PRESETS.map((p) => ({ id: p.id, name: p.name, note: p.note, group: p.group })),
      current: state.settings.theme || state.settings.preset || 'annie-legacy'
    }));
    ipcMain.on('lyric:ready', (e) => { if (win && !win.isDestroyed() && e.sender === win.webContents) { sendLyric(makeSnapshot('ready')); sendToMain('lyrics-v2:state', makeSnapshot('ready')); } });
    ipcMain.on('lyric:command', (e, m) => {
      if (!win || win.isDestroyed() || e.sender !== win.webContents || !m || !m.cmd) return;
      handleControl(m.cmd, m.payload);
    });
    app.on('before-quit', () => { quitting = true; persistNow(); });
    if (restoreEnabled) {
      restoreEnabled = false;
      setImmediate(() => {
        if (quitting || state.enabled) return;
        try { showModule(); } catch (e) { console.error('[lyrics-v2] restore', e); }
      });
    }
  }

  return {
    version: VERSION, register, setMainWindowGetter: (fn) => { mainWindowGetter = fn; },
    toggle, show: showModule, hide: hideModule,
    isLocked: () => state.locked, setLocked, getState: () => makeSnapshot('get'),
    onMainPayload, handleControl, setCompat: () => ({ ok: true }),
  };
};
