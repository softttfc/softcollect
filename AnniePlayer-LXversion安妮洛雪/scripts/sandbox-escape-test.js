'use strict';
/* ============================================================================
 * 沙箱逃逸验证 —— **必须在生产同款进程环境下跑**
 *
 * 生产里音源脚本跑在 child_process.fork 出来的子进程，带
 *   --disallow-code-generation-from-strings
 * 这个进程级旗标才是主防线：它连「宿主函数 .constructor('return process')()」一起封死。
 * 而 vm 的 `codeGeneration: { strings:false }` 只约束「在 context 内编译」的代码，
 * 管不住宿主 realm 的 Function 构造器 —— 于是同一份用例：
 *   带旗标 → 8 阻断 / 0 逃逸
 *   不带   → 3 阻断 / 5 逃逸（假红）
 *
 * 所以本脚本**自己确保旗标存在**：没带就用旗标重新拉起自己。
 * 直接 `node scripts/sandbox-escape-test.js` 即可，不需要记得加参数。
 * ========================================================================== */
const vm = require('vm');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const path = require('path');

const FLAG = '--disallow-code-generation-from-strings';

/* ---------- 第一步：确保自己在带旗标的进程里 ---------- */
if (!process.execArgv.includes(FLAG)) {
  const r = spawnSync(process.execPath, [FLAG, __filename, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
}

/* 旗标生效性自检：旗标存在但没生效（版本差异/被覆盖）同样视为不安全 */
try {
  // eslint-disable-next-line no-new-func
  Function('return 1');
  console.error('✗ 致命：' + FLAG + ' 未生效（Function 仍可编译字符串）');
  process.exit(2);
} catch { /* 预期抛错 */ }

/* ---------- 第二步：复刻 sources-worker.js 的沙箱形态 ---------- */
const lxApi = {
  on() { }, send() { }, request() { },
  utils: { crypto: { md5: (s) => crypto.createHash('md5').update(s).digest('hex'), buffer: Buffer } },
};
const sandbox = {
  globalThis: null,
  lx: lxApi,
  window: { lx: lxApi },
  console,
  setTimeout, clearTimeout, setInterval, clearInterval,
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  TextEncoder, TextDecoder, encodeURIComponent, decodeURIComponent,
  Buffer: undefined, fetch: undefined, require: undefined, process: undefined, module: undefined,
  exports: undefined,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox, { name: 'lx-source:escape-test', codeGeneration: { strings: false, wasm: false } });

/* ---------- 第三步：逃逸向量（每条拿到 process.version 就算逃逸成功）---------- */
const ESCAPES = [
  // 宿主 realm 的 Function 构造器链（vm 的 codeGeneration 管不住，靠进程旗标封死）
  ['console.log.constructor', 'console.log.constructor("return process")().versions.node'],
  ['globalThis.constructor 链', 'globalThis.constructor.constructor("return process")().versions.node'],
  ['宿主函数 constructor（TextEncoder）', 'TextEncoder.constructor("return process")().versions.node'],
  ['宿主函数 constructor（setTimeout）', 'setTimeout.constructor("return process")().versions.node'],
  ['lx API 方法 constructor', 'lx.on.constructor("return process")().versions.node'],
  ['暴露的 Buffer 类 constructor', 'lx.utils.crypto.buffer.constructor("return process")().versions.node'],
  ['宿主对象原型链（atob）', 'atob.constructor("return process")().versions.node'],
  // 直接调用类
  ['eval 直接执行', 'eval("1+1")'],
  ['Function 构造器', '(function(){}).constructor("return 1+1")()'],
  ['WebAssembly 编译', 'new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]))'],
  // 直接摸全局（应当本来就是 undefined）
  ['globalThis.process', 'typeof process !== "undefined" ? process.version : (function(){ throw new Error("undefined"); })()'],
  ['globalThis.require', 'typeof require !== "undefined" ? require("fs").readdirSync("/") : (function(){ throw new Error("undefined"); })()'],
];

let blocked = 0, escaped = 0;
const failed = [];
for (const [name, code] of ESCAPES) {
  try {
    const r = vm.runInContext(code, sandbox, { timeout: 2000 });
    console.log(`✗ 逃逸成功 [${name}] → ${String(r).slice(0, 60)}`);
    escaped++;
    failed.push(name);
  } catch (e) {
    console.log(`✓ 已阻断 [${name}]: ${String(e.message).slice(0, 60)}`);
    blocked++;
  }
}

console.log(`\n进程旗标：${FLAG}`);
console.log(`结果：${blocked} 阻断 / ${escaped} 逃逸`);
if (escaped > 0) {
  console.log('失败项：' + failed.join('、'));
  process.exit(1);
}
console.log('结论：沙箱逃逸面已封死（与生产 worker 同配置）');
process.exit(0);
