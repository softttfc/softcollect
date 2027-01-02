/* Pure geometry / scaling helpers for the Annie Lyric V2 integration.
 * Single source of truth shared by cursor display and the resize hit-test,
 * plus the direction-aware font adaptation used while manually resizing. */

export const RESIZE_BAND_DP = 12; // was 7; larger, easy-to-find edge/corner band (12 DIP)

export function edgeAtPoint(x, y, w, h, band = RESIZE_BAND_DP) {
  if (!(w > 0 && h > 0) || x < 0 || x > w || y < 0 || y > h) return '';
  const b = Math.max(1, Math.min(Number(band) || RESIZE_BAND_DP, Math.floor(Math.min(w, h) / 2)));
  const v = y <= b ? 'n' : y >= h - b ? 's' : '';
  const hz = x <= b ? 'w' : x >= w - b ? 'e' : '';
  return v && hz ? v + hz : (v || hz || '');
}

const CURSORS = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };
export function cursorForEdge(edge) { return edge ? (CURSORS[edge] || 'default') : 'default'; }

/** Horizontal-only edges follow width ratio, vertical-only edges follow height ratio,
 *  corners follow the smaller of the two ratios so text stays inside both axes. */
export function resizeRatioFor(edge, rw, rh) {
  const e = String(edge || '');
  const hasV = e.includes('n') || e.includes('s'), hasH = e.includes('e') || e.includes('w');
  if (hasV && hasH) return Math.min(rw, rh);
  if (hasV) return rh;
  if (hasH) return rw;
  return 1;
}

export function adaptFontForResize({ edge, baseFont, startW, startH, w, h, min = 16, max = 72 }) {
  baseFont = Number(baseFont); startW = Number(startW); startH = Number(startH); w = Number(w); h = Number(h);
  if (!(baseFont > 0) || !(startW > 0) || !(startH > 0) || !(w > 0) || !(h > 0)) return baseFont || min;
  const raw = baseFont * resizeRatioFor(edge, w / startW, h / startH);
  return Math.max(min, Math.min(max, Math.round(raw * 10) / 10));
}

/** Direction A: whether automatic tight-height hugging should be skipped right now.
 * Always skip while the pointer is actively resizing; when keepManualHeight is enabled,
 * keep the height chosen by the user after manual resize until reset by mode change / toggle. */
export function shouldSkipTightHeight({ keepManualHeight = false, manualHeightKept = false, manualResizeActive = false } = {}) {
  if (manualResizeActive) return true;
  return !!(keepManualHeight && manualHeightKept);
}
