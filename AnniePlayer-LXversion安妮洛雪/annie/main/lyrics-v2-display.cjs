'use strict';
/* Pure display-topology helpers for the Lyric V2 overlay window.
 * No Electron imports: every function takes Electron-Display-like objects
 * ({ id, workArea: { x, y, width, height } }) so the recovery rules can be unit-tested
 * without a desktop. Used by lyrics-v2.js (v0.1.27 multi-display auto-recovery). */

function isRect(r) {
  return !!r && Number.isFinite(Number(r.x)) && Number.isFinite(Number(r.y)) && Number.isFinite(Number(r.width)) && Number.isFinite(Number(r.height)) && Number(r.width) > 0 && Number(r.height) > 0;
}
function normRect(r) { return { x: Math.round(Number(r.x)), y: Math.round(Number(r.y)), width: Math.round(Number(r.width)), height: Math.round(Number(r.height)) }; }
function workAreaOf(display) { return display && isRect(display.workArea) ? normRect(display.workArea) : null; }
function displayIdOf(display) { return display && display.id != null ? String(display.id) : ''; }

function intersectionArea(a, b) {
  if (!isRect(a) || !isRect(b)) return 0;
  const w = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return w * h;
}
function sameWorkArea(a, b) {
  return !!a && !!b && Number(a.x) === Number(b.x) && Number(a.y) === Number(b.y) && Number(a.width) === Number(b.width) && Number(a.height) === Number(b.height);
}

/** Persisted identity of a display: id first, work-area geometry as a fallback across reboots. */
function recordOf(display) {
  const wa = workAreaOf(display);
  if (!wa) return null;
  return { id: displayIdOf(display), workArea: wa };
}

/** Find the display referenced by a saved record. Electron display ids can change between sessions,
 *  so a work-area geometry match is accepted when the id is gone. */
function findRecordedDisplay(displays, record) {
  if (!record || !Array.isArray(displays)) return null;
  if (record.id != null && record.id !== '') {
    const byId = displays.find((d) => d && d.workArea && displayIdOf(d) === String(record.id));
    if (byId) return byId;
  }
  if (record.workArea) {
    const byArea = displays.find((d) => d && d.workArea && sameWorkArea(d.workArea, record.workArea));
    if (byArea) return byArea;
  }
  return null;
}

/** Display with the largest overlap with bounds; ties keep the earlier display. */
function overlapDisplay(displays, bounds) {
  let best = null, bestArea = 0;
  for (const d of displays) {
    if (!d || !d.workArea) continue;
    const area = intersectionArea(bounds, d.workArea);
    if (area > bestArea) { bestArea = area; best = d; }
  }
  return best;
}

/** Display nearest to the window's centre (distance to the work-area rectangle), falling back to the first. */
function nearestDisplay(displays, bounds) {
  const list = (Array.isArray(displays) ? displays : []).filter((d) => d && d.workArea);
  if (!list.length) return null;
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
  let best = null, bestDist = Infinity;
  for (const d of list) {
    const wa = d.workArea;
    const dx = cx - Math.max(wa.x, Math.min(wa.x + wa.width, cx));
    const dy = cy - Math.max(wa.y, Math.min(wa.y + wa.height, cy));
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) { bestDist = dist; best = d; }
  }
  return best || list[0];
}

function visibleRatio(bounds, workArea) {
  if (!isRect(bounds) || !isRect(workArea)) return 0;
  return intersectionArea(bounds, workArea) / Math.max(1, bounds.width * bounds.height);
}

/** Clamp size and position into the work area, keeping the window's top-left as close as possible. */
function clampRectToWorkArea(bounds, workArea) {
  const wa = normRect(workArea);
  const width = Math.max(1, Math.min(Math.round(bounds.width), wa.width));
  const height = Math.max(1, Math.min(Math.round(bounds.height), wa.height));
  const x = Math.min(wa.x + wa.width - width, Math.max(wa.x, Math.round(bounds.x)));
  const y = Math.min(wa.y + wa.height - height, Math.max(wa.y, Math.round(bounds.y)));
  return { x: Math.round(x), y: Math.round(y), width, height };
}

/**
 * Decide where a lyric window should live after a display was removed or changed.
 * - If the recorded display is still connected, the window belongs to it.
 * - Otherwise the display with the largest overlap wins, then the nearest display, then primary.
 * - If less than `minVisible` of the window is inside the target work area, re-centre it there
 *   (a display that disappeared must not leave the lyrics parked at an invisible corner);
 *   otherwise only clamp the rectangle into the work area.
 * Returns { bounds, display, displayId, workArea, changed, relocated, reason } or null when there are no displays.
 */
function recoverBounds({ displays, bounds, record, primaryId, minVisible = 0.35 } = {}) {
  const list = (Array.isArray(displays) ? displays : []).filter((d) => d && d.workArea);
  if (!list.length || !isRect(bounds)) return null;
  const primary = list.find((d) => displayIdOf(d) === String(primaryId)) || list[0];
  let target = findRecordedDisplay(list, record);
  let reason = 'recorded';
  if (!target) { target = overlapDisplay(list, bounds); if (target) reason = 'overlap'; }
  if (!target) { target = nearestDisplay(list, bounds) || primary; reason = 'nearest'; }
  const wa = normRect(target.workArea);
  const ratio = visibleRatio(bounds, wa);
  const limit = Math.max(0, Math.min(0.9, Number(minVisible) || 0));
  let next;
  if (ratio < limit) {
    const width = Math.max(1, Math.min(Math.round(bounds.width), wa.width));
    const height = Math.max(1, Math.min(Math.round(bounds.height), wa.height));
    next = clampRectToWorkArea({ x: Math.round(wa.x + (wa.width - width) / 2), y: Math.round(wa.y + (wa.height - height) / 2), width, height }, wa);
  } else {
    next = clampRectToWorkArea(bounds, wa);
  }
  const changed = next.x !== Math.round(bounds.x) || next.y !== Math.round(bounds.y) || next.width !== Math.round(bounds.width) || next.height !== Math.round(bounds.height);
  return { bounds: next, display: target, displayId: displayIdOf(target), workArea: wa, changed, relocated: ratio < limit, reason, visibleRatio: ratio };
}

module.exports = { isRect, workAreaOf, displayIdOf, intersectionArea, recordOf, findRecordedDisplay, overlapDisplay, nearestDisplay, visibleRatio, clampRectToWorkArea, recoverBounds };
