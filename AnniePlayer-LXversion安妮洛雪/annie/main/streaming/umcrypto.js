'use strict';
/* um_crypto 解密桥（Windows）—— 与 Android `core/audio/umcrypto/` 同一套分层：
 *
 *   格式表 FORMATS（kind → id / 扩展名）    ← 加格式只动这里
 *   wasm 只吐「kind + 页脚长 + 明文长 + ekey」，不认识任何具体格式
 *   open(descriptor, ekeyOverride) 由 kind 分发（Rust 侧 registry）
 *
 * 现在只登记了 QMC（QQ mflac / mgg）；将来加 NCM / KGM 只需：
 *   1) Rust `formats.rs` 里加一个 Decoder 分支 + KIND 常量
 *   2) 这张表加一条（扩展名、展示名）
 *   播放、下载、代理、错误文案全都不用改。 */

const fs = require('fs');
const path = require('path');

const DEFAULT_WASM = path.join(__dirname, 'native', 'umcrypto.wasm');

const FORMATS = {
  1: {
    id: 'qmc2',
    label: 'QQ mflac / mgg',
    exts: ['mflac', 'mgg', 'qmcflac', 'qmcogg', 'qmc0', 'qmc2', 'qmc3'],
    contentType: 'application/octet-stream',
  },
};

const EXT_INDEX = (() => {
  const map = new Map();
  for (const [kind, info] of Object.entries(FORMATS)) {
    for (const ext of info.exts) map.set(ext, { kind: Number(kind), ...info });
  }
  return map;
})();

let modulePromise = null;
let instance = null;
let wasmPathUsed = '';

async function load(wasmPath) {
  const target = wasmPath || DEFAULT_WASM;
  if (instance && wasmPathUsed === target) return instance;
  if (!modulePromise || wasmPathUsed !== target) {
    wasmPathUsed = target;
    modulePromise = WebAssembly.instantiate(fs.readFileSync(target), {}).then((r) => {
      instance = r.instance || r;
      return instance;
    });
  }
  return modulePromise;
}

function heap(inst) {
  return new Uint8Array(inst.exports.memory.buffer);
}

function writeBytes(inst, bytes) {
  const lenLocal = bytes.length;
  const ptr = inst.exports.um_alloc(lenLocal || 1);
  if (!ptr) throw new Error('um_alloc failed');
  if (lenLocal) heap(inst).set(bytes, ptr);
  return { ptr, len: lenLocal };
}

function supportedKinds() {
  if (!instance) return Object.keys(FORMATS).map(Number);
  const bitmap = instance.exports.um_kinds() >>> 0;
  return Object.keys(FORMATS).map(Number).filter((kind) => (bitmap & (1 << (kind - 1))) !== 0);
}

function formatOf(url) {
  const m = /\.([a-z0-9]{2,7})(?:[?#]|$)/i.exec(String(url || ''));
  if (!m) return null;
  return EXT_INDEX.get(m[1].toLowerCase()) || null;
}

function formatById(kind) {
  return FORMATS[kind] || null;
}

async function probe({ head, tail, total }, wasmPath) {
  const inst = await load(wasmPath);
  const headBytes = writeBytes(inst, head || Buffer.alloc(0));
  const tailBytes = writeBytes(inst, tail || Buffer.alloc(0));
  const outPtr = inst.exports.um_alloc(5 * 4);
  try {
    const code = inst.exports.um_probe(
      headBytes.ptr,
      headBytes.len,
      tailBytes.ptr,
      tailBytes.len,
      (total || 0) >>> 0,
      outPtr,
    );
    const view = new DataView(inst.exports.memory.buffer, outPtr, 20);
    const kind = view.getUint32(0, true);
    const footerLen = view.getUint32(4, true);
    const plainLen = view.getUint32(8, true);
    const ekeyLen = view.getUint32(12, true);
    const suspected = view.getUint32(16, true) !== 0;
    if (code !== 0 || !suspected || !kind) return null;
    let ekey = '';
    if (ekeyLen) {
      const out = inst.exports.um_alloc(ekeyLen);
      const n = inst.exports.um_probe_ekey(tailBytes.ptr, tailBytes.len, out, ekeyLen);
      if (n > 0) ekey = Buffer.from(heap(inst).slice(out, out + n)).toString('utf8');
      inst.exports.um_free(out, ekeyLen);
    }
    return { kind, formatId: (FORMATS[kind] || {}).id || 'unknown', footerLen, plainLen, ekey };
  } finally {
    inst.exports.um_free(outPtr, 20);
    inst.exports.um_free(headBytes.ptr, headBytes.len || 1);
    inst.exports.um_free(tailBytes.ptr, tailBytes.len || 1);
  }
}

async function probeTail(tail, wasmPath) {
  return probe({ head: Buffer.alloc(0), tail, total: 0 }, wasmPath);
}

async function open(descriptor, ekeyOverride, wasmPath) {
  const inst = await load(wasmPath);
  const ekey = String(ekeyOverride || (descriptor && descriptor.ekey) || '').trim();
  if (!ekey) throw new Error('ekey is empty');
  const kind = (descriptor && descriptor.kind) || 1;
  const ekeyBytes = writeBytes(inst, Buffer.from(ekey, 'utf8'));
  const handle = inst.exports.um_open(kind, ekeyBytes.ptr, ekeyBytes.len);
  inst.exports.um_free(ekeyBytes.ptr, ekeyBytes.len || 1);
  if (!handle) throw new Error('ekey 与格式不匹配（um_open 失败）');
  return {
    decrypt(buffer, offset) {
      const ptr = inst.exports.um_alloc(buffer.length || 1);
      if (!ptr) throw new Error('um_alloc failed');
      if (buffer.length) heap(inst).set(buffer, ptr);
      const code = inst.exports.um_decrypt(handle, ptr, buffer.length, offset >>> 0);
      if (code !== 0) {
        inst.exports.um_free(ptr, buffer.length || 1);
        throw new Error('um_decrypt failed: ' + code);
      }
      Buffer.from(inst.exports.memory.buffer, ptr, buffer.length).copy(buffer);
      inst.exports.um_free(ptr, buffer.length || 1);
      return buffer;
    },
    close() {
      try { inst.exports.um_close(handle); } catch { /* 已释放 */ }
    },
  };
}

function parseMediaUrl(raw) {
  const text = String(raw || '').trim();
  const hash = text.indexOf('#');
  if (hash < 0) return { url: text, ekey: null };
  const base = text.slice(0, hash);
  const fragment = text.slice(hash + 1);
  if (!fragment) return { url: base, ekey: null };
  const part = fragment.split('&').find((x) => /^ekey=/i.test(x));
  if (!part) return { url: text, ekey: null };
  let ekey;
  try { ekey = decodeURIComponent(part.slice(5)).trim(); } catch { ekey = part.slice(5).trim(); }
  return ekey ? { url: base, ekey } : { url: text, ekey: null };
}

function plainExtension(head) {
  const b = Buffer.from(head || []);
  if (b.length >= 4 && b.slice(0, 4).toString('latin1') === 'fLaC') return 'flac';
  if (b.length >= 3 && b.slice(0, 3).toString('latin1') === 'ID3') return 'mp3';
  if (b.length >= 4 && b.slice(0, 4).toString('latin1') === 'OggS') return 'ogg';
  if (b.length >= 8 && b.slice(4, 8).toString('latin1') === 'ftyp') return 'm4a';
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  return '';
}

function describeFailure(kind, format, reason) {
  if (kind === 'component') {
    return '无法播放加密音频：当前安装包缺少解密组件 umcrypto.wasm（执行 native/umcrypto/build-wasm.ps1 重新生成）';
  }
  if (kind === 'unknown') {
    return '无法播放：文件既不是已知的明文音频，也不是可识别的加密格式';
  }
  if (kind === 'no-key') {
    return '插件返回的是加密音频（' + format + '）但没有携带 ekey：' +
      '请在音源里把 ekey 拼到 URL 末尾（#ekey=…），或换一个已适配的音源';
  }
  const detail = reason && String(reason).trim() ? String(reason).trim() : 'ekey 与文件不匹配，或该格式尚未支持';
  return '加密音频解密失败（' + format + '）：' + detail;
}

module.exports = {
  load,
  probe,
  probeTail,
  open,
  parseMediaUrl,
  formatOf,
  formatById,
  supportedKinds,
  plainExtension,
  describeFailure,
  FORMATS,
  DEFAULT_WASM,
};
