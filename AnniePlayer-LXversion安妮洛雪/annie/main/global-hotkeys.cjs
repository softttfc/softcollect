'use strict';
/* 全局快捷键自定义纯逻辑与管理器（顶层不 require('electron')，CI 纯 Node 可直接测试）。 */

const HK_ACTIONS = [
  { id: 'toggle', label: '播放 / 暂停', hint: '切换当前曲目播放或暂停', def: ['MediaPlayPause', 'Ctrl+Alt+Space'] },
  { id: 'next', label: '下一首', hint: '播放队列下一首', def: ['MediaNextTrack', 'Ctrl+Alt+Right'] },
  { id: 'prev', label: '上一首', hint: '播放队列上一首', def: ['MediaPreviousTrack', 'Ctrl+Alt+Left'] },
  { id: 'volup', label: '音量 +5', hint: '主音量增加 5（0–100）', def: ['Ctrl+Alt+Up', ''] },
  { id: 'voldn', label: '音量 -5', hint: '主音量减少 5（0–100）', def: ['Ctrl+Alt+Down', ''] },
  { id: 'mute', label: '静音 / 取消静音', hint: '切换静音并记忆静音前音量', def: ['', ''] },
  { id: 'seekBack', label: '快退 5 秒', hint: '当前播放位置后退 5 秒（带 seekPending 保护）', def: ['', ''] },
  { id: 'seekForward', label: '快进 5 秒', hint: '当前播放位置前进 5 秒（带 seekPending 保护）', def: ['', ''] },
  { id: 'favorite', label: '收藏 / 取消收藏当前曲', hint: '把当前播放歌曲加入或移出喜爱歌曲', def: ['', ''] },
  { id: 'dlyrics', label: '显示 / 隐藏桌面歌词', hint: '开关桌面歌词 V2 窗口', def: ['', ''] },
  { id: 'lockLyrics', label: '锁定 / 解锁桌面歌词', hint: '锁定后鼠标穿透（解锁通过主窗口指令，安全可逆）', def: ['', ''] },
  { id: 'immersion', label: '进入 / 退出 AM 沉浸模式', hint: '仅在 AM 界面主题下生效', def: ['', ''] },
  { id: 'abToggle', label: 'A/B 对比：切到另一路', hint: '在 A/B 音质对比会话中同进度切换另一路（闭眼盲切）', def: ['', ''] },
];

const DEFAULT_HK_MAP = {};
for (const a of HK_ACTIONS) DEFAULT_HK_MAP[a.id] = [a.def[0], a.def[1]];

// 与软件前台固定快捷键冲突的组合（全局注册后在前台按会双触发，提前拦截提示）
const RESERVED_LOCAL_KEYS = {
  'Ctrl+,': '打开设置中心（Ctrl+,）',
  'Alt+L': '切换桌面歌词（Alt+L）',
  'Ctrl+Shift+D': 'FB2K 暗色模式（Ctrl+Shift+D）',
};

const MOD_MAP = {
  ctrl: 'Ctrl', control: 'Ctrl',
  cmd: 'Command', command: 'Command',
  cmdorctrl: 'CommandOrControl', commandorcontrol: 'CommandOrControl',
  shift: 'Shift',
  alt: 'Alt', option: 'Alt',
  altgr: 'AltGr',
  super: 'Super', meta: 'Super',
};
const MOD_ORDER = ['CommandOrControl', 'Ctrl', 'Command', 'Alt', 'AltGr', 'Shift', 'Super'];
// 可作为强修饰键防止打字误触的修饰键（Shift 单独不算，防止 Shift+A 抢走大写输入）
const STRONG_MODS = new Set(['CommandOrControl', 'Ctrl', 'Command', 'Alt', 'AltGr', 'Super']);

const MEDIA_KEYS = {
  mediaplaypause: 'MediaPlayPause',
  medianexttrack: 'MediaNextTrack', medianext: 'MediaNextTrack', mediatracknext: 'MediaNextTrack',
  mediaprevioustrack: 'MediaPreviousTrack', mediaprev: 'MediaPreviousTrack', mediaprevious: 'MediaPreviousTrack', mediatrackprevious: 'MediaPreviousTrack',
  mediastop: 'MediaStop',
};
const NAMED_KEYS = {
  space: 'Space', enter: 'Enter', return: 'Enter', tab: 'Tab',
  backspace: 'Backspace', delete: 'Delete', del: 'Delete', insert: 'Insert', ins: 'Insert',
  home: 'Home', end: 'End', pageup: 'PageUp', pgup: 'PageUp', pagedown: 'PageDown', pgdn: 'PageDown',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right',
  escape: 'Escape', esc: 'Escape', numadd: 'numadd', numsub: 'numsub', nummult: 'nummult', numdiv: 'numdiv',
  '-': '-', '=': '=', ',': ',', '.': '.', ';': ';', "'": "'", '[': '[', ']': ']', '/': '/', '\\': '\\', '~': '~',
};

/** 解析并规范化 Electron Accelerator 字符串。返回 { ok, acc, error }。 */
function parseAccelerator(raw) {
  if (typeof raw !== 'string') return { ok: false, error: '快捷键必须是字符串' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, acc: '' };
  if (trimmed.length > 60) return { ok: false, error: '快捷键字符串过长' };
  const tokens = trimmed.split('+').map((s) => s.trim()).filter(Boolean);
  if (!tokens.length || tokens.length !== trimmed.split('+').length) return { ok: false, error: '快捷键格式不正确（多个按键请用 + 连接，且不能出现空段）' };
  const mods = new Set(); let mainKey = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], low = t.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(MOD_MAP, low)) {
      const canonicalMod = MOD_MAP[low];
      if (mainKey !== null) return { ok: false, error: '修饰键（Ctrl/Alt/Shift 等）必须放在主键前面' };
      mods.add(canonicalMod);
      continue;
    }
    if (mainKey !== null) return { ok: false, error: '一个组合键只能有一个非修饰主键（如 Ctrl+Shift+P）' };
    if (MEDIA_KEYS[low]) mainKey = MEDIA_KEYS[low];
    else {
      const fm = /^f([1-9]|1[0-9]|2[0-4])$/i.exec(t);
      if (fm) mainKey = 'F' + Number(fm[1]);
      else if (/^[a-z]$/i.test(t)) mainKey = t.toUpperCase();
      else if (/^[0-9]$/.test(t)) mainKey = t;
      else if (Object.prototype.hasOwnProperty.call(NAMED_KEYS, low)) mainKey = NAMED_KEYS[low];
      else return { ok: false, error: '不支持的按键「' + t + '」（支持字母、数字、F1–F24、方向/编辑键及常用标点）' };
    }
  }
  if (!mainKey) return { ok: false, error: '只有修饰键不能作为全局快捷键，请在末尾加上主键（如 Ctrl+Alt+P）' };
  const modList = MOD_ORDER.filter((m) => mods.has(m));
  const isMedia = mainKey.indexOf('Media') === 0 && MEDIA_KEYS[mainKey.toLowerCase()];
  const isFKey = /^F\d+$/.test(mainKey);
  if (!isMedia && !isFKey) {
    const hasStrong = modList.some((m) => STRONG_MODS.has(m));
    if (!hasStrong) return { ok: false, error: '字母/数字/空格/方向键必须搭配 Ctrl 或 Alt（仅按 Shift 会与正常打字冲突；F1–F24 与媒体键可单键使用）' };
  }
  return { ok: true, acc: modList.concat([mainKey]).join('+') };
}

function normalizeAccelerator(raw) { const r = parseAccelerator(raw); return r.ok ? r.acc : null; }

function cloneMap(m) {
  const out = {};
  for (const k of Object.keys(m)) out[k] = [m[k][0] || '', m[k][1] || ''];
  return out;
}

/** 由持久化对象恢复绑定表：未知动作忽略，每个动作缺失时回退自身默认值，槽位规范化并去本动作内重复。 */
function normalizeBindings(raw) {
  const out = cloneMap(DEFAULT_HK_MAP);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const a of HK_ACTIONS) {
    if (!Object.prototype.hasOwnProperty.call(raw, a.id)) continue;
    const src = Array.isArray(raw[a.id]) ? raw[a.id] : (typeof raw[a.id] === 'string' ? [raw[a.id], ''] : null);
    if (!src) continue;
    const slots = [src[0], src[1]].map((v) => {
      if (v == null || String(v).trim() === '') return '';
      const acc = normalizeAccelerator(String(v));
      return acc === null ? '' : acc;
    });
    if (slots[0] && slots[0] === slots[1]) slots[1] = '';
    out[a.id] = slots;
  }
  return out;
}

function flattenBindings(map) {
  const out = [];
  for (const a of HK_ACTIONS) {
    const slots = map && Array.isArray(map[a.id]) ? map[a.id] : [];
    for (const s of slots) if (s) out.push([s, a.id]);
  }
  return out;
}

function actionLabel(id) { const a = HK_ACTIONS.find((x) => x.id === id); return a ? a.label : id; }

/** 检查跨动作重复与保留键冲突。preferredActionId 为当前正在修改的动作时，文案中的「另一方」指向另一动作。 */
function findConflictInMap(map, preferredActionId) {
  const seen = new Map();
  for (const [acc, act] of flattenBindings(map)) {
    if (Object.prototype.hasOwnProperty.call(RESERVED_LOCAL_KEYS, acc)) {
      return { ok: false, conflictAcc: acc, reservedReason: RESERVED_LOCAL_KEYS[acc], error: '快捷键 ' + acc + ' 与应用内固定快捷键冲突（' + RESERVED_LOCAL_KEYS[acc] + '）' };
    }
    if (seen.has(acc) && seen.get(acc) !== act) {
      const prevAct = seen.get(acc);
      let otherAct = prevAct;
      if (preferredActionId && prevAct === preferredActionId) otherAct = act;
      return { ok: false, conflictAcc: acc, otherAction: otherAct, action: preferredActionId || act, error: '快捷键冲突：' + acc + ' 已绑定到「' + actionLabel(otherAct) + '」' };
    }
    seen.set(acc, act);
  }
  return { ok: true };
}

function createGlobalHotkeyManager({ globalShortcut, sendAction, loadStore, saveStore }) {
  const initial = loadStore ? loadStore() : {};
  let enabled = initial.globalHotkeys !== false;
  let bindings = normalizeBindings(initial.globalHotkeyMap);
  let lastApply = { hotkeysOn: false, registered: 0, failed: [] };

  function apply() {
    lastApply = { hotkeysOn: false, registered: 0, failed: [] };
    try { if (globalShortcut) globalShortcut.unregisterAll(); } catch { }
    if (!enabled || !globalShortcut) return lastApply;
    for (const [acc, act] of flattenBindings(bindings)) {
      let okReg = false;
      try { okReg = !!globalShortcut.register(acc, () => { try { sendAction(act); } catch { } }); } catch { okReg = false; }
      if (okReg) lastApply.registered++;
      else if (!lastApply.failed.includes(acc)) lastApply.failed.push(acc);
    }
    lastApply.hotkeysOn = true;
    return lastApply;
  }

  function getState() {
    return {
      enabled: !!enabled, hotkeysOn: !!lastApply.hotkeysOn, registered: lastApply.registered,
      failed: lastApply.failed.slice(),
      bindings: cloneMap(bindings), defaults: cloneMap(DEFAULT_HK_MAP),
      actions: HK_ACTIONS.map((a) => ({ id: a.id, label: a.label, hint: a.hint })),
    };
  }

  function setEnabled(on) {
    enabled = !!on;
    if (saveStore) saveStore({ globalHotkeys: enabled });
    apply();
    return getState();
  }

  function setBinding(actionId, slotIndex, rawAcc) {
    const validAction = HK_ACTIONS.some((a) => a.id === actionId);
    if (!validAction || (slotIndex !== 0 && slotIndex !== 1)) return { ok: false, error: '无效的快捷键动作或槽位' };
    let acc = '';
    if (rawAcc != null && String(rawAcc).trim() !== '') {
      const p = parseAccelerator(String(rawAcc));
      if (!p.ok) return { ok: false, error: p.error };
      acc = p.acc;
    }
    const candidate = cloneMap(bindings);
    candidate[actionId][slotIndex] = acc;
    // 同一动作另一槽若与新值相同，自动清空另一槽避免重复
    const otherSlot = slotIndex === 0 ? 1 : 0;
    if (acc && candidate[actionId][otherSlot] === acc) candidate[actionId][otherSlot] = '';
    const conflict = findConflictInMap(candidate, actionId);
    if (!conflict.ok) return { ok: false, error: conflict.error };

    bindings = candidate;
    if (saveStore) saveStore({ globalHotkeyMap: cloneMap(bindings) });
    apply();
    return { ok: true, state: getState() };
  }

  function resetDefaults() {
    bindings = cloneMap(DEFAULT_HK_MAP);
    if (saveStore) saveStore({ globalHotkeyMap: cloneMap(bindings) });
    apply();
    return getState();
  }

  return { apply, getState, setEnabled, setBinding, resetDefaults, get bindings() { return cloneMap(bindings); } };
}

module.exports = {
  HK_ACTIONS, DEFAULT_HK_MAP, RESERVED_LOCAL_KEYS,
  parseAccelerator, normalizeAccelerator, normalizeBindings, flattenBindings, findConflictInMap,
  createGlobalHotkeyManager,
};
