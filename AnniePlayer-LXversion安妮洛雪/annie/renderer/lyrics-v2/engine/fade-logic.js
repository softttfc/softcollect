/* Pure visual-state rules for the Lyric V2 fade layer (v0.1.31).
 * Priority: visible controls > pointer inside window > paused > normal.
 * Kept free of DOM/Electron APIs so node --test can cover every boundary. */

export const DEFAULT_HOVER_OPACITY = 0.08;
export const DEFAULT_PAUSE_OPACITY = 0.20;

export function normalizeFadeOpacity(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

export function resolveFadeState({
  controlsVisible = false,
  pointerInside = false,
  playing = null,
  hoverOpacity = DEFAULT_HOVER_OPACITY,
  pauseOpacity = DEFAULT_PAUSE_OPACITY,
} = {}) {
  const hover = normalizeFadeOpacity(hoverOpacity, DEFAULT_HOVER_OPACITY);
  const pause = normalizeFadeOpacity(pauseOpacity, DEFAULT_PAUSE_OPACITY);
  if (controlsVisible) return { mode: 'controls', opacity: 1, fadeClass: '' };
  const paused = playing === false;
  if (pointerInside) return { mode: 'hover', opacity: paused ? Math.min(pause, hover) : hover, fadeClass: 'fade-hover' };
  if (paused) return { mode: 'pause', opacity: pause, fadeClass: 'fade-pause' };
  return { mode: 'normal', opacity: 1, fadeClass: '' };
}
