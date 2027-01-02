'use strict';
/* Instrumental-track heuristic for the Annie Lyric V2 integration.
 * Rule: after stripping timestamps/word tags and credit/meta lines (作词/作曲/编曲/Lyrics by/...),
 * a timed lyric is treated as instrumental when it has no meaningful lines, or <= 3 lines whose
 * visible characters total <= 20. Title hints are intentionally NOT used to relax the threshold
 * (a real song whose filename says 伴奏 but has one short line must not be misclassified).
 * Thresholds are constants for easy tuning. */
const INSTRUMENTAL_CHAR_LIMIT = 20;
const INSTRUMENTAL_LINE_LIMIT = 3;
const CREDIT_RE = /^(作词|作曲|编曲|词曲|词|曲|制作人|制作|混音|母带|录音室|录音师|录音棚|录音|配唱|和声|吉他|贝斯|鼓|键盘|弦乐|监制|出品人|出品|发行|策划|统筹|封面|文案|演唱|原唱|翻唱|OP|SP|音乐总监|项目统筹)\s*[:：]/i;
const CREDIT_EN_RE = /^(lyrics?|composed?|arranged?|produced?|mixed?|mastered?|written|vocals?|guitar|bass|drums?|keyboard|strings?|recorded|engineer|producer|music|words)\b/i;

function stripTags(text) { return String(text || '').replace(/<[^>]*>/g, '').replace(/\(\d+,\d+\)/g, ''); }
function extractTimedTexts(lrc) {
  const out = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const lead = /^((?:\[[^\]]+\])+)(.*)$/.exec(line); if (!lead) continue;
    const stamps = lead[1].match(/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g); if (!stamps || !stamps.length) continue;
    const text = stripTags(lead[2]).trim(); if (!text) continue;
    out.push(text);
  }
  return out;
}
function visibleChars(text) { try { return String(text || '').replace(/[\s\p{P}\p{S}]/gu, '').length; } catch { return String(text || '').replace(/\s/g, '').length; } }
function detectInstrumental({ lrc, id, title, duration } = {}) {
  if (!lrc || !String(lrc).trim()) return false;
  const timed = extractTimedTexts(lrc);
  if (!timed.length) return false;
  const meaningful = timed.filter((t) => !CREDIT_RE.test(t) && !CREDIT_EN_RE.test(t));
  if (meaningful.length === 0) return true; // only credits/placeholders
  const totalChars = meaningful.reduce((n, t) => n + visibleChars(t), 0);
  if (meaningful.length <= INSTRUMENTAL_LINE_LIMIT && totalChars <= INSTRUMENTAL_CHAR_LIMIT) return true;
  return false;
}
module.exports = { detectInstrumental, extractTimedTexts, visibleChars, INSTRUMENTAL_CHAR_LIMIT, INSTRUMENTAL_LINE_LIMIT };
