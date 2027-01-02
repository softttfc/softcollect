/* V2 clean-room DOM renderer: transparent stage, optional bilingual, three gradient modes, per-line auto-fit. */
import { wordProgress, planLineContent } from './engine/lrc-parser.js';
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export class IndependentLyricRenderer {
  constructor(viewEl, settings) {
    this.view = viewEl; this.settings = settings; this.lines = []; this.mode = 'classic'; this.lineNodes = new Map();
    this.nextTimer = null; this.currentLine = -1; this.currentNode = null; this.slots = []; this.slotIdx = [-1, -1]; this.prevLine = -1;
    this.styleVersion = 0; this.lastFit = 1; this.stage = viewEl.parentElement;
  }
  _cancelTimer() { if (this.nextTimer) { clearTimeout(this.nextTimer); this.nextTimer = null; } }
  _makeNode(index) {
    const line = this.lines[index]; if (!line) return null;
    const cached = this.lineNodes.get(index); if (cached) return cached;
    const s = this.settings, plan = planLineContent(line, s);
    const words = plan.words;
    const node = make('div', 'bl-line'); node.dataset.index = String(index);
    node.classList.toggle('has-inline', plan.inline);
    const main = make('div', 'bl-main'); node._mainEl = main; node._extras = []; node.appendChild(main);
    node._words = words; node._wordEls = []; node._fills = []; node._pcts = new Array(words.length).fill(-1);
    for (const word of words) {
      if (word.text === '') continue;
      const span = make('span', 'bl-word');
      const base = make('span', 'bl-word-base', word.text);
      const fill = make('span', 'bl-word-fill', word.text); fill.setAttribute('aria-hidden', 'true');
      span.append(base, fill); main.appendChild(span); node._wordEls.push(span); node._fills.push(fill);
    }
    for (const item of plan.secondary) {
      if (plan.inline) main.appendChild(make('span', `bl-inline-extra bl-inline-${item.kind}`, item.text));
      else { const ex = make('div', `bl-extra bl-${item.kind}`, item.text); node.appendChild(ex); node._extras.push(ex); }
    }
    node._styledVersion = -1; this.lineNodes.set(index, node); return node;
  }
  _styleWords(node) {
    if (!node || node._styledVersion === this.styleVersion) return;
    const s = this.settings; const g = s.gradientMode || 'line';
    const mid = s.sungMid || s.sungStart, end = s.sungEnd || s.sungStart;
    const grad = g === 'solid' ? `linear-gradient(90deg, ${s.sungStart}, ${s.sungStart})` : `linear-gradient(90deg, ${s.sungStart}, ${mid}, ${end})`;
    let total = 0; const widths = node._wordEls.map(el => { const w = el.offsetWidth; total += w; return w; });
    let offset = 0;
    for (let i = 0; i < node._fills.length; i++) {
      const f = node._fills[i]; f.style.backgroundImage = grad;
      if (g === 'line') { f.style.backgroundSize = `${Math.max(1, total)}px 100%`; f.style.backgroundPosition = `${-offset}px 0px`; f.style.backgroundRepeat = 'no-repeat'; }
      else { f.style.backgroundSize = '100% 100%'; f.style.backgroundPosition = '0px 0px'; }
      offset += widths[i];
    }
    node._styledVersion = this.styleVersion;
  }
  _paintNode(node, effectiveMs) {
    if (!node || !node._words) return; this._styleWords(node);
    for (let i = 0; i < node._words.length; i++) {
      const p = wordProgress(node._words[i], effectiveMs), pct = Math.round(p * 1000) / 10;
      if (pct === node._pcts[i]) continue; node._pcts[i] = pct;
      node._fills[i].style.clipPath = pct <= 0 ? 'inset(0 100% 0 0)' : pct >= 100 ? 'inset(0 0% 0 0)' : `inset(0 ${(100 - pct).toFixed(1)}% 0 0)`;
    }
  }
  _forceNode(node, value) {
    if (!node || !node._fills) return; this._styleWords(node);
    for (let i = 0; i < node._fills.length; i++) {
      const pct = value == null ? 0 : value * 100; node._pcts[i] = pct;
      node._fills[i].style.clipPath = pct <= 0 ? 'inset(0 100% 0 0)' : pct >= 100 ? 'inset(0 0% 0 0)' : `inset(0 ${(100 - pct).toFixed(1)}% 0 0)`;
    }
  }
  _resetNodeFont(node) { if (!node) return; node.style.fontSize = ''; node.style.removeProperty('--line-fit'); }
  _measureNode(node, fontSize, scale = 1) {
    if (!node) return { width: 0, height: 0 };
    const prevFont = node.style.fontSize, prevTransition = node.style.transition, prevFit = node.style.getPropertyValue('--line-fit');
    node.style.transition = 'none'; node.style.fontSize = `${fontSize}px`; node.style.removeProperty('--line-fit');
    const mainW = node._mainEl ? node._mainEl.scrollWidth : 0;
    const width = Math.max(node.scrollWidth, mainW, ...(node._extras || []).map(e => e.scrollWidth));
    const height = node.offsetHeight;
    node.style.fontSize = prevFont; node.style.transition = prevTransition;
    if (prevFit) node.style.setProperty('--line-fit', prevFit);
    return { width: width * scale, height: height * scale };
  }
  /** Natural dimensions of the rows currently shown, before the window-sized 5% breathing room. */
  measureContent() {
    const fs = Number(this.settings.fontSize) || 35, gap = Number(this.settings.lineGap) || 0;
    let sizes = [];
    if (this.mode === 'classic') {
      sizes = this.slots.map(el => el.firstElementChild).filter(Boolean)
        .map(node => this._measureNode(node, node.classList.contains('is-active') ? fs : fs * .70));
      if (!sizes.length && this.currentNode) sizes = [this._measureNode(this.currentNode, fs)];
    } else if (this.mode === 'multi') {
      const active = this.currentLine;
      const indices = active < 0 ? [0, 1, 2] : [active - 1, active, active + 1];
      for (const i of indices) {
        const node = this.lineNodes.get(i); if (!node) continue;
        sizes.push(this._measureNode(node, fs * .66, node.classList.contains('is-active') ? 1.04 : .95));
      }
    } else {
      let node = this.currentNode;
      if (!node && this.lines.length) node = this._makeNode(Math.max(0, this.currentLine));
      if (node) sizes = [this._measureNode(node, fs)];
    }
    if (!sizes.length) return { width: 0, height: 0 };
    return {
      width: Math.max(...sizes.map(s => s.width)),
      height: sizes.reduce((sum, s) => sum + s.height, 0) + gap * Math.max(0, sizes.length - 1)
    };
  }
  fitClassicGroup() {
    if (this.mode !== 'classic') return;
    const wrap = this.view.querySelector('.bl-classic'); if (!wrap) return;
    wrap.style.transform = '';
    const nodes = (this.slots || []).map((s) => s.firstElementChild).filter(Boolean);
    if (!nodes.length) return;
    // Classic mode uses ONE scaling mechanism (the wrap transform below). Clear any per-line font shrink
    // left by fitActiveLine() first, otherwise the group is measured at a smaller size and the factor goes
    // stale as soon as the inline font-size is reset by a later refit (seen with translation+romaji on).
    const active = this.currentNode && this.currentNode.isConnected ? this.currentNode : nodes.find((n) => n.classList.contains('is-active'));
    if (active) this._resetNodeFont(active);
    const cs = getComputedStyle(wrap);
    const gap = parseFloat(cs.rowGap || cs.gap || '0') || Number(this.settings.lineGap) || 0;
    const natural = nodes.reduce((sum, n) => sum + n.offsetHeight, 0) + gap * Math.max(0, nodes.length - 1);
    const avail = this.stage.clientHeight;
    const availW = this.view.clientWidth;
    if (!(natural > 0) || !(avail > 0) || !(availW > 0)) { this.lastClassicScale = 1; return; }
    // Horizontal natural width: active main + visible extras and the next line's main text, measured unclamped.
    let naturalW = 0;
    if (active) {
      naturalW = Math.max(this.measureUnclamped(active.querySelector('.bl-main')), ...[...active.querySelectorAll('.bl-extra')].map((e) => this.measureUnclamped(e)));
    }
    const nextNode = nodes.find((n) => n !== active && n.classList.contains('is-next'));
    if (nextNode) naturalW = Math.max(naturalW, this.measureUnclamped(nextNode.querySelector('.bl-main')));
    const factors = [];
    if (natural > avail - 2) factors.push((avail - 2) / natural);
    if (naturalW > availW - 2) factors.push((availW - 2) / naturalW);
    const factor = factors.length ? Math.max(0.3, Math.min(...factors)) : 1;
    this.lastClassicScale = factor;
    if (factor < 0.999) wrap.style.transform = `scale(${factor.toFixed(4)})`;
  }
  measureUnclamped(el) {
    if (!el) return 0;
    if (getComputedStyle(el).display === 'none') return 0;
    const pm = el.style.maxWidth, po = el.style.overflow, pw = el.style.whiteSpace;
    el.style.maxWidth = 'none'; el.style.overflow = 'visible'; el.style.whiteSpace = 'nowrap';
    const w = el.scrollWidth || el.getBoundingClientRect().width || 0;
    el.style.maxWidth = pm; el.style.overflow = po; el.style.whiteSpace = pw;
    return w;
  }
  scheduleClassicFit() {
    if (typeof requestAnimationFrame !== 'function') return;
    if (this._classicFitRaf) cancelAnimationFrame(this._classicFitRaf);
    this._classicFitRaf = requestAnimationFrame(() => { this._classicFitRaf = 0; this.fitClassicGroup(); });
  }
  fitActiveLine() {
    const node = this.currentNode; if (!node || !node._mainEl) { this.lastFit = 1; return; }
    this._resetNodeFont(node);
    const cs = getComputedStyle(node); const fs = parseFloat(cs.fontSize) || 0;
    const avail = this.view.clientWidth; if (!fs || avail <= 0) return;
    // Measure natural widths without max-width / overflow clamping, and include visible translation/romaji rows:
    // the whole node (main + extras) is scaled together so long translations never run past the window edge.
    const natural = Math.max(this.measureUnclamped(node._mainEl), ...(node._extras || []).map((e) => this.measureUnclamped(e)));
    if (natural > avail + 0.5) {
      const fit = Math.max(0.30, Math.min(1, avail / natural)); this.lastFit = fit;
      node.style.fontSize = `${Math.max(8, fs * fit)}px`; node.style.setProperty('--line-fit', fit.toFixed(4)); this.styleVersion++; this._styleWords(node); this._paintNode(node, this._lastMs || 0);
    } else { this.lastFit = 1; node.style.setProperty('--line-fit', '1'); }
  }
  refit() { this.styleVersion++; for (const [, node] of this.lineNodes) { node._styledVersion = -1; this._resetNodeFont(node); } this.fitActiveLine(); this.fitClassicGroup(); this.scheduleClassicFit(); }
  setLines(lines) {
    this._cancelTimer(); this.lines = lines || []; this.lineNodes.clear(); this.currentLine = -1; this.prevLine = -1; this.currentNode = null; this._build(this.mode);
  }
  setMode(mode, sample) { this.mode = mode; this._cancelTimer(); this.prevLine = -1; this.currentLine = -1; this.currentNode = null; this._build(mode); if (sample) this.onLineChange(sample.lineIndex, -1, true, sample.effectiveMs); }
  _build(mode) {
    this._cancelTimer(); this.view.innerHTML = ''; this.view.className = `bl-view bl-mode-${mode}`; this.lastClassicScale = 1;
    this.slots = []; this.slotIdx = [-1, -1]; this.trackEl = null; this.multiViewport = null; this.singleSlot = null;
    if (!this.lines.length) { return; }
    if (mode === 'classic') {
      const wrap = make('div', 'bl-classic'); const top = make('div', 'bl-slot bl-slot-top'), bottom = make('div', 'bl-slot bl-slot-bottom');
      wrap.append(top, bottom); this.view.appendChild(wrap); this.slots = [top, bottom]; this._setSlot(0, 0, 'next'); this._setSlot(1, 1, 'next'); this.slotIdx = [0, 1];
    } else if (mode === 'multi') {
      const vp = make('div', 'bl-multi-viewport'), track = make('div', 'bl-multi-track');
      const lead = make('div', 'bl-multi-spacer'), tail = make('div', 'bl-multi-spacer'); track.append(lead);
      for (let i = 0; i < this.lines.length; i++) track.appendChild(this._makeNode(i)); track.append(tail);
      vp.appendChild(track); this.view.appendChild(vp); this.multiViewport = vp; this.trackEl = track; this.leadSpacer = lead; this._positionMulti(-1, true);
    } else { this.singleSlot = make('div', 'bl-single-slot'); this.view.appendChild(this.singleSlot); }
  }
  _setSlot(slot, index, state) {
    const el = this.slots[slot]; el.replaceChildren(); el.className = `bl-slot ${slot === 0 ? 'bl-slot-top' : 'bl-slot-bottom'}`; this.slotIdx[slot] = index;
    if (index < 0 || index >= this.lines.length) return;
    const node = this._makeNode(index); this._resetNodeFont(node); node.classList.remove('is-active', 'is-next', 'is-past'); if (state) node.classList.add(`is-${state}`); el.appendChild(node);
  }
  _positionMulti(activeIndex, instant) {
    if (!this.multiViewport || !this.trackEl) return; const node = this.lineNodes.get(Math.max(0, activeIndex)); if (!node) return;
    const vh = this.multiViewport.clientHeight; const y = Math.max(0, node.offsetTop + node.offsetHeight / 2 - vh * 0.5);
    if (instant || vh === 0) this.trackEl.style.transition = 'none'; this.trackEl.style.transform = `translate3d(0, ${-y}px, 0)`;
    if (instant || this.trackEl.style.transition === 'none') requestAnimationFrame(() => { if (this.trackEl) this.trackEl.style.transition = ''; });
  }
  onLineChange(next, prev, instant = false, effectiveMs = 0) {
    this._lastMs = effectiveMs; if (!this.lines.length) return; this.currentLine = next;
    if (this.mode === 'classic') {
      if (next < 0) { this._cancelTimer(); this.prevLine = -1; this._setSlot(0, 0, 'next'); this._setSlot(1, 1, 'next'); this.currentNode = null; return; }
      if (instant || prev < 0 || next !== prev + 1 || !this.slotIdx.includes(next)) {
        this._cancelTimer(); this._setSlot(0, next, 'active'); this._setSlot(1, next + 1, 'next'); this.prevLine = next; this.currentNode = this.lineNodes.get(next); this._paintNode(this.currentNode, effectiveMs); this.fitActiveLine(); this.fitClassicGroup(); return;
      }
      const activeSlot = this.slotIdx.indexOf(next); if (activeSlot < 0) { this.prevLine = next; return; }
      const oldSlot = 1 - activeSlot, oldNode = this.slots[oldSlot].firstElementChild;
      if (oldNode) { oldNode.classList.remove('is-active', 'is-next'); oldNode.classList.add('is-past'); this._resetNodeFont(oldNode); this._forceNode(oldNode, 1); }
      const activeNode = this.slots[activeSlot].firstElementChild; activeNode.classList.remove('is-next', 'is-past'); activeNode.classList.add('is-active'); this._resetNodeFont(activeNode);
      this.currentNode = activeNode; this._paintNode(activeNode, effectiveMs); this.fitActiveLine(); this.fitClassicGroup(); this.prevLine = next;
      const stillNext = next + 1; if (this.slotIdx[oldSlot] === stillNext) return;
      this._cancelTimer(); this.nextTimer = setTimeout(() => { this.nextTimer = null; if (this.currentLine !== next || !this.slots[oldSlot]) return; this._setSlot(oldSlot, stillNext, 'next'); this.fitClassicGroup(); if (typeof this.onAfterLayout === 'function') this.onAfterLayout(); }, 220);
    } else if (this.mode === 'multi') {
      for (const [i, node] of this.lineNodes) {
        if (i !== next) this._resetNodeFont(node); node.classList.toggle('is-active', i === next); node.classList.toggle('is-past', next >= 0 && i < next); node.classList.toggle('is-next', i === next + 1);
        if (next >= 0 && i < next) this._forceNode(node, 1); else if (i === next) this._paintNode(node, effectiveMs); else this._forceNode(node, 0);
      }
      this.currentNode = next >= 0 ? this.lineNodes.get(next) : null; this._positionMulti(next, instant || prev < 0 || Math.abs(next - prev) !== 1); this.fitActiveLine();
    } else {
      this.singleSlot.replaceChildren(); for (const node of this.lineNodes.values()) this._resetNodeFont(node); this.currentNode = null;
      const index = Math.max(0, next), node = this._makeNode(index); node.classList.remove('is-active', 'is-next', 'is-past'); if (next >= 0) node.classList.add('is-active'); this.singleSlot.appendChild(node); this.currentNode = next >= 0 ? node : null; if (this.currentNode) { this._paintNode(this.currentNode, effectiveMs); this.fitActiveLine(); }
    }
  }
  update(sample) { this._lastMs = sample.effectiveMs; if (this.currentNode) this._paintNode(this.currentNode, sample.effectiveMs); }
  refreshPosition(sample) {
    this._lastMs = sample.effectiveMs;
    if (this.mode === 'multi') { for (const [i, node] of this.lineNodes) { if (sample.lineIndex >= 0 && i < sample.lineIndex) this._forceNode(node, 1); else if (i === sample.lineIndex) this._paintNode(node, sample.effectiveMs); else this._forceNode(node, 0); } this._positionMulti(sample.lineIndex, true); this.fitActiveLine(); }
    else if (this.currentNode) { this._paintNode(this.currentNode, sample.effectiveMs); this.fitActiveLine(); }
  }
  getMetrics() { return { domNodes: this.view.querySelectorAll('*').length, wordNodes: this.view.querySelectorAll('.bl-word').length, cachedLineNodes: this.lineNodes.size, lineFit: this.lastFit, classicScale: this.lastClassicScale == null ? 1 : this.lastClassicScale }; }
  dispose() { this._cancelTimer(); this.lineNodes.clear(); this.view.innerHTML = ''; }
}
