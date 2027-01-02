/* Clean-room transport clock: hostile to drift, not hostile to rAF. */
import { findLine } from './lrc-parser.js';

export class LyricTimeline {
  constructor({ now = () => performance.now(), resyncThresholdMs = 45 } = {}) {
    this.now = now; this.resyncThresholdMs = resyncThresholdMs;
    this.lines = []; this.durationMs = 0; this.metaOffsetMs = 0; this.userOffsetMs = 0;
    this.playing = false; this.rate = 1; this.anchorRawMs = 0; this.anchorAt = now();
    this.lineIndex = -1; this.lastDriftMs = 0; this.resyncCount = 0; this.clockCount = 0;
    this.listeners = new Set();
  }
  onLineChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emitLine(force = false) {
    const next = findLine(this.lines, this._effectiveMs());
    if (force || next !== this.lineIndex) { const prev = this.lineIndex; this.lineIndex = next; for (const fn of this.listeners) fn(next, prev); }
  }
  setLyrics({ lines, durationMs, metaOffsetMs = 0 }) {
    this.playing = false; this.lines = lines; this.durationMs = durationMs; this.metaOffsetMs = metaOffsetMs; this.anchorRawMs = 0; this.anchorAt = this.now(); this.lineIndex = -1; this._emitLine(true);
  }
  _rawMs() { return this.playing ? this.anchorRawMs + (this.now() - this.anchorAt) * this.rate : this.anchorRawMs; }
  _effectiveMs() { return this._rawMs() + this.metaOffsetMs + this.userOffsetMs; }
  play(positionMs, rate = this.rate) {
    this.rate = rate; this.anchorRawMs = Math.max(0, Number(positionMs) || 0); this.anchorAt = this.now(); this.playing = true; this._emitLine(true);
  }
  pause() { if (!this.playing) return; this.anchorRawMs = this._rawMs(); this.anchorAt = this.now(); this.playing = false; }
  seek(positionMs) { const raw = Math.max(0, Number(positionMs) || 0); this.anchorRawMs = raw; this.anchorAt = this.now(); this._emitLine(); }
  setRate(rate) { this.anchorRawMs = this._rawMs(); this.anchorAt = this.now(); this.rate = Math.max(0.25, Math.min(4, Number(rate) || 1)); }
  setUserOffset(ms) { this.userOffsetMs = Number(ms) || 0; this._emitLine(); }
  /** Low-rate authoritative engine position. Small jitter is ignored; real drift is snapped. */
  sync(positionMs) {
    if (!this.playing) return false;
    this.clockCount++;
    const host = Math.max(0, Number(positionMs) || 0);
    const drift = host - this._rawMs();
    this.lastDriftMs = drift;
    let snapped = false;
    if (Math.abs(drift) > this.resyncThresholdMs) {
      this.anchorRawMs = host; this.anchorAt = this.now(); this.resyncCount++; snapped = true;
    }
    this._emitLine();
    return snapped;
  }
  sample() {
    // Projected playback must advance lines even when no host clock or drift snap arrives.
    this._emitLine();
    const rawMs = this._rawMs(), effectiveMs = rawMs + this.metaOffsetMs + this.userOffsetMs;
    return { rawMs, effectiveMs, lineIndex: this.lineIndex, playing: this.playing, rate: this.rate };
  }
}
