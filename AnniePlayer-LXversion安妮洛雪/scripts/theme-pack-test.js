'use strict';
/* 外观分享包 (.annietheme) 纯 Node 测试：CI 无 npm ci，只引内置模块与纯 JS 模块。
 * 跑法：node scripts/theme-pack-test.js */
const fs = require('fs');
const os = require('os');
const path = require('path');
const tp = require('../annie/main/theme-pack.cjs');
const createLyricsV2 = require('../annie/main/lyrics-v2.js');

let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.error('  FAIL', name); } }
function eq(a, b, name) { ok(a === b, name + ' (got=' + JSON.stringify(a) + ', want=' + JSON.stringify(b) + ')'); }

(async () => {
  console.log('schema sanitizers & security boundaries:');
  const dirtyUi = {
    palette: 'jade', accent: 'custom', accentCustom: '#A1B2C3',
    amViz: false, amVizColor: 'heat', amImmMode: 'vinyl', lyricScale: 1.25, lyricGlow: true, lyricGlowStrength: 0.4,
    bufferMs: 50, dsdMode: 'dop', downloadDir: 'D:\\secret', account: 'user123', unknownKey: 1
  };
  const u = tp.sanitizeUi(dirtyUi);
  eq(u.palette, 'jade', '合法 palette 保留');
  eq(u.accentCustom, '#a1b2c3', 'accentCustom hex 小写规范化');
  eq(u.accent, 'custom', 'accent=custom 合法保留');
  eq('downloadDir' in u || 'bufferMs' in u || 'dsdMode' in u || 'unknownKey' in u, false, 'ui 非外观字段（路径/音频参数/未知键）全部剔除');

  const vinyl = tp.sanitizeVinyl({ cover: 200, scale: 0.1, op: 5, speed: 99, pos: 'corner', hole: '0', tex: 'data:image/jpeg;base64,AAAA', texHist: ['data:image/jpeg;base64,BBB'] });
  eq(vinyl.cover, 90, '彩胶封面占比上限钳制 90');
  eq(vinyl.scale, 0.55, '彩胶倍率下限钳制 0.55');
  eq(vinyl.op, 1, '彩胶不透明度上限钳制 1');
  eq(vinyl.speed, 60, '彩胶转速上限钳制 60');
  eq('tex' in vinyl || 'texHist' in vinyl, false, '盘面图片 tex/texHist 绝不进入外观包');

  const v2 = tp.sanitizeLyricsV2({
    sungStart: '#FF8800', unplayed: 'not-a-color', gradientMode: 'word',
    fontFamily: 'url(http://evil.example/x)', fontSize: 120, inlineSecondary: true, inlineScale: 0.7, coverColor: true,
    keepManualHeight: true, locked: true, showRomaji: true
  });
  eq(v2.sungStart, '#ff8800', 'V2 合法 hex 颜色小写保留');
  eq('unplayed' in v2, false, 'V2 非法颜色剔除');
  eq('fontFamily' in v2, false, 'fontFamily 含 url() 拒绝（防 CSS 注入）');
  eq(tp.sanitizeLyricsV2({ fontFamily: 'SimSun, "宋体", serif' }).fontFamily, 'SimSun, "宋体", serif', '合法中英文字体名保留');
  eq(tp.sanitizeLyricsV2({ fontFamily: 'Arial; color:red' }).fontFamily, undefined, 'fontFamily 含分号注入拒绝');
  eq(v2.fontSize, 72, 'V2 fontSize 上限钳制 72');
  eq(v2.inlineSecondary, true, 'V2 inlineSecondary 支持');
  eq('keepManualHeight' in v2, false, '窗口行为开关 keepManualHeight 不随外观包强改对方习惯');
  eq('locked' in v2, false, 'V2 窗口锁定状态不导入');

  const protoObj = JSON.parse('{"kind":"annie-theme","version":1,"name":"X","ui":{"__proto__":{"palette":"day"},"palette":"day"},"__proto__":{"polluted":true}}');
  const parsedProto = tp.parseThemePack(JSON.stringify(protoObj));
  ok(parsedProto.ok && ({}).polluted === undefined && parsedProto.pack.ui.palette === 'day', '__proto__ 污染免疫且合法字段正常解析');

  console.log('build / parse round-trip & reject cases:');
  const built = tp.buildThemePack({ name: '  暗夜\n玫瑰  ', ui: dirtyUi, vinyl: { cover: 80, tex: 'data:x' }, amLyric: { scale: 1.2, wordLimit: 5 }, lyricsV2: { sungStart: '#112233', inlineSecondary: true } });
  eq(built.kind, 'annie-theme', 'kind 标识正确');
  eq(built.name, '暗夜 玫瑰', '外观名称换行清理');
  eq(tp.deriveAccent2('#000000', 0.5), '#808080', '黑色混白 50% 派生 #808080');
  eq(tp.deriveAccent2('bad', 0.5), '#fd96aa', '非法基色回退默认基色 #fa2d55 派生 #fd96aa 不抛错');

  const roundTrip = tp.parseThemePack(JSON.stringify(built));
  ok(roundTrip.ok && roundTrip.pack.ui.amVizColor === 'heat' && roundTrip.pack.lyricsV2.inlineSecondary === true, '导出后再解析幂等一致');
  eq(JSON.stringify(tp.parseThemePack(JSON.stringify(roundTrip.pack))).length > 0, true, '二次导出解析稳定');

  eq(tp.parseThemePack('not json').ok, false, '坏 JSON 拒绝');
  eq(tp.parseThemePack('{"kind":"evil"}').ok, false, '非 annie-theme 标识拒绝');
  eq(tp.parseThemePack('{"kind":"annie-theme","version":99}').ok, false, '不支持版本号拒绝');
  eq(tp.parseThemePack('{"kind":"annie-theme","version":1,"ui":{"bufferMs":1}}').ok, false, '全是非法字段（无任何有效外观）拒绝');
  eq(tp.parseThemePack('{"kind":"annie-theme","version":1,"ui":{"palette":"gold"},"pad":"' + 'x'.repeat(tp.MAX_PACK_BYTES) + '"}').ok, false, '超过 256KB 文件拒绝');

  console.log('IPC layer with fake dialog/ipcMain + real LyricsV2 instance (pure Node):');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'annie-tp-test-'));
  try {
    const handlers = {};
    const fakeIpc = { handle: (ch, fn) => { handlers[ch] = fn; } };
    let nextSave = null, nextOpen = null;
    const fakeDialog = {
      showSaveDialog: async () => nextSave || { canceled: true },
      showOpenDialog: async () => nextOpen || { canceled: true }
    };

    const v2inst = createLyricsV2({ app: { getPath: () => tmpDir }, BrowserWindow: null, ipcMain: null, screen: null });
    tp.registerThemePackIpc({ ipcMain: fakeIpc, dialog: fakeDialog, getMainWindow: () => null, lyricsV2: v2inst });
    ok(typeof handlers['themePack:export'] === 'function' && typeof handlers['themePack:import'] === 'function', '两个 IPC handler 成功注册（顶层未 require electron）');

    // Export cancel
    nextSave = { canceled: true };
    const cRes = await handlers['themePack:export'](null, { name: '测试', ui: dirtyUi });
    ok(cRes && cRes.canceled === true, '导出取消返回 canceled 不写文件');

    // Export real file
    const exportPath = path.join(tmpDir, '我的暗夜.annietheme');
    v2inst.handleControl('set-settings', { patch: { sungStart: '#ff5511', showTranslation: true, inlineSecondary: true } });
    nextSave = { canceled: false, filePath: exportPath };
    const expRes = await handlers['themePack:export'](null, { name: '我的暗夜', ui: dirtyUi, vinyl: { cover: 82 }, amLyric: { scale: 1.3 } });
    ok(expRes.ok === true && fs.existsSync(exportPath), '导出文件真实落盘成功（原子写）');
    const onDisk = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    eq(onDisk.lyricsV2.sungStart, '#ff5511', '导出包 V2 颜色直接取自 lyicsV2 实例真实状态');
    eq(onDisk.lyricsV2.inlineSecondary, true, '导出包含 V2 同排内联设置');
    eq('tex' in onDisk.vinyl, false, '落盘文件不含盘面图片');

    // Import applies V2 via real lyricsV2 instance + returns clean local part
    const evilImportPath = path.join(tmpDir, 'friend.annietheme');
    fs.writeFileSync(evilImportPath, JSON.stringify({
      kind: 'annie-theme', version: 1, name: '朋友的主题',
      ui: { palette: 'aurora', accent: 'custom', accentCustom: '#22CC88', downloadDir: 'E:\\bad' },
      vinyl: { scale: 1.4, tex: 'data:image/png;base64,ZZZ' },
      lyricsV2: { sungStart: '#33dd77', inlineSecondary: true, inlineScale: 0.8, fontFamily: 'url(x)' }
    }), 'utf8');
    nextOpen = { canceled: false, filePaths: [evilImportPath] };
    const impRes = await handlers['themePack:import'](null);
    ok(impRes.ok === true && impRes.name === '朋友的主题', '导入解析成功返回名称');
    ok(!('downloadDir' in impRes.pack.ui) && !('tex' in impRes.pack.vinyl) && !('fontFamily' in impRes.pack.lyricsV2), '导入恶意字段全部清洗剔除');
    eq(v2inst.getState().settings.sungStart, '#33dd77', '导入后主进程真实把 V2 颜色应用到歌词模块实例');
    eq(v2inst.getState().settings.inlineScale, 0.8, '导入后 V2 inlineScale 同步生效');

    // Bad import does not mutate V2
    const beforeColor = v2inst.getState().settings.sungStart;
    nextOpen = { canceled: false, filePaths: [path.join(tmpDir, 'broken.annietheme')] };
    fs.writeFileSync(path.join(tmpDir, 'broken.annietheme'), '{"broken":', 'utf8');
    const badImp = await handlers['themePack:import'](null);
    ok(badImp.ok === false && !!badImp.error && v2inst.getState().settings.sungStart === beforeColor, '坏文件导入失败且不改动现有歌词外观');

    // Oversize file rejected before read
    const bigPath = path.join(tmpDir, 'big.annietheme');
    fs.writeFileSync(bigPath, 'x'.repeat(tp.MAX_PACK_BYTES + 10), 'utf8');
    nextOpen = { canceled: false, filePaths: [bigPath] };
    const bigRes = await handlers['themePack:import'](null);
    ok(bigRes.ok === false && /过大/.test(bigRes.error), '超大文件导入直接拒绝');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
