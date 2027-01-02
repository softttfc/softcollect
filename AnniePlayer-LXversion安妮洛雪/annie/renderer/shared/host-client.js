/* Shared transport for the prototype. Electron harness and direct browser preview implement the same messages. */
import { FIXTURES } from './fixtures.js';

export function createHostClient(handlers) {
  if (window.__lyricHost) {
    const off = window.__lyricHost.onEvent((event) => {
      if (handlers.onEvent) handlers.onEvent(event);
      if (event.type === 'snapshot' && handlers.onSnapshot) handlers.onSnapshot(event);
      else if (event.type === 'clock' && handlers.onClock) handlers.onClock(event);
    });
    window.__lyricHost.ready();
    return { kind: 'electron', send: (cmd, payload) => window.__lyricHost.send(cmd, payload || {}), dispose: off };
  }
  document.documentElement.classList.add('standalone');
  const params = new URLSearchParams(location.search);
  const now = () => performance.now();
  const state = {
    trackIndex: Math.max(0, Math.min(FIXTURES.length - 1, Number(params.get('track')) || 0)),
    playing: params.get('paused') !== '1', rate: 1, basePos: Number(params.get('pos')) || 0, baseAt: now(),
    mode: params.get('mode') || 'classic', locked: false, visible: true, offsetMs: 0, revision: 0
  };
  const positionAt = (t = now()) => state.playing ? state.basePos + (t - state.baseAt) * state.rate : state.basePos;
  function snapshot(reason) { return { type: 'snapshot', revision: ++state.revision, reason, track: FIXTURES[state.trackIndex], trackIndex: state.trackIndex, trackCount: FIXTURES.length, position: positionAt(), playing: state.playing, rate: state.rate, offsetMs: state.offsetMs, mode: state.mode, locked: state.locked, visible: state.visible }; }
  function emit(reason) { handlers.onSnapshot && handlers.onSnapshot(snapshot(reason)); }
  function setPlaying(next) { const pos = positionAt(); state.basePos = pos; state.baseAt = now(); state.playing = next; }
  function advance(delta) { state.trackIndex = (state.trackIndex + delta + FIXTURES.length) % FIXTURES.length; state.basePos = 0; state.baseAt = now(); }
  let timer = setInterval(() => {
    if (!state.visible) return;
    let p = positionAt();
    if (state.playing && p >= FIXTURES[state.trackIndex].duration) { advance(1); p = 0; emit('track'); return; }
    if (state.playing && handlers.onClock) handlers.onClock({ type: 'clock', position: p, playing: true, rate: state.rate });
  }, 250);
  function command(cmd, payload = {}) {
    if (cmd === 'transport') {
      const a = payload.action; const p = Math.max(0, Math.min(FIXTURES[state.trackIndex].duration, positionAt()));
      if (a === 'toggle') setPlaying(!state.playing);
      else if (a === 'next') advance(1);
      else if (a === 'prev') advance(-1);
      else if (a === 'seek') { state.basePos = Math.max(0, Math.min(FIXTURES[state.trackIndex].duration, Number(payload.value) || 0)); state.baseAt = now(); }
      else if (a === 'rate') { const old = positionAt(); state.basePos = old; state.baseAt = now(); state.rate = payload.value; }
      emit('transport');
    } else if (cmd === 'set-mode') { state.mode = payload.mode; emit('mode'); }
    else if (cmd === 'set-lock') { state.locked = !!payload.locked; emit('lock'); }
    else if (cmd === 'set-offset') { state.offsetMs = Number(payload.value) || 0; emit('offset'); }
    else if (cmd === 'set-track') { state.trackIndex = Math.max(0, Math.min(FIXTURES.length - 1, payload.index | 0)); state.basePos = 0; state.baseAt = now(); emit('track'); }
    else if (cmd === 'close') { state.visible = false; emit('hide'); }
    else if (cmd === 'show') { state.visible = true; emit('show'); }
    else if (cmd === 'opacity') { window.dispatchEvent(new CustomEvent('lyric-window-opacity', { detail: payload.value })); }
  }
  const onMessage = (event) => { if (event.data && event.data.__lyricLab) command(event.data.cmd, event.data.payload); };
  window.addEventListener('message', onMessage);
  setTimeout(() => emit('init'), 0);
  return { kind: 'preview', send: command, dispose() { clearInterval(timer); window.removeEventListener('message', onMessage); } };
}
