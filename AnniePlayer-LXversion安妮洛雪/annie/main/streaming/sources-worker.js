'use strict';
// ============================================================================
// 音源沙箱子进程 —— 隔离第三方音源脚本的执行环境。
// V4.0.3：worker_threads 升级为独立子进程（child_process.fork），并带
//   --disallow-code-generation-from-strings 启动旗标——进程级禁用 eval/Function，
//   堵住「宿主函数 .constructor('return process')()」经典逃逸链（实测 8/8 阻断，
//   见 scripts/sandbox-escape-test.js）。vm 层另加 codeGeneration 双保险。
//   注意：Node vm 官方声明不是安全边界，第三方脚本仍须来源可信。
// 死循环/卡死只阻塞本子进程，主进程 ping 探测后 kill 熔断重建。
// 消息协议（主进程 ⇄ 子进程，process IPC）:
//   主→子: {type:'init', dir, entries} | {type:'load', entry} | {type:'unload', id}
//          | {type:'request', jobId, sourceId|null, action, source, info} | {type:'ping', id}
//   子→主: {type:'ready'} | {type:'loaded', id, ok, error?} | {type:'unloaded', id}
//          | {type:'pong', id} | {type:'result', jobId, ok, value?|error?}
// 结果统一 JSON 序列化往返（与跨线程结构化克隆相比行为更可控，兼容 Buffer/字符串/对象）。
// ============================================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { httpFetch } = require('./lx-http');
const unseal = require('./unseal');

/* 启动自检（fail-closed）：本进程必须真的禁用字符串代码生成。
 * 整条安全边界依赖 fork 时带的 --disallow-code-generation-from-strings——它会连同
 * 「宿主函数 .constructor('return process')()」一起封死；万一有人删了那个 execArgv、
 * 或将来 Node 改了行为，这里直接拒绝启动，而不是静默变成可逃逸的沙箱。
 * 注意：vm 的 codeGeneration 选项只管「在 context 里编译」的代码，管不住宿主 realm 的
 * Function 构造器 —— 所以进程级旗标才是主防线（见 scripts/sandbox-escape-test.js）。 */
try {
  // eslint-disable-next-line no-new-func
  Function('return 1');
  console.error('[lx-source] 致命：字符串代码生成未被禁用（缺少 --disallow-code-generation-from-strings），拒绝启动沙箱');
  process.exit(1);
} catch { /* 预期：抛 EvalError */ }

let _dir = '';
let _annieHs = null; // V4.6：安妮音源心跳参数（init 消息带入，挂 lxApi 供音源验证）
const _runtimes = new Map(); // id -> {handler, info}

/* ============================================================================
 * V4.6.1：安妮独家音源「标识块」
 * 脚本文件头连续的 `#@…` 明文本行即标识块，不参与混淆，由本宿主剥离后执行：
 *     #@安妮音源 v6                                     ← 身份（tag + 版本），命中才算独家源
 *     #@name …  #@description …  #@version …  #@author …  ← 展示信息
 * 标识块不是合法 JS —— 任何不做剥离的宿主（洛雪等）解析即 SyntaxError，导入必失败。
 * 洛雪类第三方源没有标识块 → 本函数原样返回，老路径一个字节都不动。
 * ========================================================================== */
const IDENTITY_PREFIX_RE = /^#@安妮音源(?:\s+(\S+))?\s*$/;
const IDENTITY_SCAN_LINES = 12;

/** 定位文件头标识块（容忍块内/块前空行）；返回 {start, end, tag, ver}，未命中 start=-1 */
function findIdentityBlock(lines) {
  let start = -1;
  let end = -1;
  let tag = '';
  let ver = '';
  const limit = Math.min(lines.length, IDENTITY_SCAN_LINES);
  for (let i = 0; i < limit; i++) {
    const line = lines[i].replace(/^\uFEFF/, '').trim();
    if (!line) continue; // 空行：块前/块内都容忍
    if (line.indexOf('#@') !== 0) break; // 首行非标识 → 块到此结束
    if (start < 0) start = i;
    end = i;
    const m = IDENTITY_PREFIX_RE.exec(line);
    if (m && !tag) { tag = '安妮音源'; ver = (m[1] || '').trim(); }
  }
  return { start, end, tag, ver };
}

/** 剥离标识块；无标识块时原样返回（洛雪源路径零改动） */
function stripIdentityBlock(script) {
  const lines = String(script || '').split(/\r?\n/);
  const b = findIdentityBlock(lines);
  if (b.start < 0) return { script, tag: '', ver: '', stripped: false };
  const out = lines.slice(0, b.start).concat(lines.slice(b.end + 1));
  return { script: out.join('\n'), tag: b.tag, ver: b.ver, stripped: true };
}

/* ---------------- 工具（与主进程原实现一致） ---------------- */
function md5(s) {
  return crypto.createHash('md5').update(typeof s === 'string' ? Buffer.from(s, 'utf8') : s).digest('hex');
}
function aesEncrypt(data, mode, key, iv) {
  const m = String(mode || 'ecb').toLowerCase();
  const alg = m.startsWith('aes-') ? m : `aes-128-${m}`;
  const cipher = crypto.createCipheriv(alg, key, alg.endsWith('ecb') ? null : (iv || Buffer.alloc(16)));
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  return Buffer.concat([cipher.update(buf), cipher.final()]);
}

/* ---------------- LX API 沙箱（与迁移前逐字段一致） ---------------- */
function createSandbox(sourceId, scriptInfo, identity) {
  /* initedFired：插件是否已经 send('inited')。
   * 用途见 loadRuntime 末尾——「handler 已注册」≠「插件可用」：
   * 安妮独家音源在 boot() 里先 await 心跳通过才置位内部 ATTESTED，
   * 期间任何 musicUrl 都会被插件按「宿主心跳未通过」拒掉（实测窗口 ~300ms）。 */
  const state = { requestHandler: null, initedHandler: null, initedFired: false };
  const EVENT_NAMES = {
    request: 'request',
    inited: 'inited',
    updateAlert: 'updateAlert',
  };

  const lxRequest = (url, options, callback) => {
    const { promise, cancelHttp } = httpFetch(url, options || {});
    promise
      .then((resp) => {
        const respObj = {
          statusCode: resp.statusCode,
          statusMessage: '',
          headers: resp.headers || {},
          bytes: resp.raw ? resp.raw.length : 0,
          raw: resp.raw,
          body: resp.body,
        };
        callback(null, respObj, respObj.body);
      })
      .catch((err) => callback(err, null, null));
    return cancelHttp;
  };

  const lxApi = {
    EVENT_NAMES,
    env: 'any-listen',
    version: '2.0.0',
    currentScriptInfo: scriptInfo,
    /* V4.6：安妮播放器指纹——音源验证宿主身份用（洛雪无此字段） */
    __annieHost: true,
    /* V4.6.1：握手参数（端口+密钥+身份）只注入「带标识块」的独家源；
     * 洛雪类第三方源拿到的是 undefined —— 与改造前一致，行为零变化。 */
    __annieHs: identity
      ? { port: (_annieHs && _annieHs.port) || 0, key: (_annieHs && _annieHs.key) || '', tag: identity.tag, ver: identity.ver }
      : undefined,
    on(eventName, handler) {
      if (eventName === EVENT_NAMES.request) state.requestHandler = handler;
      else if (eventName === EVENT_NAMES.inited) state.initedHandler = handler;
    },
    send(eventName, data) {
      if (eventName === EVENT_NAMES.request && state.requestHandler) {
        return Promise.resolve().then(() => state.requestHandler(data));
      }
      if (eventName === EVENT_NAMES.inited) {
        state.initedFired = true;
        return Promise.resolve();
      }
      return Promise.reject(new Error('未知事件: ' + eventName));
    },
    request: lxRequest,
    utils: {
      crypto: {
        md5,
        aesEncrypt,
        randomBytes: (len) => crypto.randomBytes(len),
        buffer: Buffer,
      },
      buffer: {
        from: (...args) => Buffer.from(...args),
        bufToString: (buf, format) => Buffer.from(buf).toString(format === 'hex' ? 'hex' : 'utf8'),
      },
      zlib: {
        inflate: (data) => Promise.resolve(require('zlib').inflateSync(data)),
        deflate: (data) => Promise.resolve(require('zlib').deflateSync(data)),
      },
    },
  };

  const sandbox = {
    globalThis: null,
    lx: lxApi,
    window: { lx: lxApi },
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    encodeURIComponent, decodeURIComponent, encodeURI, decodeURI,
    TextEncoder, TextDecoder,
    Buffer: undefined,
    fetch: undefined,
    require: undefined,
    process: undefined,
    module: undefined,
    exports: undefined,
  };
  // 洛雪自定义音源运行在 Chromium 隐藏窗口；仅给第三方源补最小浏览器全局，避免脚本用 typeof 探测时误判 Node vm。
  if (!identity) {
    sandbox.document = {};
    sandbox.navigator = {};
  }
  sandbox.globalThis = sandbox;
  return { sandbox, state };
}

/* ---------------- 运行时管理 ---------------- */
async function loadRuntime(entry) {
  const file = path.join(_dir, entry.id + '.js');
  const raw = fs.readFileSync(file, 'utf8');
  // V4.6.1：剥掉文件头标识块（独家源）；无标识块 = 洛雪类第三方源，原样执行
  const ident = stripIdentityBlock(raw);
  // V4.6.2：加密容器插件（标头 `#@ecy`）——正文是 /*BASE64:…*/ 单行容器，先解封成明文再执行。
  // 普通混淆插件不含该标记 → script 就是原文，老路径一个字节都不动。
  let script = ident.script;
  let sealed = false;
  if (unseal.isSealed(raw)) {
    try {
      script = await unseal.decrypt(raw);
      sealed = true;
    } catch (e) {
      // 头部明写了 `#@ecy` = 确实该是容器：解不开就是坏了/被改过，必须报错，不能悄悄按明文跑
      if (unseal.hasHeaderMarker(raw)) throw e;
      // 只有正文兜底命中（第三方源里恰好出现 `/*BASE64:` 字面量）→ 回退明文执行，不让整源挂掉
      console.warn('[lx-source] 容器标记疑似误判，按明文执行: ' + (e && e.message));
      script = ident.script;
    }
  }
  const info = { name: entry.name, version: entry.version, description: entry.description, author: entry.author };
  const { sandbox, state } = createSandbox(entry.id, info, ident.stripped ? { tag: ident.tag, ver: ident.ver } : null);
  try {
    // V4.0.3 安全加固：codeGeneration 全关——禁用 eval / Function 构造器 / WebAssembly，
    // 堵住「宿主函数 .constructor('return process')()」经典逃逸链。
    // 注意：Node vm 官方声明不是安全边界，此处为纵深防御；导入第三方脚本仍需来源可信。
    vm.createContext(sandbox, {
      name: 'lx-source:' + entry.id,
      codeGeneration: { strings: false, wasm: false },
    });
    vm.runInContext(script, sandbox, { timeout: 5000, filename: entry.id + '.js' });
  } catch (e) {
    _runtimes.delete(entry.id);
    throw new Error(`音源脚本执行失败: ${e.message}`);
  }
  // 注册可能是异步的（插件先把心跳 await 完再 on(request)，如「章鱼音源特供版」）：
  // 给最多 2s 的窗口轮询，既兼容同步注册，也兼容先握手后注册的写法。
  let waited = 0;
  while (typeof state.requestHandler !== 'function' && waited < 2000) {
    await new Promise((r) => setTimeout(r, 50));
    waited += 50;
  }
  if (typeof state.requestHandler !== 'function') {
    _runtimes.delete(entry.id);
    throw new Error('音源脚本未注册请求处理器 (lx.on("request", ...))');
  }
  /* 「handler 已注册」≠「插件可用」：安妮独家音源顶层同步注册 on('request')，但真正的就绪
   * 标志在 boot() 里 await 心跳之后才置位 —— 这期间来的 musicUrl 会被插件按
   * 「宿主心跳未通过」拒掉（实测 ~300ms 窗口，启用音源后立刻播放 / 启动恢复播放会撞上）。
   *
   * 只对「安妮独家源（带标识块）或加密容器」等：第三方洛雪源不靠 inited 判就绪，等它等于
   * 白白拖慢启动（init 对 entries 是串行循环，每个源各加一份等待，实测单个 ~1s）。
   * 上限给到 3s：慢就绪的独家源（实测有 1.2s 才 send('inited') 的写法）也能等到，不再靠请求侧重试。 */
  if (ident.stripped || sealed) {
    let waitedInit = 0;
    while (!state.initedFired && waitedInit < 3000) {
      await new Promise((r) => setTimeout(r, 50));
      waitedInit += 50;
    }
  }
  _runtimes.set(entry.id, { handler: state.requestHandler, info, exclusive: !!ident.stripped, tag: ident.tag, ver: ident.ver, sealed });
  if (state.initedHandler) {
    try { Promise.resolve(state.initedHandler({ status: true, sources: {} })).catch(() => { }); } catch { }
  }
}

/* ---------------- 消息处理 ---------------- */
function post(obj) { try { process.send(obj); } catch { } }

/** 结果统一 JSON 序列化：URL 字符串/普通对象直接透传；Buffer 转 {type:'Buffer',data}；不可序列化降级 String */
function safeClone(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (e) {
    return String(value);
  }
}

function handleRequestMessage(msg) {
  const rt = msg.sourceId ? _runtimes.get(msg.sourceId) : null;
  // V4.0.3：异步处理超时兜底——脚本返回永不 resolve 的 Promise 时不再无限挂起（死循环仍由主进程看门狗 terminate）
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('音源脚本处理超时 (15s)')), 15000));
  Promise.race([
    Promise.resolve()
      .then(() => {
        if (!rt) throw new Error(msg.sourceId ? '音源未加载' : '没有已启用的音源');
        return rt.handler({ action: msg.action, source: msg.source, info: msg.info });
      }),
    timeout,
  ])
    .then((value) => post({ type: 'result', jobId: msg.jobId, ok: true, value: safeClone(value) }))
    .catch((err) => post({ type: 'result', jobId: msg.jobId, ok: false, error: String((err && err.message) || err) }));
}

process.on('message', async (msg) => {
  switch (msg.type) {
    case 'init':
      _dir = msg.dir;
      if (msg.annieHs) _annieHs = msg.annieHs; // V4.6：心跳参数（端口+密钥）
      for (const entry of msg.entries) {
        try {
          await loadRuntime(entry);
          post({ type: 'loaded', id: entry.id, ok: true });
        } catch (e) {
          post({ type: 'loaded', id: entry.id, ok: false, error: String(e.message || e) });
        }
      }
      break;
    case 'load':
      try {
        await loadRuntime(msg.entry);
        post({ type: 'loaded', id: msg.entry.id, ok: true });
      } catch (e) {
        post({ type: 'loaded', id: msg.entry.id, ok: false, error: String(e.message || e) });
      }
      break;
    case 'unload':
      _runtimes.delete(msg.id);
      post({ type: 'unloaded', id: msg.id });
      break;
    case 'request':
      handleRequestMessage(msg);
      break;
    case 'ping':
      post({ type: 'pong', id: msg.id });
      break;
  }
});

post({ type: 'ready' });
