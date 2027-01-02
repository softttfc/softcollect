'use strict';
/* Lyrics V2 纯逻辑单测（CI 无 npm ci，只引内置模块与 CommonJS/ESM 纯函数文件）
 * 跑法：node scripts/lyrics-v2-test.js */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');

const mainDir = path.join(__dirname, '..', 'annie', 'main');
const fadePath = path.join(__dirname, '..', 'annie', 'renderer', 'lyrics-v2', 'engine', 'fade-logic.js');

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.error('  FAIL', name); }
}
function eq(a, b, name) {
  ok(a === b, name + ' (got=' + JSON.stringify(a) + ', want=' + JSON.stringify(b) + ')');
}

(async () => {
  console.log('size constants:');
  const size = require(path.join(mainDir, 'lyrics-v2-size.cjs'));
  eq(size.INITIAL_FONT_SIZE, 36, '初始字号 36');
  eq(size.INITIAL_WINDOW_WIDTH, 900, '初始宽 900');
  eq(size.INITIAL_WINDOW_HEIGHT, 150, '初始高 150');
  ok(!('classicWindowSize' in size) && !('WIDTH_BY_FONT_NUM' in size), 'AnyListen 公式死代码已移除');

  console.log('version constant (no build-time version.json needed):');
  eq(fs.existsSync(path.join(__dirname, '..', 'annie', 'renderer', 'lyrics-v2', 'version.json')), false, '仓库内不携带构建期 version.json');
  const createLyricsV2 = require(path.join(mainDir, 'lyrics-v2.js'));
  // 仅实例化模块状态对象（不调用 register()，不触 Electron 窗口/IPC）
  const fakeApp = { getPath: () => os.tmpdir() };
  const inst = createLyricsV2({ app: fakeApp, BrowserWindow: null, ipcMain: null, screen: null });
  eq(inst.version, '0.1.32', '实例版本号为源码常量 0.1.32（非 0.0.0）');

  console.log('instrumental detect:');
  const { detectInstrumental } = require(path.join(mainDir, 'lyrics-v2-detect.cjs'));
  eq(detectInstrumental({ lrc: '' }), false, '空歌词不判纯音乐');
  eq(detectInstrumental({ lrc: '[00:00.00]作词：某某\n[00:01.00]作曲：某某' }), true, '纯制作信息行判纯音乐');
  eq(detectInstrumental({ lrc: '[00:00.00]啊\n[00:01.00]嗯' }), true, '极短哼唱文本判纯音乐');
  eq(detectInstrumental({ lrc: '[00:00.00]在流光里听见你\n[00:04.00]夜风把旋律轻轻唱\n[00:08.00]每一句都有你的名字\n[00:12.00]走过四季依然清晰' }), false, '正常歌词不误判纯音乐');

  console.log('display recovery:');
  const { recoverBounds } = require(path.join(mainDir, 'lyrics-v2-display.cjs'));
  const d1 = { id: '1', workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const d2 = { id: '2', workArea: { x: 1920, y: 0, width: 1920, height: 1080 } };
  const rec1 = { id: '1', workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const stay = recoverBounds({ displays: [d1, d2], bounds: { x: 500, y: 800, width: 600, height: 120 }, record: rec1, primaryId: '1' });
  ok(stay && stay.changed === false && stay.bounds.x === 500, '记录屏仍在且位置可见时不搬移');
  const farAway = recoverBounds({ displays: [d1, d2], bounds: { x: -900, y: -800, width: 600, height: 120 }, record: rec1, primaryId: '1' });
  ok(farAway && farAway.relocated === true && farAway.bounds.x >= 0 && farAway.bounds.y >= 0, '可见面积不足时拉回目标屏工作区');
  eq(recoverBounds({ displays: [], bounds: { x: 0, y: 0, width: 100, height: 50 } }), null, '无显示器返回 null');

  console.log('presets bridge:');
  const presets = require(path.join(mainDir, 'lyrics-v2-presets.cjs'));
  eq(presets.COLOR_PRESETS.length, 39, '预设共 39 套');
  ok(presets.DEFAULT_V2_SETTINGS && Number.isFinite(presets.DEFAULT_V2_SETTINGS.hoverOpacity) && Number.isFinite(presets.DEFAULT_V2_SETTINGS.pauseOpacity), '默认设置含悬停/暂停透明度');
  const applied = presets.applyPreset(presets.DEFAULT_V2_SETTINGS, presets.COLOR_PRESETS[0].id);
  ok(applied && typeof applied === 'object' && applied.sungStart !== undefined, 'applyPreset 返回带高亮色的设置对象');

  console.log('fade rules (ESM dynamic import):');
  const fade = await import(pathToFileURL(fadePath).href);
  eq(fade.resolveFadeState({ controlsVisible: true, pointerInside: true, playing: true }).opacity, 1, '控制面板显示时正常亮度');
  eq(fade.resolveFadeState({ pointerInside: true, playing: true }).opacity, 0.08, '悬停时默认 8%');
  eq(fade.resolveFadeState({ pointerInside: false, playing: false }).opacity, 0.2, '暂停窗外默认 20%');
  eq(fade.resolveFadeState({ pointerInside: true, playing: false, hoverOpacity: 0.4, pauseOpacity: 0.1 }).opacity, 0.1, '暂停且悬停取更透明值 0.1');
  eq(fade.resolveFadeState({ pointerInside: false, playing: true }).opacity, 1, '正常播放窗外恢复 1');
  eq(fade.normalizeFadeOpacity(5, 0.08), 1, '越界 >1 夹取到 1');
  eq(fade.normalizeFadeOpacity('bad', 0.08), 0.08, '非法值回退默认 0.08');

  console.log('Direction A: keepManualHeight & coverColor:');
  const scaleLogic = await import(pathToFileURL(path.join(path.dirname(fadePath), 'scale-logic.js')).href);
  eq(scaleLogic.shouldSkipTightHeight({}), false, '默认未开启高度保持时不跳过紧贴');
  eq(scaleLogic.shouldSkipTightHeight({ manualResizeActive: true, keepManualHeight: false }), true, '拖拽过程中始终跳过紧贴');
  eq(scaleLogic.shouldSkipTightHeight({ keepManualHeight: true, manualHeightKept: true }), true, '开启保持且已手动拉伸后松手：保持高度不缩回');
  eq(scaleLogic.shouldSkipTightHeight({ keepManualHeight: true, manualHeightKept: false }), false, '开启保持但尚未手动拉伸时仍正常贴合');
  eq(scaleLogic.shouldSkipTightHeight({ keepManualHeight: false, manualHeightKept: true }), false, '关闭保持开关后恢复自动贴合');

  // 预设 ESM 与 CJS 桥一致（含新键 keepManualHeight）
  const presetsEsm = await import(pathToFileURL(path.join(path.dirname(fadePath), '..', 'presets.js')).href);
  eq(presetsEsm.DEFAULT_V2_SETTINGS.keepManualHeight, false, 'ESM 预设默认 keepManualHeight=false');
  eq(presetsEsm.DEFAULT_V2_SETTINGS.coverColor, false, 'ESM 预设默认 coverColor=false');
  eq(JSON.stringify(Object.keys(presetsEsm.DEFAULT_V2_SETTINGS).sort()), JSON.stringify(Object.keys(presets.DEFAULT_V2_SETTINGS).sort()), 'ESM 与 CJS 预设键集合完全一致');

  // 主进程封面调色板透传 / 白名单校验 / 非切歌异步更新 / 切歌不残留
  const tmpDirA = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrics-v2-da-'));
  const appA = createLyricsV2({ app: { getPath: () => tmpDirA }, BrowserWindow: null, ipcMain: null, screen: null });
  appA.onMainPayload({ trackId: 't-async', title: 'a', raw: '[00:00.00]第一句歌词', posMs: 0, playing: true, coverPalette: null });
  eq(appA.getState().track.coverPalette, null, '初始无调色板为 null');
  appA.onMainPayload({ trackId: 't-async', title: 'a', raw: '[00:00.00]第一句歌词', posMs: 100, playing: true, coverPalette: ['#FF8800', '#ffaa33', '#ffcc66'] });
  eq(JSON.stringify(appA.getState().track.coverPalette), JSON.stringify(['#ff8800', '#ffaa33', '#ffcc66']), '同曲目非切歌异步到达调色板能更新（小写化）');
  eq(appA.getState().track.lrc, '[00:00.00]第一句歌词', '异步调色板到达不改动原歌词内容');
  appA.onMainPayload({ trackId: 't-async', title: 'a', raw: '[00:00.00]第一句歌词', posMs: 200, playing: true, coverPalette: ['#AABBCC', 'bad-color', 'url(x)', '#112233', '#445566'] });
  eq(JSON.stringify(appA.getState().track.coverPalette), JSON.stringify(['#aabbcc', '#112233', '#445566']), '调色板 hex 白名单过滤且截取前 3 个');
  appA.onMainPayload({ trackId: 't-next', title: 'b', raw: '[00:00.00]下一首歌词', posMs: 0, playing: true });
  eq(appA.getState().track.coverPalette, null, '切到新曲且无调色板时不残留上一首调色板');

  // keepManualHeight / coverColor 布尔规范化与恢复默认外观保留
  appA.handleControl('set-settings', { patch: { keepManualHeight: 'yes', coverColor: 1 } });
  eq(appA.getState().settings.keepManualHeight, true, 'keepManualHeight 规范化布尔 true');
  eq(appA.getState().settings.coverColor, true, 'coverColor 规范化布尔 true');
  appA.handleControl('reset-settings', {});
  eq(appA.getState().settings.keepManualHeight, true, '恢复默认外观保留 keepManualHeight 行为开关');
  eq(appA.getState().settings.coverColor, true, '恢复默认外观保留 coverColor 开关');
  // 等待防抖持久化（220ms）落盘验证不抛错且内容合法后清理临时目录
  await new Promise(r => setTimeout(r, 300));
  ok(fs.existsSync(path.join(tmpDirA, 'lyrics-v2-state.json')), '新设置可正常防抖持久化');

  console.log('Direction A-2: inline secondary (同排内联并排 A):');
  const lrcParser = await import(pathToFileURL(path.join(path.dirname(fadePath), 'lrc-parser.js')).href);
  eq(presets.DEFAULT_V2_SETTINGS.inlineSecondary, false, 'CJS 默认 inlineSecondary=false（默认仍上下分行）');
  eq(presets.DEFAULT_V2_SETTINGS.inlineScale, 0.62, 'CJS 默认 inlineScale=0.62');
  eq(presetsEsm.DEFAULT_V2_SETTINGS.inlineSecondary, false, 'ESM 默认 inlineSecondary=false');
  eq(presetsEsm.DEFAULT_V2_SETTINGS.inlineScale, 0.62, 'ESM 默认 inlineScale=0.62');
  eq(JSON.stringify(Object.keys(presetsEsm.DEFAULT_V2_SETTINGS).sort()), JSON.stringify(Object.keys(presets.DEFAULT_V2_SETTINGS).sort()), '新增内联键后 ESM/CJS 预设键集合仍完全一致');

  const sampleLine = { startMs: 1000, endMs: 3000, text: '你好世界', words: [{ text: '你好', startMs: 1000, endMs: 2000 }, { text: '世界', startMs: 2000, endMs: 3000 }], translation: 'Hello world', romaji: 'ni hao shi jie' };
  const pStacked = lrcParser.planLineContent(sampleLine, { showTranslation: true, showRomaji: true });
  eq(pStacked.inline, false, '未开 inlineSecondary 时 inline=false（保持分行）');
  eq(pStacked.secondary.length, 2, '分行模式副语言包含译文与罗马音两条');
  eq(pStacked.words.length, 2, '分行模式主文本保留逐字时间轴');

  const pInline = lrcParser.planLineContent(sampleLine, { inlineSecondary: true, showTranslation: true, showRomaji: true });
  eq(pInline.inline, true, '开启 inlineSecondary 且有译文时 inline=true');
  eq(JSON.stringify(pInline.secondary.map(x => x.kind)), JSON.stringify(['translation', 'romaji']), '内联顺序为译文在前、罗马音在后');
  eq(pInline.secondary[0].text, 'Hello world', '内联译文文本正确');
  eq(pInline.words.length, 2, '同排内联时主文本原文仍保留逐字高亮词序列');
  eq(pInline.primaryText, '你好世界', '同排内联时主文本为原文');

  const pInlineRoOnly = lrcParser.planLineContent(sampleLine, { inlineSecondary: true, showTranslation: false, showRomaji: true });
  eq(pInlineRoOnly.inline, true, '只开罗马音+内联时也可同排内联');
  eq(pInlineRoOnly.secondary.length, 1, '未开启译文时内联副语言不含译文');

  const pInlineNoSec = lrcParser.planLineContent({ startMs: 0, endMs: 1000, text: '纯原文', words: null, translation: '', romaji: '' }, { inlineSecondary: true, showTranslation: true });
  eq(pInlineNoSec.inline, false, '该行无可用副语言时回退非内联（不产出空内联标记）');

  const pSwapped = lrcParser.planLineContent(sampleLine, { inlineSecondary: true, showTranslation: true, swapLanguages: true });
  eq(pSwapped.primaryText, 'Hello world', '与 swapLanguages 同时开启时译文成为主文本');
  eq(pSwapped.secondary.length === 1 && pSwapped.secondary[0].text === '你好世界', true, '对调后原文作为内联副语言排在后面');
  eq(pSwapped.inline, true, '对调状态下内联仍然生效');

  appA.handleControl('set-settings', { patch: { inlineSecondary: 'yes', inlineScale: 9 } });
  eq(appA.getState().settings.inlineSecondary, true, '主进程 inlineSecondary 规范化布尔 true');
  eq(appA.getState().settings.inlineScale, 1, 'inlineScale 上限钳制为 1');
  appA.handleControl('set-settings', { patch: { inlineScale: 0.1 } });
  eq(appA.getState().settings.inlineScale, 0.4, 'inlineScale 下限钳制为 0.4');
  appA.handleControl('set-settings', { patch: { inlineScale: '' } });
  eq(appA.getState().settings.inlineScale, 0.62, 'inlineScale 空串回退默认 0.62（不被 Number("")=0 误判）');
  appA.handleControl('set-settings', { patch: { inlineScale: 0.8 } });
  appA.handleControl('reset-settings', {});
  eq(appA.getState().settings.inlineSecondary, true, '恢复默认外观保留 inlineSecondary 排版开关');
  eq(appA.getState().settings.inlineScale, 0.8, '恢复默认外观保留 inlineScale 比例');
  await new Promise(r => setTimeout(r, 300));
  const savedV2 = JSON.parse(fs.readFileSync(path.join(tmpDirA, 'lyrics-v2-state.json'), 'utf8'));
  eq(savedV2.settings.inlineSecondary, true, '落盘 lyrics-v2-state.json 含 inlineSecondary');
  eq(savedV2.settings.inlineScale, 0.8, '落盘 lyrics-v2-state.json 含 inlineScale');
  fs.rmSync(tmpDirA, { recursive: true, force: true });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
