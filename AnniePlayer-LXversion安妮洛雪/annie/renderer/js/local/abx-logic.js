/* A/B 音质对比与 ABX 盲听纯逻辑（UMD：浏览器挂 window.abxLogic，CI 纯 Node 可直接 require 单测）。
 * 不依赖 DOM / Electron / 第三方包。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.abxLogic = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var AUDIO_EXT_RE = /\.(flac|mp3|wav|ape|m4a|aac|alac|aiff?|ogg|opus|wma|tta|wv|mka|dsf|dff)$/i;

  function isLocalAudioFile(p) {
    if (typeof p !== 'string') return false;
    var s = p.trim();
    if (s.length < 4) return false;
    if (/^(https?|data|blob):/i.test(s)) return false;
    if (/#[a-z]/i.test(s) || s.indexOf('#cue') >= 0 || s.indexOf('#iso') >= 0) return false; // 排除 CUE/ISO 虚拟轨
    return AUDIO_EXT_RE.test(s);
  }

  function clampNum(v, lo, hi, fallback) {
    var n = Number(v);
    if (v === '' || v == null || !Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  /** B 相对 A 的响度补偿 dB 转线性增益（±12dB 恰在引擎 0.05–4.0 范围内）。 */
  function loudGainFromDb(db) { return Math.pow(10, clampNum(db, -12, 12, 0) / 20); }
  function clampFadeSec(v) { return clampNum(v, 0, 0.5, 0.05); }

  /** 计算插值后的实时播放位置（与 player.js startProgressInterp 同源：posAt 2 秒有效期保护）。 */
  function currentPositionOf(posState, nowMs) {
    var base = Number(posState && posState.position);
    if (!Number.isFinite(base) || base < 0) base = 0;
    if (posState && posState.playing && Number.isFinite(Number(posState.posAt))) {
      var dt = (Number(nowMs) - Number(posState.posAt)) / 1000;
      if (dt >= 0 && dt <= 2) base += dt;
    }
    return Math.max(0, base);
  }

  /** 规划一次同流 A/B 切换请求参数（不静默回退普通 Play，参数全部前端预校验）。 */
  function planAbSwitch(opts) {
    var o = opts || {};
    var path = String(o.path || '').trim();
    if (!isLocalAudioFile(path)) return { ok: false, error: '音源必须是本机音频文件（不支持 http 流媒体或 CUE/ISO 虚拟分轨）' };
    if (o.target !== 'A' && o.target !== 'B') return { ok: false, error: '目标槽位必须是 A 或 B' };
    var off = Math.max(0, Number(o.currentPosSec) || 0);
    var dur = Number(o.durationSec);
    if (!Number.isFinite(dur) || dur <= 0) dur = 0;
    var clamped = false;
    if (dur > 0 && off >= dur - 0.25) { off = Math.max(0, dur - 0.5); clamped = true; }
    return {
      ok: true,
      path: path,
      offsetSec: Math.round(off * 1000) / 1000,
      fadeSec: clampFadeSec(o.fadeSec),
      loudGain: o.target === 'B' ? loudGainFromDb(o.bGainDb) : 1,
      clamped: clamped,
      target: o.target
    };
  }

  function normalizeLoopRange(loopStart, loopEnd, durationSec) {
    var ls = clampNum(loopStart, 0, 1e7, 0);
    var le = Number(loopEnd);
    if (loopEnd === '' || loopEnd == null || !Number.isFinite(le)) return { ok: false, error: '片段终点请填写有效秒数' };
    var dur = Number(durationSec);
    if (Number.isFinite(dur) && dur > 0 && le > dur) le = dur;
    if (!(le > ls + 0.5)) return { ok: false, error: '循环片段至少 0.5 秒（终点需大于起点 0.5 秒以上）' };
    return { ok: true, loopStart: Math.round(ls * 10) / 10, loopEnd: Math.round(le * 10) / 10 };
  }

  function shouldLoopJump(opts) {
    var o = opts || {};
    var ls = Number(o.loopStart), le = Number(o.loopEnd), p = Number(o.posSec);
    return !!o.loopOn && Number.isFinite(ls) && Number.isFinite(le) && Number.isFinite(p) && le > ls + 0.5 && p >= le;
  }

  /* ---------------- ABX 盲听状态机（不可变返回，不原地修改） ---------------- */
  function createAbxState() {
    return { round: 0, total: 0, correct: 0, currentX: null, lastAnswer: null, recent: [] };
  }

  /** 抽取本轮未知样本 X（独立 50/50，附加「连续 4 次同字母后强制交替」的受限随机保护）。 */
  function nextAbxTrial(state, rng) {
    var s = state || createAbxState();
    var r = typeof rng === 'function' ? Number(rng()) : Math.random();
    if (!Number.isFinite(r)) r = 0.5;
    var x = r < 0.5 ? 'A' : 'B';
    var rec = Array.isArray(s.recent) ? s.recent.slice(-8) : [];
    var last4 = rec.slice(-4);
    if (last4.length === 4 && last4.every(function (v) { return v === 'A'; })) x = 'B';
    else if (last4.length === 4 && last4.every(function (v) { return v === 'B'; })) x = 'A';
    rec.push(x); rec = rec.slice(-8);
    return { round: s.round || 0, total: s.total || 0, correct: s.correct || 0, currentX: x, lastAnswer: null, recent: rec };
  }

  /** 投票「X 是 A / B」。每题只能投一次；未抽 X 或重复投票返回 ok:false 且原状态不变。 */
  function voteAbx(state, picked) {
    var s = state || createAbxState();
    if (picked !== 'A' && picked !== 'B') return { ok: false, error: '投票选项必须是 A 或 B', state: s };
    if (!s.currentX) return { ok: false, error: '请先点「换一个新 X」或「试听 X」抽取本轮样本', state: s };
    if (s.lastAnswer) return { ok: false, error: '本题已投过票，请点击「换一个新 X / 下一题」继续', state: s };
    var right = picked === s.currentX;
    var next = {
      round: (s.round || 0) + 1,
      total: (s.total || 0) + 1,
      correct: (s.correct || 0) + (right ? 1 : 0),
      currentX: s.currentX,
      lastAnswer: { picked: picked, xWas: s.currentX, correct: right },
      recent: Array.isArray(s.recent) ? s.recent.slice(-8) : []
    };
    return { ok: true, state: next };
  }

  /** 精确单边二项检验 P(X >= k | n, p=0.5)（递推概率序列避免组合数溢出，n≤1000）。 */
  function binomialPValue(k, n) {
    n = Math.floor(Number(n)); k = Math.floor(Number(k));
    if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k) || k <= 0) return 1;
    if (k > n) return 0;
    if (n > 1000) n = 1000;
    if (k > n) return 0;
    var probs = new Array(n + 1);
    var p = Math.pow(0.5, n);
    probs[0] = p;
    for (var i = 0; i < n; i++) { p = p * (n - i) / (i + 1); probs[i + 1] = p; }
    var sum = 0;
    for (var j = k; j <= n; j++) sum += probs[j];
    return Math.min(1, Math.max(0, sum));
  }

  function fmtP(p) { return p < 0.0001 ? '< 0.0001' : p.toFixed(4); }

  function abxSummary(state) {
    var s = state || createAbxState();
    var total = s.total || 0, correct = s.correct || 0;
    var rate = total ? correct / total : 0;
    var pValue = binomialPValue(correct, total);
    var significant = total > 0 && pValue < 0.05;
    var pct = Math.round(rate * 1000) / 10;
    var verdict;
    if (!total) verdict = '尚未计分：先用「参考 A / 参考 B」建立听感基准，再抽 X 试听并投票。（参考：10 题至少答对 9 题才达 p<0.05）';
    else if (significant) verdict = '具有统计学显著性（p = ' + fmtP(pValue) + ' < 0.05）：有较强证据表明你能分辨 A 与 B 的差异。';
    else if (pValue < 0.15) verdict = '接近显著但尚未达标（p = ' + fmtP(pValue) + ' ≥ 0.05）：建议继续多测几题，或开启片段循环听熟悉的关键乐句。';
    else verdict = '尚不能证明能稳定分辨（正确率 ' + pct + '%，p = ' + fmtP(pValue) + '）：与随机猜测差异不显著，这在高保真盲听中很常见。';
    return { total: total, correct: correct, rate: rate, pValue: pValue, significant: significant, verdict: verdict };
  }

  return {
    isLocalAudioFile: isLocalAudioFile,
    loudGainFromDb: loudGainFromDb,
    clampFadeSec: clampFadeSec,
    currentPositionOf: currentPositionOf,
    planAbSwitch: planAbSwitch,
    normalizeLoopRange: normalizeLoopRange,
    shouldLoopJump: shouldLoopJump,
    createAbxState: createAbxState,
    nextAbxTrial: nextAbxTrial,
    voteAbx: voteAbx,
    binomialPValue: binomialPValue,
    abxSummary: abxSummary
  };
});
