import { parseLyrics } from './engine/lrc-parser.js';
import { LyricTimeline } from './engine/timeline.js';
import { IndependentLyricRenderer } from './lyric-renderer.js';
import { DEFAULT_V2_SETTINGS } from './presets.js';
import { paletteFromCanvas } from './cover-color.js';
import { createHostClient } from '../shared/host-client.js';
import { RESIZE_BAND_DP, edgeAtPoint, cursorForEdge, adaptFontForResize, shouldSkipTightHeight } from './engine/scale-logic.js';
import { resolveFadeState, normalizeFadeOpacity } from './engine/fade-logic.js';

const $ = (s) => document.querySelector(s);
const overlay = $('#overlay'), stage = $('#lyric-area'), view = $('#lyric-view'), statusEl = $('#status'), controlRow = $('#control-row'), btnMode = $('#btn-mode'), btnTop = $('#btn-top');
const MODES = ['classic', 'multi', 'single'], MODE_LABEL = { classic: '双行', multi: '多行', single: '单行' };
const FONT_REF = 35, MIN_DIM_REF = 202, FONT_MIN = 16, FONT_MAX = 72, EDGE = RESIZE_BAND_DP;
const CONTROLS_TOP_RATIO = 0.30; // Bottom-up 70%..100% of window height.
const TIGHT_PAD_Y = 8;   // v0.1.28: total vertical breathing room of the auto-fitted window (about 4px above + 4px below incl. border)
const TIGHT_MIN_H = 28;  // smallest height the tight fit may produce (single short line at a small font)
let settings = { ...DEFAULT_V2_SETTINGS };
let snapshot = null, trackKey = '', currentMode = 'classic', rafId = 0, lastFrameAt = 0, lastRafAt = 0, paintAccum = 0, resizeRaf = 0;
let ignoreResizeUntil = 0, publishFontTimer = null, statusTimer = null, statusKey = '', dragState = null, resizeSamples = 0;
let manualResizeActive = false, interactive = false, controlsVisible = false;
let pointerInside = false, fadeState = { mode: 'normal', opacity: 1, fadeClass: '' };
let fitRaf = 0, settingsReady = false, resizeAnchor = null, initialContentFitDone = false;
let fitTightRaf = 0;
let lastCoverKey = '', coverOverride = null, manualHeightKept = false;
let resizeEdge = '', pendingFontTarget = null, pendingFontUntil = 0;
const frameStats = { frames: 0, sumMs: 0, maxMs: 0, slowFrames: 0 };
const timeline = new LyricTimeline({ now: () => performance.now(), resyncThresholdMs: 45 });
const renderer = new IndependentLyricRenderer(view, settings);
renderer.onAfterLayout = () => scheduleTightHeight();

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
function rgba(hex, alpha) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return hex;
  const n = parseInt(m[1], 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(Number(alpha), 0, 1)})`;
}
function normalizeSettings(input) {
  const s = { ...DEFAULT_V2_SETTINGS, ...(input || {}) };
  for (const k of ['unplayed','sungStart','sungMid','sungEnd','translation','stroke','shadow','glowColor']) if (!/^#[0-9a-f]{6}$/i.test(String(s[k]))) s[k] = DEFAULT_V2_SETTINGS[k];
  s.unplayedAlpha = clamp(Number(s.unplayedAlpha ?? .65), 0, 1); s.translationAlpha = clamp(Number(s.translationAlpha ?? .65), 0, 1);
  s.strokeWidth = clamp(Number(s.strokeWidth ?? 1), 0, 4); s.shadowBlur = clamp(Number(s.shadowBlur ?? 6), 0, 20); s.glow = !!s.glow;
  s.fontSize = clamp(Number(s.fontSize) || FONT_REF, FONT_MIN, FONT_MAX); s.backgroundAlpha = clamp(Number(s.backgroundAlpha) || 0, 0, .85); s.textAlpha = clamp(Number(s.textAlpha ?? 1), .1, 1);
  s.letterSpacing = clamp(Number(s.letterSpacing) || 0, 0, .15); s.lineGap = clamp(Number(s.lineGap) || 0, 0, 24); s.fontWeight = clamp(Number(s.fontWeight) || 600, 300, 900);
  s.hoverOpacity = normalizeFadeOpacity(s.hoverOpacity, DEFAULT_V2_SETTINGS.hoverOpacity); s.pauseOpacity = normalizeFadeOpacity(s.pauseOpacity, DEFAULT_V2_SETTINGS.pauseOpacity);
  s.frameCap = Number(s.frameCap) === 0 ? 0 : clamp(Number(s.frameCap) || 60, 24, 240); s.gradientMode = ['line','word','solid'].includes(s.gradientMode) ? s.gradientMode : 'line';
  s.showTranslation = !!s.showTranslation; s.showRomaji = !!s.showRomaji; s.swapLanguages = !!s.swapLanguages;
  s.inlineSecondary = !!s.inlineSecondary; const inlineScaleNum = Number(s.inlineScale);
  s.inlineScale = (s.inlineScale != null && s.inlineScale !== '' && Number.isFinite(inlineScaleNum)) ? clamp(inlineScaleNum, 0.4, 1) : DEFAULT_V2_SETTINGS.inlineScale;
  s.coverColor = !!s.coverColor; s.keepManualHeight = !!s.keepManualHeight;
  s.emptyMode = ['A','B','C'].includes(s.emptyMode) ? s.emptyMode : 'A'; s.showInstrumental = s.showInstrumental !== false; s.hideInstrumental = !!s.hideInstrumental;
  s.status = ['ready','loading','instrumental','no-lyrics','error'].includes(s.status) ? s.status : 'ready';
  return s;
}
function applyAppearance() {
  const c = coverOverride && settings.coverColor ? coverOverride : null;
  const st = c ? { ...settings, sungStart: c[0], sungMid: c[1] || c[0], sungEnd: c[2] || c[0], theme: 'cover' } : settings;
  overlay.style.setProperty('--fs', `${settings.fontSize}px`);
  overlay.style.setProperty('--accent', st.sungStart);
  overlay.style.setProperty('--unplayed', rgba(settings.unplayed, settings.unplayedAlpha));
  overlay.style.setProperty('--translation-color', rgba(settings.translation, settings.translationAlpha));
  overlay.style.setProperty('--stroke-color', settings.stroke); overlay.style.setProperty('--stroke-width', `${settings.strokeWidth}px`);
  overlay.style.setProperty('--shadow-color', settings.shadow); overlay.style.setProperty('--shadow-blur', `${settings.shadowBlur}px`); overlay.style.setProperty('--glow-color', settings.glowColor);
  overlay.style.setProperty('--font-family', settings.fontFamily); overlay.style.setProperty('--font-weight', String(settings.fontWeight));
  overlay.style.setProperty('--letter-spacing', `${settings.letterSpacing}em`); overlay.style.setProperty('--line-gap', `${settings.lineGap}px`); overlay.style.setProperty('--text-alpha', String(settings.textAlpha));
  overlay.style.setProperty('--inline-scale', String(settings.inlineScale));
  const editing = !(snapshot && snapshot.locked);
  const tintAlpha = Math.min(.85, settings.backgroundAlpha);
  overlay.style.setProperty('--surface-tint', String(tintAlpha));
  overlay.classList.toggle('edit-frame', editing);
  overlay.classList.toggle('has-card', settings.backgroundAlpha > 0.001 || editing); overlay.classList.toggle('has-glow', !!settings.glow);
  renderer.settings = { ...settings, sungStart: st.sungStart, sungMid: st.sungMid, sungEnd: st.sungEnd, gradientMode: settings.gradientMode };
  btnTop.classList.toggle('is-on', !!(snapshot && snapshot.alwaysOnTop));
  updateFade();
}
/* v0.1.31: fade the whole lyric layer, never the control bar. Controls win over hover;
 * hover wins over pause; hover while paused uses the more transparent of the two. */
function updateFade() {
  fadeState = resolveFadeState({ controlsVisible, pointerInside, playing: snapshot ? snapshot.playing : null, hoverOpacity: settings.hoverOpacity, pauseOpacity: settings.pauseOpacity });
  overlay.classList.toggle('fade-hover', fadeState.mode === 'hover');
  overlay.classList.toggle('fade-pause', fadeState.mode === 'pause');
  overlay.style.setProperty('--fade', String(fadeState.opacity));
}
function setPointerInside(value) {
  value = !!value; if (value === pointerInside) return;
  pointerInside = value;
  updateFade();
}
function isReadyForPaint() { return !!(snapshot && snapshot.playing && snapshot.visible !== false && settings.status === 'ready' && !overlay.classList.contains('status-hidden')); }
function stopLoop() { if (rafId) cancelAnimationFrame(rafId); rafId = 0; lastFrameAt = 0; lastRafAt = 0; paintAccum = 0; }
function startLoop() {
  if (rafId || !isReadyForPaint() || document.hidden) return; lastFrameAt = 0; lastRafAt = 0; paintAccum = 0; rafId = requestAnimationFrame(frame);
}
function frame(now) {
  rafId = 0; if (!isReadyForPaint() || document.hidden) return;
  const interval = settings.frameCap > 0 ? 1000 / settings.frameCap : 0;
  let paint = true;
  if (interval) {
    if (!lastRafAt) { lastRafAt = now; paintAccum = 0; }
    else { paintAccum += Math.max(0, now - lastRafAt); lastRafAt = now; if (paintAccum + 0.01 < interval) paint = false; else paintAccum = Math.min(interval, paintAccum - interval); }
  }
  if (paint) {
    if (lastFrameAt) { const dt = Math.max(0, now - lastFrameAt); frameStats.frames++; frameStats.sumMs += dt; frameStats.maxMs = Math.max(frameStats.maxMs, dt); if (dt > 25) frameStats.slowFrames++; }
    lastFrameAt = now; renderer.update(timeline.sample());
  }
  rafId = requestAnimationFrame(frame);
}
timeline.onLineChange((next, prev) => { renderer.onLineChange(next, prev, !timeline.playing, timeline._effectiveMs()); scheduleTightHeight(); });

function clearStatusTimer() { if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; } }
function updateStatus() {
  scheduleTightHeight();
  clearStatusTimer(); const st = settings.status; let text = '', hide = false;
  if (st === 'loading') text = '歌词加载中…';
  else if (st === 'instrumental') { if (settings.hideInstrumental || !settings.showInstrumental) hide = true; else text = settings.instrumentalText || '♪ 纯音乐，请欣赏'; }
  else if (st === 'no-lyrics') { if (settings.emptyMode === 'B') hide = true; else text = '♪ 暂无歌词'; }
  else if (st === 'error') { if (settings.emptyMode === 'B') hide = true; else text = '♪ 歌词加载失败'; }
  if (st === 'ready') { statusEl.hidden = true; stage.classList.remove('is-status'); overlay.classList.remove('status-hidden'); statusKey = ''; startLoop(); return; }
  if (hide) { statusEl.hidden = true; stage.classList.remove('is-status'); overlay.classList.add('status-hidden'); statusKey = st + '|hidden'; stopLoop(); return; }
  overlay.classList.remove('status-hidden'); stage.classList.add('is-status'); statusEl.hidden = false; statusEl.textContent = text; statusKey = st + '|' + text; stopLoop();
  if (st === 'error' && settings.emptyMode === 'A') { const own = statusKey; statusTimer = setTimeout(() => { if (statusKey === own) overlay.classList.add('status-hidden'); }, 3000); }
}
const CONTENT_KEYS = ['showTranslation','showRomaji','swapLanguages','inlineSecondary'];
function applySettings(input, { keepWindow = false } = {}) {
  // A snapshot that was in flight before our own A± click / drag must not pull the font back.
  let incoming = input || {};
  if (pendingFontTarget != null) {
    if (performance.now() > pendingFontUntil || Math.abs((Number(incoming.fontSize) || 0) - pendingFontTarget) < 0.05) pendingFontTarget = null;
    else incoming = { ...incoming, fontSize: settings.fontSize };
  }
  const prev = settings; const next = normalizeSettings(incoming); const contentChanged = CONTENT_KEYS.some(k => prev[k] !== next[k]);
  const fontChanged = Math.abs(next.fontSize - prev.fontSize) > 0.001;
  const firstApply = !settingsReady; settingsReady = true;
  settings = next;
  if (settings.coverColor && snapshot && snapshot.track) {
    const pal = Array.isArray(snapshot.track.coverPalette) ? snapshot.track.coverPalette : null;
    const key = snapshot.track.id + '|' + (pal ? pal.join(',') : '');
    if (key !== lastCoverKey) { lastCoverKey = key; coverOverride = pal; }
  }
  if (!settings.coverColor) { coverOverride = null; lastCoverKey = ''; }
  if (prev.keepManualHeight && !settings.keepManualHeight) manualHeightKept = false;
  renderer.styleVersion++; applyAppearance();
  if (renderer.lines.length) {
    if (contentChanged) { const sample = timeline.sample(); renderer.setLines(timeline.lines); renderer.setMode(currentMode, sample); }
    else renderer.refit();
  }
  updateStatus(); btnTop.classList.toggle('is-on', !!(snapshot && snapshot.alwaysOnTop));
  // B plan: an A± / settings font step scales the window proportionally around the current
  // window anchor (main: scaleWindow → windowScaleAnchor). Auto-fit from a manual drag is
  // published with source:'resize' and never triggers this block (manualResizeActive guards it).
  if (!firstApply && !manualResizeActive && !keepWindow) {
    if (fontChanged && prev.fontSize > 0) host.send('scale-window', { fromFont: prev.fontSize, toFont: next.fontSize });
  }
  scheduleTightHeight();
}
function updateModeButton() { btnMode.textContent = MODE_LABEL[currentMode] || '双行'; }

function fullLoad(s) {
  stopLoop(); clearStatusTimer(); timeline.pause(); currentMode = s.mode || 'classic'; lastCoverKey = ''; coverOverride = null;
  const raw = s.track.awlrc || s.track.lrc;
  const parsed = parseLyrics({ lrc: raw, tlyric: s.track.tlyric || '', rlyric: s.track.rlyric || '' });
  trackKey = `${s.track.id}|${raw.length}|${(s.track.tlyric || '').length}|${(s.track.rlyric || '').length}`;
  renderer.mode = currentMode; renderer.setLines(parsed.lines);
  timeline.setLyrics({ lines: parsed.lines, durationMs: s.track.duration || 0, metaOffsetMs: parsed.offsetMs || 0 }); timeline.setUserOffset(s.offsetMs || 0);
  if (settings.coverColor && Array.isArray(s.track.coverPalette)) { coverOverride = s.track.coverPalette; lastCoverKey = s.track.id; renderer.styleVersion++; applyAppearance(); renderer.refit(); }
  updateStatus(); updateModeButton();
  if (s.playing) { timeline.play(s.position || 0, s.rate || 1); startLoop(); } else { timeline.seek(s.position || 0); const paused = timeline.sample(); renderer.onLineChange(paused.lineIndex >= 0 ? paused.lineIndex : 0, -1, true, paused.effectiveMs); renderer.refreshPosition(paused); }
  // Annie integration: lyrics arrive a few hundred ms after the track key; never hug the
  // "loading/暂无歌词" placeholder. Fit once, only when real lyric content is ready.
  if (!s.restoredBounds && !initialContentFitDone && settings.status === 'ready' && renderer.lines.length) { initialContentFitDone = true; scheduleFitWindow(); }
}
function reconcile(s) {
  stopLoop(); timeline.pause(); timeline.setRate(s.rate || 1); timeline.setUserOffset(s.offsetMs || 0);
  if (s.playing) { timeline.play(s.position || 0, s.rate || 1); startLoop(); } else { timeline.seek(s.position || 0); renderer.refreshPosition(timeline.sample()); }
}
function onSnapshot(s) {
  const prev = snapshot; snapshot = s;
  overlay.classList.toggle('is-locked', s.locked === true);
  if (s.locked) { setControlsVisible(false); manualResizeActive = false; interactive = false; endDrag(); }
  updateFade();
  if (s.locked) { overlay.classList.remove('is-edge'); overlay.style.cursor = 'default'; } else if (!dragState && !controlsVisible) overlay.style.cursor = '';
  if (s.settings) applySettings(s.settings); else applyAppearance();
  btnTop.classList.toggle('is-on', !!s.alwaysOnTop); if (!s.track) return;
  const raw = s.track.awlrc || s.track.lrc; const key = `${s.track.id}|${raw.length}|${(s.track.tlyric || '').length}|${(s.track.rlyric || '').length}`;
  if (key !== trackKey || !renderer.lines.length) { fullLoad(s); return; }
  if ((s.mode || 'classic') !== currentMode) { currentMode = s.mode || 'classic'; manualHeightKept = false; updateModeButton(); renderer.setMode(currentMode, timeline.sample()); updateStatus(); scheduleTightHeight(); }
  const transportChanged = !prev || ['transport','rate','offset','ready','auto-start','show'].includes(s.reason) || prev.playing !== s.playing || prev.rate !== s.rate || prev.offsetMs !== s.offsetMs;
  if (transportChanged) reconcile(s);
  else if (s.playing) startLoop();
}
function onClock(e) {
  if (!snapshot || !snapshot.playing || snapshot.visible === false) return;
  timeline.sync(e.position);
  if (isReadyForPaint() && !rafId) startLoop();
}
function onEvent(e) {
  if (!e) return;
  if (e.type === 'settings') { if (snapshot) snapshot.settings = e.settings; applySettings(e.settings, { keepWindow: !!e.keepWindow }); }
  else if (e.type === 'window-grow' || e.type === 'window-fit' || e.type === 'window-scaled') requestAnimationFrame(() => { renderer.styleVersion++; renderer.refit(); if (currentMode === 'multi') renderer.refreshPosition(timeline.sample()); scheduleTightHeight(); });
  else if (e.type === 'cursor-inside') { setPointerInside(!!e.inside); }
  else if (e.type === 'hover-zone' && !e.active) { setControlsVisible(false); if (!dragState) { overlay.classList.remove('is-edge'); overlay.style.cursor = ''; setInteractive(false); } }
  else if (e.type === 'manual-resize') {
    const wasActive = manualResizeActive; manualResizeActive = !!e.active; resizeEdge = manualResizeActive ? String(e.edge || '') : '';
    if (manualResizeActive) { if (!wasActive) resizeAnchor = { font: settings.fontSize, w: stage.clientWidth, h: stage.clientHeight, edge: resizeEdge }; }
    else { if (resizeRaf) cancelAnimationFrame(resizeRaf); resizeRaf = 0; applyAutoFitFont(); resizeAnchor = null; resizeEdge = ''; manualHeightKept = !!settings.keepManualHeight; scheduleTightHeight(); }
  }
}
const host = createHostClient({ onSnapshot, onClock, onEvent });

/* ---------- content-hugging window bounds ---------- */
function measureFitSize() {
  let dims = null;
  if (settings.status === 'ready') dims = renderer.measureContent();
  else if (!statusEl.hidden) {
    const range = document.createRange(); range.selectNodeContents(statusEl);
    const rect = range.getBoundingClientRect(); dims = { width: rect.width, height: rect.height };
  }
  if (!dims || dims.width < 1 || dims.height < 1) return null;
  return { contentWidth: Math.ceil(dims.width * 1.05), contentHeight: Math.ceil(dims.height * 1.05) };
}
function scheduleFitWindow() {
  if (manualResizeActive) return;
  if (fitRaf) cancelAnimationFrame(fitRaf);
  fitRaf = requestAnimationFrame(() => {
    fitRaf = 0; if (manualResizeActive) return;
    // The first measure must happen after the active line is marked; otherwise classic mode
    // measures both slots at the next-line size (0.7x) and the window is fitted too small.
    if (settings.status === 'ready' && renderer.lines.length) {
      const smp = timeline.sample(); const idx = smp.lineIndex >= 0 ? smp.lineIndex : 0;
      if (!renderer.currentNode || renderer.currentLine !== idx) renderer.onLineChange(idx, -1, true, smp.effectiveMs);
    }
    const size = measureFitSize(); if (size) host.send('fit-window', size);
  });
}

/* ---------- v0.1.28: tight window height (the window hugs the painted lyric text) ---------- */
function tightContentHeight() {
  if (!snapshot) return 0;
  if (settings.status === 'ready') {
    if (currentMode === 'classic') {
      const wrap = view.querySelector('.bl-classic'); if (!wrap) return 0;
      const nodes = [...wrap.querySelectorAll('.bl-line')]; if (!nodes.length) return 0;
      const cs = getComputedStyle(wrap); const gap = parseFloat(cs.rowGap || cs.gap || '0') || 0;
      const natural = nodes.reduce((sum, n) => sum + n.offsetHeight, 0) + gap * Math.max(0, nodes.length - 1);
      // Width-limited groups (long translation/romaji) are painted through the wrap transform: hug the painted height.
      const sc = Number(renderer.lastClassicScale); const paintScale = (sc > 0 && sc < 1) ? sc : 1;
      return natural * paintScale;
    }
    if (currentMode === 'multi') {
      const total = renderer.lines.length; if (!total) return 0;
      const idx = timeline.sample().lineIndex;
      let pick;
      if (idx < 1) pick = [0, 1, 2];
      else if (idx >= total - 1) pick = [total - 3, total - 2, total - 1];
      else pick = [idx - 1, idx, idx + 1];
      const nodes = pick.filter(i => i >= 0 && i < total).map(i => view.querySelector(`.bl-multi-track .bl-line[data-index="${i}"]`)).filter(Boolean);
      if (!nodes.length) return 0;
      const gap = Number(settings.lineGap) || 0;
      // non-active multi lines are painted at transform scale(.95), the active one at scale(1.04)
      return nodes.reduce((sum, n) => sum + n.offsetHeight * (n.classList.contains('is-active') ? 1.04 : 0.95), 0) + gap * Math.max(0, nodes.length - 1);
    }
    const node = view.querySelector('.bl-single-slot .bl-line') || renderer.currentNode;
    return node ? node.offsetHeight : 0;
  }
  if (statusEl && !statusEl.hidden) return statusEl.getBoundingClientRect().height || statusEl.offsetHeight || 0;
  return 0;
}
function skipTightNow() { return shouldSkipTightHeight({ keepManualHeight: settings.keepManualHeight, manualHeightKept, manualResizeActive }); }
function scheduleTightHeight() {
  if (!snapshot || skipTightNow()) return;
  if (fitTightRaf) cancelAnimationFrame(fitTightRaf);
  fitTightRaf = requestAnimationFrame(() => {
    fitTightRaf = 0; if (!snapshot || skipTightNow()) return;
    let inner = tightContentHeight();
    if (!(inner > 0)) { if (!overlay.classList.contains('status-hidden')) return; inner = 0; }
    const want = Math.round(Math.max(TIGHT_MIN_H, Math.ceil(inner + TIGHT_PAD_Y)));
    if (Math.abs(want - window.innerHeight) <= 1.5) return; // 1px tolerance for Windows DPI rounding of window bounds
    host.send('fit-height', { height: want });
  });
}

/* ---------- hover controls, window move, standard edge/corner resize ---------- */
function edgeAt(e) { return edgeAtPoint(e.clientX, e.clientY, window.innerWidth, window.innerHeight, EDGE); }
/* Cursor display and the resize hit-test both come from edgeAtPoint()/pointerMode().
 * While the pointer is in the edge band, edge wins over the control bar (which is made
 * pointer-transparent by .overlay.is-edge), so the arrow and the action always agree. */
function setEdgeVisual(edge) {
  if (edge) { overlay.classList.add('is-edge'); overlay.style.cursor = cursorForEdge(edge); }
  else if (!dragState) { overlay.classList.remove('is-edge'); overlay.style.cursor = ''; }
}
function inControlsZone(e) {
  const w = window.innerWidth, h = window.innerHeight;
  return w > 0 && h > 0 && e.clientX >= 0 && e.clientX <= w && e.clientY >= 0 && e.clientY <= h && e.clientY <= h * CONTROLS_TOP_RATIO;
}
function setInteractive(value) {
  value = !!value; if (value === interactive) return; interactive = value; host.send('set-interactive', { active: interactive });
}
function setControlsVisible(value) {
  value = !!value && !snapshot?.locked; if (value === controlsVisible) return;
  controlsVisible = value; overlay.classList.toggle('controls-on', value);
  host.send('controls-hover', { active: value });
  updateFade();
}
function pointerMode(e) {
  if (snapshot?.locked) return { edge: '', active: false };
  const edge = edgeAt(e), inBar = e.clientY < 44 && inControlsZone(e);
  return { edge, active: !!edge || inBar };
}
function updatePointer(e) {
  if (snapshot?.locked) return;
  setControlsVisible(inControlsZone(e)); if (dragState) return;
  const m = pointerMode(e); setEdgeVisual(m.edge); setInteractive(m.active);
}
function endDrag(e) {
  if (!dragState) return; const type = dragState.type; try { overlay.releasePointerCapture(dragState.pointerId); } catch { }
  dragState = null; overlay.classList.remove('is-resizing'); host.send(type === 'resize' ? 'resize-end' : 'move-end', {});
  overlay.classList.remove('is-edge');
  if (!snapshot?.locked && e) updatePointer(e);
  else { setControlsVisible(false); overlay.style.cursor = ''; setInteractive(false); }
}
overlay.addEventListener('pointerenter', (e) => { if (!snapshot?.locked) updatePointer(e); });
overlay.addEventListener('pointerleave', () => {
  if (snapshot?.locked) return;
  setControlsVisible(false);
  if (!dragState) { overlay.classList.remove('is-edge'); overlay.style.cursor = ''; setInteractive(false); }
});
overlay.addEventListener('pointermove', updatePointer);
/* v0.1.31 fix: forwarded move events on a click-through window may emit a spurious pointerleave
 * while the cursor is still inside.  They only request/check the main-process cursor sample;
 * that sample is the sole authority for pointerInside, so opacity cannot alternate while moving. */
overlay.addEventListener('pointerenter', () => host.send('start-hover-watch', {}));
overlay.addEventListener('pointermove', () => { if (!pointerInside) host.send('start-hover-watch', {}); });
overlay.addEventListener('pointerleave', () => host.send('check-hover-now', {}));
overlay.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || snapshot?.locked || dragState) return;
  const m = pointerMode(e), edge = m.edge;
  if (edge) { e.preventDefault(); setInteractive(true); dragState = { type: 'resize', edge, pointerId: e.pointerId }; overlay.classList.add('is-resizing'); try { overlay.setPointerCapture(e.pointerId); } catch { } host.send('resize-start', { edge }); return; }
  if (e.target.closest && e.target.closest('[data-drag-space]')) { e.preventDefault(); setInteractive(true); dragState = { type: 'move', pointerId: e.pointerId }; try { overlay.setPointerCapture(e.pointerId); } catch { } host.send('move-start', {}); }
});
overlay.addEventListener('pointerup', (e) => { if (dragState && e.pointerId === dragState.pointerId) endDrag(e); });
overlay.addEventListener('pointercancel', (e) => { if (dragState && e.pointerId === dragState.pointerId) endDrag(); });
window.addEventListener('blur', () => { endDrag(); if (!snapshot?.locked) { setControlsVisible(false); overlay.classList.remove('is-edge'); overlay.style.cursor = ''; setInteractive(false); } });

/* ---------- font fit, A± and grow-window ---------- */
function publishFontSoon(value) { clearTimeout(publishFontTimer); publishFontTimer = setTimeout(() => host.send('set-font-size', { value, source: 'resize' }), 150); }
function setFontLocal(value) { settings.fontSize = clamp(value, FONT_MIN, FONT_MAX); renderer.styleVersion++; applyAppearance(); renderer.refit(); }
function applyAutoFitFont() {
  const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
  const base = resizeAnchor ? resizeAnchor.font : (settings.fontSize || FONT_REF);
  const edge = resizeAnchor ? (resizeAnchor.edge || resizeEdge || '') : resizeEdge;
  resizeSamples++;
  const f = resizeAnchor
    ? adaptFontForResize({ edge, baseFont: base, startW: resizeAnchor.w, startH: resizeAnchor.h, w, h, min: FONT_MIN, max: FONT_MAX })
    : clamp(base, FONT_MIN, FONT_MAX);
  pendingFontTarget = f; pendingFontUntil = performance.now() + 600;
  if (Math.abs(f - settings.fontSize) > 0.05) setFontLocal(f); else { renderer.styleVersion++; renderer.refit(); }
  publishFontSoon(f);
}
window.addEventListener('resize', () => {
  // Only an explicit edge/corner drag may re-fit fonts. Window moves, DPI rounding,
  // A+ growth and mode-switch setBounds must never change the chosen font size.
  if (!manualResizeActive) return;
  if (resizeRaf) return; resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; if (manualResizeActive) applyAutoFitFont(); });
});
function changeFont(delta) {
  if (snapshot?.locked) return;
  const old = pendingFontTarget != null && performance.now() <= pendingFontUntil ? pendingFontTarget : settings.fontSize;
  const next = clamp(Math.round((old + delta) * 10) / 10, FONT_MIN, FONT_MAX); if (next === old) return;
  pendingFontTarget = next; pendingFontUntil = performance.now() + 700;
  setFontLocal(next); host.send('set-font-size', { value: next, source: 'step' }); host.send('scale-window', { fromFont: old, toFont: next });
}
controlRow.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-action]'); if (!b || snapshot?.locked) return; const action = b.dataset.action;
  if (action === 'lock') host.send('set-lock', { locked: true });
  else if (action === 'font-dec') changeFont(-2);
  else if (action === 'font-inc') changeFont(2);
  else if (action === 'mode') host.send('set-mode', { mode: MODES[(MODES.indexOf(currentMode) + 1) % MODES.length] });
  else if (action === 'top') host.send('set-always-on-top', { value: !(snapshot && snapshot.alwaysOnTop) });
  else if (action === 'settings') host.send('open-settings', {});
});

applyAppearance(); updateStatus(); updateModeButton();
window.__lyricDebug = {
  variant: 'B-v2',
  getState() {
    const snap = snapshot ? { ...snapshot, track: undefined, settings: undefined } : null;
    return { variant: 'B-v2', snapshot: snap, sample: timeline.sample(), lines: renderer.lines.length, mode: currentMode, settings: { ...settings }, locked: !!snapshot?.locked, alwaysOnTop: !!snapshot?.alwaysOnTop,
      timeline: { resyncCount: timeline.resyncCount, clockCount: timeline.clockCount, lastDriftMs: timeline.lastDriftMs },
      frameStats: { ...frameStats, avgMs: frameStats.frames ? frameStats.sumMs / frameStats.frames : 0, fps: frameStats.sumMs ? frameStats.frames * 1000 / frameStats.sumMs : 0 },
      renderer: renderer.getMetrics(), layout: { stageW: stage.clientWidth, stageH: stage.clientHeight, fontRef: FONT_REF, minDimRef: MIN_DIM_REF, resizeSamples, edgeBand: EDGE }, dragState: dragState && dragState.type, dragEdge: dragState && dragState.edge || '', manualResizeActive, resizeEdge, isEdge: overlay.classList.contains('is-edge'), cursor: overlay.style.cursor || '', interactive, editFrame: overlay.classList.contains('edit-frame'), statusKey,
      fade: { ...fadeState, pointerInside, controlsVisible } };
  },
  resetMetrics() { frameStats.frames = 0; frameStats.sumMs = 0; frameStats.maxMs = 0; frameStats.slowFrames = 0; timeline.resyncCount = 0; timeline.clockCount = 0; lastFrameAt = 0; lastRafAt = 0; paintAccum = 0; },
  send: (cmd, payload) => host.send(cmd, payload),
  measureCoverPalette() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const ctx = c.getContext('2d', { willReadFrequently: true }); const g = ctx.createLinearGradient(0, 0, 256, 256); g.addColorStop(0, '#ffd86a'); g.addColorStop(.5, '#ff7f70'); g.addColorStop(1, '#7357ff'); ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    const t0 = performance.now(); const palette = paletteFromCanvas(c); const coldMs = performance.now() - t0;
    const warm = []; let last = palette; for (let i = 0; i < 5; i++) { const a = performance.now(); const p = paletteFromCanvas(c); warm.push(performance.now() - a); last = p || last; }
    return { coldMs, warmMs: warm, medianWarmMs: warm.slice().sort((a, b) => a - b)[2], palette: last };
  }
};
