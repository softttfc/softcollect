'use strict';
/* 全局快捷键自定义纯 Node 测试（CI 无 npm ci，只引内置模块与纯 JS 模块）。
 * 跑法：node scripts/global-hotkeys-test.js */
const hk = require('../annie/main/global-hotkeys.cjs');

let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('  PASS', name); } else { fail++; console.error('  FAIL', name); } }
function eq(a, b, name) { ok(a === b, name + ' (got=' + JSON.stringify(a) + ', want=' + JSON.stringify(b) + ')'); }

console.log('backward compatibility with legacy HOTKEY_MAP:');
const LEGACY = [
  ['MediaPlayPause', 'toggle'], ['MediaNextTrack', 'next'], ['MediaPreviousTrack', 'prev'],
  ['Ctrl+Alt+Space', 'toggle'], ['Ctrl+Alt+Right', 'next'], ['Ctrl+Alt+Left', 'prev'],
  ['Ctrl+Alt+Up', 'volup'], ['Ctrl+Alt+Down', 'voldn'],
];
const defFlat = hk.flattenBindings(hk.DEFAULT_HK_MAP);
eq(defFlat.length, 8, '默认拍平后恰好 8 条绑定（与原 HOTKEY_MAP 数量一致）');
const keyOf = (p) => p[0] + '=' + p[1];
const defSet = defFlat.map(keyOf).sort().join('|'), legSet = LEGACY.map(keyOf).sort().join('|');
eq(defSet, legSet, '默认绑定集合与原硬编码 HOTKEY_MAP 完全等价（老用户升级零行为变化）');

console.log('parseAccelerator rules:');
eq(hk.normalizeAccelerator('ctrl+alt+space'), 'Ctrl+Alt+Space', '小写修饰键规范化');
eq(hk.normalizeAccelerator('ALT+CTRL+p'), 'Ctrl+Alt+P', '修饰键顺序规范化且主键大写');
eq(hk.normalizeAccelerator('CommandOrControl+Shift+F'), 'CommandOrControl+Shift+F', 'CommandOrControl 保留');
eq(hk.normalizeAccelerator('f9'), 'F9', '裸 F9 功能键允许');
eq(hk.normalizeAccelerator('F12'), 'F12', 'F12 允许');
eq(hk.normalizeAccelerator('MediaTrackNext'), 'MediaNextTrack', 'MediaTrackNext 别名兼容为 Electron MediaNextTrack');
eq(hk.parseAccelerator('a').ok, false, '裸字母 a 拒绝（防打字被全局拦截）');
eq(hk.parseAccelerator('Space').ok, false, '裸空格拒绝');
eq(hk.parseAccelerator('Up').ok, false, '裸方向键 Up 拒绝');
eq(hk.parseAccelerator('Shift+A').ok, false, '仅 Shift+A 拒绝（Shift 单独不算强修饰键，防大写输入被抢）');
eq(hk.normalizeAccelerator('Shift+F9'), 'Shift+F9', 'Shift+F9 允许（F 功能键豁免）');
eq(hk.parseAccelerator('Ctrl+Shift').ok, false, '只有修饰键无主体键拒绝');
eq(hk.parseAccelerator('Ctrl+A+B').ok, false, '两个主键拒绝');
eq(hk.parseAccelerator('Ctrl+A+Alt').ok, false, '修饰键排在主键之后拒绝');
eq(hk.normalizeAccelerator(''), '', '空串解析为空绑定（清空语义）');

console.log('normalizeBindings & conflict detection:');
const norm = hk.normalizeBindings({ toggle: ['Ctrl+P', 'Ctrl+P'], unknownAction: ['F8', ''] });
eq(norm.toggle[0], 'Ctrl+P', 'normalizeBindings 接受合法槽 0');
eq(norm.toggle[1], '', '同一动作两槽重复自动去重清槽 1');
eq('unknownAction' in norm, false, '未知动作忽略');
const cMap = hk.normalizeBindings(null);
cMap.next[1] = 'Ctrl+Alt+P'; cMap.toggle[1] = 'Ctrl+Alt+P';
const cf = hk.findConflictInMap(cMap);
ok(!cf.ok && cf.conflictAcc === 'Ctrl+Alt+P', '跨动作相同加速键检测冲突');
const rMap = hk.normalizeBindings(null); rMap.mute[0] = 'Ctrl+,';
eq(hk.findConflictInMap(rMap).ok, false, '与应用内固定快捷键 Ctrl+, 冲突拦截');

console.log('manager lifecycle with fake globalShortcut (occupied keys via return value):');
const fakeGS = {
  map: new Map(), occupied: new Set(), unregCount: 0,
  unregisterAll() { this.map.clear(); this.unregCount++; },
  register(acc, cb) {
    if (this.occupied.has(acc)) return false; // Electron 被占用返回 false
    this.map.set(acc, cb); return true;
  }
};
let store = { globalHotkeys: true };
const savedPatches = [];
const actionsFired = [];
const mgr = hk.createGlobalHotkeyManager({
  globalShortcut: fakeGS,
  sendAction: (act) => actionsFired.push(act),
  loadStore: () => store,
  saveStore: (patch) => { Object.assign(store, patch); savedPatches.push(patch); },
});

const st0 = mgr.apply();
eq(st0.registered, 8, '初始注册 8 个默认快捷键');
eq(st0.failed.length, 0, '初始无占用失败');
fakeGS.map.get('Ctrl+Alt+Space')();
eq(actionsFired.join(','), 'toggle', '调用已注册回调触发正确动作 toggle');

// Change binding & persistence
const r1 = mgr.setBinding('mute', 0, 'ctrl+shift+m');
eq(r1.ok, true, 'mute 绑定 Ctrl+Shift+M 成功');
eq(r1.state.bindings.mute[0], 'Ctrl+Shift+M', '返回值中已规范化');
eq(store.globalHotkeyMap.mute[0], 'Ctrl+Shift+M', '已通过 saveStore 持久化到 globalHotkeyMap');
ok(fakeGS.map.has('Ctrl+Shift+M') && !fakeGS.map.has('Ctrl+Alt+M'), '新键已注册进系统');
fakeGS.map.get('Ctrl+Shift+M')();
eq(actionsFired[1], 'mute', '新绑定触发 mute 动作');

// Conflict rejection leaves state untouched
const beforeBindings = JSON.stringify(r1.state.bindings);
const rConflict = mgr.setBinding('next', 1, 'Ctrl+Shift+M');
eq(rConflict.ok, false, '与 mute 冲突返回 ok:false');
ok(/静音/.test(rConflict.error), '冲突错误文案指出被哪个动作占用');
eq(JSON.stringify(mgr.getState().bindings), beforeBindings, '冲突失败后绑定保持不变');

// Shift-only rejection
const rShift = mgr.setBinding('seekBack', 0, 'Shift+K');
eq(rShift.ok, false, 'Shift+K 被拒绝并返回原因');

// Clear slot via empty string
const rClear = mgr.setBinding('mute', 0, '');
eq(rClear.ok && rClear.state.bindings.mute[0] === '', true, '空串清空绑定槽位并立即注销');

// Occupied external key -> register returns false -> surfaced in failed list
fakeGS.occupied.add('Ctrl+Shift+K');
const rOcc = mgr.setBinding('favorite', 0, 'Ctrl+Shift+K');
eq(rOcc.ok, true, '外部占用的组合允许保存配置但如实报告状态');
ok(rOcc.state.failed.includes('Ctrl+Shift+K'), '占用失败键出现在 state.failed 列表供 UI 标红');
fakeGS.occupied.delete('Ctrl+Shift+K');
mgr.apply();
eq(mgr.getState().failed.length, 0, '外部占用解除后重新 apply 失败列表清空');

// Enable / disable master switch
const stOff = mgr.setEnabled(false);
eq(stOff.enabled === false && stOff.hotkeysOn === false && fakeGS.map.size === 0, true, '关闭总开关注销全部快捷键并持久化 globalHotkeys=false');
eq(store.globalHotkeys, false, 'store.globalHotkeys 已持久化为 false');
const stOn = mgr.setEnabled(true);
eq(stOn.enabled === true && stOn.hotkeysOn === true && fakeGS.map.size > 0, true, '重新开启总开关恢复注册');

// Reset defaults
const stReset = mgr.resetDefaults();
eq(hk.flattenBindings(stReset.bindings).map(keyOf).sort().join('|'), legSet, '恢复默认后回到原始 8 键映射');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
