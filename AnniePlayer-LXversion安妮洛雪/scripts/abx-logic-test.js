'use strict';
/* A/B 对比与 ABX 盲听纯逻辑测试（CI 无 npm ci 直接 require UMD 模块）。 */
const L = require('../annie/renderer/js/local/abx-logic.js');

let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.error('  FAIL', name); } }
function eq(a, b, name) { ok(Math.abs(a - b) < 1e-9 || a === b, name + ' (got=' + JSON.stringify(a) + ', want=' + JSON.stringify(b) + ')'); }

console.log('local path & gain/position helpers:');
ok(L.isLocalAudioFile('D:\\Music\\song.flac') && L.isLocalAudioFile('E:/a/b/歌.mp3'), '合法本地 flac/mp3 路径通过');
ok(!L.isLocalAudioFile('https://cdn.example.com/a.flac') && !L.isLocalAudioFile('D:\\Music\\a.flac#cue2') && !L.isLocalAudioFile('D:\\cover.jpg'), 'http 流 / #cue 虚拟轨 / 非音频扩展拒绝');
eq(L.loudGainFromDb(0), 1, '0 dB 补偿增益 = 1');
ok(Math.abs(L.loudGainFromDb(6.0206) - 2) < 1e-5, '+6.02dB 增益 ≈ 2 倍');
eq(L.loudGainFromDb(30), Math.pow(10, 12 / 20), '超 +12dB 上限钳制（不超出引擎 4.0 上限）');
eq(L.loudGainFromDb(-30), Math.pow(10, -12 / 20), '超 -12dB 下限钳制');
eq(L.currentPositionOf({ position: 10, playing: true, posAt: 1000 }, 1300), 10.3, '插值位置 = position + 300ms 增量');
eq(L.currentPositionOf({ position: 10, playing: false, posAt: 1000 }, 1800), 10, '暂停态不外推位置');
eq(L.currentPositionOf({ position: 10, playing: true, posAt: 1000 }, 5000), 10, '锚点过期 >2s 不外推防跳变');

console.log('planAbSwitch & loop helpers:');
const pB = L.planAbSwitch({ path: 'D:\\b.wav', currentPosSec: 42.1234, durationSec: 200, fadeSec: 0.05, bGainDb: 3, target: 'B' });
ok(pB.ok && pB.target === 'B' && pB.offsetSec === 42.123 && pB.loudGain > 1.41 && pB.loudGain < 1.42, '切 B 携带对齐 offsetSec 与 B 响度补偿增益');
const pA = L.planAbSwitch({ path: 'D:\\a.flac', currentPosSec: 199.9, durationSec: 200, fadeSec: 9, bGainDb: 6, target: 'A' });
ok(pA.ok && pA.loudGain === 1 && pA.clamped && pA.offsetSec < 199.8 && pA.fadeSec === 0.5, '切 A 固定基准增益 1，末尾进度防越界钳制，淡化上限 0.5s');
eq(L.planAbSwitch({ path: 'http://x/a.mp3', target: 'A' }).ok, false, '流媒体 URL 切换计划直接拒绝');

ok(L.normalizeLoopRange(30, 40, 200).ok && L.normalizeLoopRange(30, 30.2, 200).ok === false, '片段循环最短 0.5s 校验');
eq(L.normalizeLoopRange(50, 500, 120).loopEnd, 120, '循环终点超出曲目时长自动钳到曲目时长');
ok(L.shouldLoopJump({ loopOn: true, posSec: 40.05, loopStart: 30, loopEnd: 40 }) && !L.shouldLoopJump({ loopOn: false, posSec: 45, loopStart: 30, loopEnd: 40 }), 'shouldLoopJump 仅在开关开启且到片段尾触发');

console.log('ABX state machine & statistics:');
let s = L.createAbxState();
// Deterministic rng sequence -> force 4 A in a row then verify constrained randomization forces B on 5th
const seqA = [0.1, 0.2, 0.3, 0.4]; let qi = 0;
for (let i = 0; i < 4; i++) s = L.nextAbxTrial(s, () => seqA[i]);
eq(s.currentX, 'A', '前 4 次按随机数抽出 A');
s = L.nextAbxTrial(s, () => 0.1); // rng wants A, but constrained rule forces B
eq(s.currentX, 'B', '连续 4 次同为 A 后第 5 次强制为 B（防小样本连抽错觉）');
ok(s.total === 0 && s.lastAnswer === null, '抽 X 不增加计分总数且清空上轮答案');

// Vote wrong then try double-vote
s = L.createAbxState();
s = L.nextAbxTrial(s, () => 0.2); // X = A
const vWrong = L.voteAbx(s, 'B');
ok(vWrong.ok && vWrong.state.correct === 0 && vWrong.state.total === 1 && vWrong.state.lastAnswer.correct === false && vWrong.state.lastAnswer.xWas === 'A', '答错计 1 题并记录真实 X');
const vDup = L.voteAbx(vWrong.state, 'A');
ok(!vDup.ok && vDup.state.correct === 0 && vDup.state.total === 1, '同一题重复投票被拒绝且统计不变');
const vNoX = L.voteAbx(L.createAbxState(), 'A');
eq(vNoX.ok, false, '未抽 X 直接投票被拒绝');

// Known binomial p values
eq(L.binomialPValue(10, 10), Math.pow(0.5, 10), '10 题全对 p = 0.5^10');
eq(L.binomialPValue(9, 10), 11 / 1024, '10 题答对 9 题单边 p = 11/1024 ≈ 0.0107 (<0.05 显著)');
eq(L.binomialPValue(8, 10), 56 / 1024, '10 题答对 8 题单边 p = 56/1024 = 0.0546875 (>0.05 不显著)');
eq(L.binomialPValue(0, 10), 1, 'k=0 时 p 值 = 1');

let s9 = L.createAbxState();
for (let i = 0; i < 10; i++) {
  s9 = L.nextAbxTrial(s9, () => (i % 2 === 0 ? 0.1 : 0.9)); // alternating X deterministic
  const want = s9.currentX;
  s9 = L.voteAbx(s9, i < 9 ? want : (want === 'A' ? 'B' : 'A')).state;
}
const sum9 = L.abxSummary(s9);
ok(sum9.total === 10 && sum9.correct === 9 && sum9.significant === true && sum9.pValue < 0.05, '10 对 9 的盲听摘要判定具有统计学显著性（p<0.05）');
const sum0 = L.abxSummary(L.createAbxState());
eq(sum0.total, 0); ok(/参考：10 题/.test(sum0.verdict), '零题摘要给出操作指引与统计参考');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
