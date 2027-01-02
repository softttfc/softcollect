/*
 * Independent lyric parser for the clean-room variant.
 * Formats: plain LRC, enhanced LRC with absolute word timestamps
 * (<mm:ss.xx>), AWLRC with relative start/duration (<start,duration>).
 */
const BRACKET = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const ABS_WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const REL_WORD = /<(\d+),(\d+)>/g;

function fracToMs(f) {
  if (!f) return 0;
  if (f.length === 1) return Number(f) * 100;
  if (f.length === 2) return Number(f) * 10;
  return Number(f.slice(0, 3));
}
function stampMs(mm, ss, frac) { return Number(mm) * 60000 + Number(ss) * 1000 + fracToMs(frac); }
function parseTags(prefix) {
  const out = []; BRACKET.lastIndex = 0; let m;
  while ((m = BRACKET.exec(prefix))) out.push({ ms: stampMs(m[1], m[2], m[3]), raw: m[0] });
  return out;
}

/** Reads word tags without losing spaces or characters between them. */
function extractWords(rawText, lineStartMs, nextLineStartMs, fallbackEndMs) {
  REL_WORD.lastIndex = 0;
  const relative = REL_WORD.test(rawText);
  const rx = relative ? REL_WORD : ABS_WORD;
  rx.lastIndex = 0;
  const hits = []; let m;
  while ((m = rx.exec(rawText))) {
    const start = relative ? lineStartMs + Number(m[1]) : stampMs(m[1], m[2], m[3]);
    hits.push({ matchStart: m.index, tagEnd: rx.lastIndex, start, duration: relative ? Number(m[2]) : null });
  }
  if (!hits.length) return { words: null, plain: rawText.trim() };
  const words = [];
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const endOfText = i + 1 < hits.length ? hits[i + 1].matchStart : rawText.length;
    const text = rawText.slice(h.tagEnd, endOfText);
    if (!text) continue;
    const fallbackNext = i + 1 < hits.length ? hits[i + 1].start : Infinity;
    const end = h.duration != null ? h.start + h.duration : Math.min(nextLineStartMs, fallbackNext);
    words.push({ text, startMs: h.start, endMs: Math.max(h.start + 30, end || fallbackEndMs || h.start + 600) });
  }
  return { words: words.length ? words : null, plain: rawText.replace(rx, '').trim() };
}

function parseTrackBody(text) {
  const entries = []; let offsetMs = 0;
  const meta = {};
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const trimmed = raw.trim(); if (!trimmed) continue;
    const metaMatch = /^\[(ti|ar|al|by|offset):([^\]]*)\]$/i.exec(trimmed);
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase(); const value = metaMatch[2].trim();
      meta[key] = value;
      if (key === 'offset') { const n = parseInt(value, 10); if (Number.isFinite(n)) offsetMs = n; }
      continue;
    }
    const lead = /^((?:\[[^\]]+\])+)(.*)$/.exec(trimmed);
    if (!lead) continue;
    const stamps = parseTags(lead[1]); if (!stamps.length) continue;
    const body = lead[2]; if (!body.trim()) continue;
    for (const stamp of stamps) entries.push({ ms: stamp.ms, rawText: body, rawTag: stamp.raw });
  }
  entries.sort((a, b) => a.ms - b.ms);
  // A second body at the exact same timestamp is treated as an inline translation.
  const unique = [];
  for (const e of entries) {
    const prev = unique[unique.length - 1];
    if (prev && prev.startMs === e.ms) {
      const txt = e.rawText.replace(ABS_WORD, '').replace(REL_WORD, '').trim();
      if (txt && txt !== prev.text) prev.inlineTranslation = prev.inlineTranslation ? prev.inlineTranslation + ' / ' + txt : txt;
    } else unique.push({ startMs: e.ms, rawText: e.rawText });
  }
  const lines = unique.map((u, i) => {
    const next = i + 1 < unique.length ? unique[i + 1].startMs : Infinity;
    const fallback = Math.min(next, u.startMs + Math.max(800, u.rawText.length * 180));
    const w = extractWords(u.rawText, u.startMs, next, fallback);
    const endMs = Math.min(next, Math.max(...(w.words ? w.words.map(x => x.endMs) : [fallback]), u.startMs + 200));
    return { index: i, startMs: u.startMs, endMs: Number.isFinite(endMs) ? endMs : u.startMs + 2000, text: w.plain, words: w.words, translation: '', romaji: '', inlineTranslation: u.inlineTranslation || '' };
  });
  // Remove word tags from plain text when no word timestamps were found.
  return { lines, offsetMs, meta };
}

/** Plain translation / romaji tracks are matched by timestamp to the main lines. */
function attachExtended(lines, extended, key) {
  if (!extended) return;
  const exact = new Map(); for (const line of lines) exact.set(Math.round(line.startMs / 10), line);
  for (const raw of String(extended).split(/\r\n|\r|\n/)) {
    const lead = /^\s*((?:\[[^\]]+\])+)(.*)$/.exec(raw); if (!lead) continue;
    const body = lead[2].trim(); if (!body || body === '//') continue;
    for (const st of parseTags(lead[1])) {
      const line = exact.get(Math.round(st.ms / 10));
      if (line) line[key] = line[key] ? line[key] + ' / ' + body : body;
    }
  }
}

export function parseLyrics({ lrc = '', tlyric = '', rlyric = '', metaOffsetMs = 0 } = {}) {
  const parsed = parseTrackBody(lrc);
  attachExtended(parsed.lines, tlyric, 'translation');
  attachExtended(parsed.lines, rlyric, 'romaji');
  for (const line of parsed.lines) {
    if (!line.translation && line.inlineTranslation) line.translation = line.inlineTranslation;
    delete line.inlineTranslation;
  }
  return { lines: parsed.lines, offsetMs: parsed.offsetMs + metaOffsetMs, meta: parsed.meta };
}

export function findLine(lines, effectiveMs) {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].startMs <= effectiveMs) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

export function wordProgress(word, effectiveMs) {
  const span = Math.max(1, word.endMs - word.startMs);
  return Math.max(0, Math.min(1, (effectiveMs - word.startMs) / span));
}

/** 一行歌词的内容排布计划：主文本/逐字词序列 + 副语言条目及其摆放方式（block 上下分行 / inline 同排内联）。 */
export function planLineContent(line, settings = {}) {
  const s = settings || {};
  const hasT = !!(s.showTranslation && line && line.translation);
  const swapped = hasT && !!s.swapLanguages;
  const primaryText = line ? String((swapped ? line.translation : line.text) || '') : '';
  const words = line && (!swapped && line.words && line.words.length)
    ? line.words
    : [{ text: primaryText, startMs: line ? line.startMs : 0, endMs: line ? Math.max(line.startMs + 300, line.endMs) : 300 }];
  const secondary = [];
  if (hasT) {
    const tText = swapped ? line.text : line.translation;
    if (tText) secondary.push({ text: String(tText), kind: 'translation' });
  }
  if (s.showRomaji && line && line.romaji) secondary.push({ text: String(line.romaji), kind: 'romaji' });
  return { primaryText, words, secondary, inline: !!s.inlineSecondary && secondary.length > 0 };
}
