'use strict';
/**
 * unseal.js —— 安妮独家音源「加密容器」解封器（宿主侧）
 *
 * 两类插件并存，必须都可用：
 *   1) 普通混淆插件（明文 JS，可能经过 javascript-obfuscator）——不进入本模块，老路径零改动
 *   2) 加密容器插件（标头含 `#@ecy`，正文是 /*BASE64:…*\/ 单行）——走这里调本机解密器
 *
 * 解密器是独立进程（native/annie-unseal.exe），不在 Electron 进程里做密码学：
 *   - 崩溃隔离：解密器挂掉不会带走主进程
 *   - 沙箱合规：Node vm 禁用了 eval/Function/WebAssembly，密码学实现放 JS 里也不安全
 *   - 逆向成本：解密逻辑不随 JS 明码分发
 *
 * 协议：spawn(bin) → stdin 写整份插件文件 → stdout 得明文正文 → exit 0
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

/** 容器正文标记（seal 产出的单行注释体） */
const CONTAINER_MARK = '/*BASE64:';
/** 加密插件标头标记：`#@ecy` 或 `#@ecy ANNIEPLG/1` */
const ECY_LINE_RE = /^#@ecy(?:\s+(\S+))?\s*$/m;

const EXE_NAME = process.platform === 'win32' ? 'annie-unseal.exe' : 'annie-unseal';

let _binPath = null; // '' = 已确认不存在
let _binChecked = false;

/** 是否为加密容器插件：头部 `#@ecy` 为唯一权威判据；
 *  正文兜底只认「结构成立」的容器（`/*BASE64:` … 且 base64 解出 `ANNIEPLG` 魔数），
 *  避免普通音源正文里恰好出现 `/*BASE64:` 字面量就被送去解密器、进而整源加载失败。 */
function isSealed(script) {
  const text = String(script || '');
  if (ECY_LINE_RE.test(text.slice(0, 4096))) return true;
  return looksLikeContainer(text);
}

/** 头部是否有 `#@ecy` 标记（容器解不开时据此区分「真坏了」还是「误判」） */
function hasHeaderMarker(script) {
  return ECY_LINE_RE.test(String(script || '').slice(0, 4096));
}

/** 容器结构自检：只解前 16 字节，够判魔数，不把整份 base64 解一遍 */
function looksLikeContainer(text) {
  const at = text.indexOf(CONTAINER_MARK);
  if (at < 0) return false;
  const from = at + CONTAINER_MARK.length;
  const end = text.indexOf('*/', from);
  if (end < 0) return false;
  const b64 = text.slice(from, end).replace(/\s+/g, '');
  if (b64.length < 64) return false;
  try {
    const head = Buffer.from(b64.slice(0, 16), 'base64');
    return head.length >= 8 && head.subarray(0, 8).toString('latin1') === 'ANNIEPLG';
  } catch {
    return false;
  }
}

/** 读取容器版本标记（诊断用），无则 '' */
function containerTag(script) {
  const m = ECY_LINE_RE.exec(String(script || '').slice(0, 4096));
  return m ? (m[1] || '') : '';
}

/**
 * 解密器签名公钥（Ed25519，hex）。私钥只在打包机的 `解密器/signing/` 下，**绝不入库**。
 * 宿主在 spawn 之前验 `<bin>.sig`：有人把解密器换成一个"把明文吐到文件里"的假二进制时，
 * 解密器自己的 `.text` 自校验毫无用处（那本来就是别人的程序），签名才是这条路的封堵。
 */
const UNSEAL_PUBKEY_HEX = 'f3c897350761f989a189d8914bf132e8310e8bcfa889313ed2de303b2d0e8e97';

/** 用公钥校验二进制签名；返回 { ok, reason } */
function verifyBinary(binPath) {
  try {
    const fsx = require('fs');
    const crypto = require('crypto');
    const sigFile = binPath + '.sig';
    if (!fsx.existsSync(sigFile)) return { ok: false, reason: '缺少签名文件 ' + path.basename(sigFile) };
    const data = fsx.readFileSync(binPath);
    const sigHex = fsx.readFileSync(sigFile, 'utf8').trim();
    if (!/^[0-9a-fA-F]{128}$/.test(sigHex)) return { ok: false, reason: '签名文件格式不对' };
    const raw = Buffer.from(UNSEAL_PUBKEY_HEX, 'hex');
    const pub = crypto.createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
      format: 'jwk',
    });
    const ok = crypto.verify(null, data, pub, Buffer.from(sigHex, 'hex'));
    return ok ? { ok: true } : { ok: false, reason: '签名不匹配（二进制被替换过）' };
  } catch (e) {
    return { ok: false, reason: (e && e.message) || String(e) };
  }
}

/**
 * 定位解密器。三候选路径（打包产物 / dev 仓库 / asarUnpack），
 * 与 AGENTS.md 第 5 条「工具路径解析」一致：少一个候选就会在 dev 或打包环境静默失效。
 * 命中后**必须验签**：不通过就当作不存在（继续试下一个候选），全失败则报错。
 */
function resolveBinary() {
  if (_binChecked) return _binPath;
  _binChecked = true;
  const candidates = [];
  if (process.env.ANNIE_UNSEAL_BIN) candidates.push(process.env.ANNIE_UNSEAL_BIN);
  // 1) dev：native/bin（构建脚本产物）与 cargo 输出目录
  candidates.push(path.join(__dirname, '../../../native/bin', EXE_NAME));
  candidates.push(path.join(__dirname, '../../../native/unseal/target/release', EXE_NAME));
  // 2) 打包：resources/native/
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'native', EXE_NAME));
    // 3) 打包(as unpacked)：resources/app.asar.unpacked/native/
    candidates.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'native', EXE_NAME));
  }
  candidates.push(path.join(process.cwd(), 'native', EXE_NAME));
  for (const c of candidates) {
    try {
      if (!c || !fs.existsSync(c)) continue;
      // 命中即验签：签名缺失/不匹配 → 视为不可用（继续试下一个候选）
      const v = verifyBinary(c);
      if (v.ok) { _binPath = c; return _binPath; }
      console.warn('[unseal] 跳过未通过签名校验的解密器: ' + c + '（' + v.reason + '）');
    } catch { }
  }
  _binPath = '';
  return _binPath;
}

function available() {
  return !!resolveBinary();
}

/**
 * 解封：传入插件文件全文，返回明文正文（UTF-8 字符串）。
 * 失败抛错，错误信息保留可诊断细节（不吞异常）。
 */
function decrypt(script, opts) {
  const bin = resolveBinary();
  if (!bin) {
    return Promise.reject(new Error('缺少解密组件（native/annie-unseal），无法加载加密音源'));
  }
  const timeoutMs = (opts && opts.timeoutMs) || 8000;
  const input = Buffer.isBuffer(script) ? script : Buffer.from(String(script || ''), 'utf8');
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      reject(new Error('解密组件启动失败: ' + e.message));
      return;
    }
    const out = [];
    const err = [];
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill(); } catch { }
      reject(new Error('解密组件超时'));
    }, timeoutMs);
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => err.push(b));
    child.on('error', (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error('解密组件执行失败: ' + e.message));
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve(Buffer.concat(out).toString('utf8'));
        return;
      }
      const detail = Buffer.concat(err).toString('utf8').trim();
      /* 退出码语义与解密器一致（见解密器 README「错误码」）：
       *   2 认证失败 · 3 容器格式非法 · 4 读写失败
       *   5 环境保护触发（反调试/反注入）——**必须单独提示**，否则会被当成「密钥不对」查错方向
       *   6 缺少宿主密钥（预留：双段密钥）· 7 自检失败 */
      const reason = code === 2 ? '校验失败（密钥不符或文件被篡改）'
        : code === 3 ? '容器格式非法'
          : code === 4 ? '读写失败'
            : code === 5 ? '环境校验未通过（疑似调试/注入环境）'
              : code === 6 ? '缺少宿主密钥'
                : code === 7 ? '解密组件自检失败'
                  : code === 8 ? '解密组件完整性校验失败（二进制被改动）'
                    : '解密失败(code=' + code + ')';
      reject(new Error('加密音源' + reason + (detail ? '：' + detail : '')));
    });
    child.stdin.on('error', () => { }); // 子进程提前退出时避免 EPIPE 崩溃
    child.stdin.end(input);
  });
}

module.exports = { isSealed, hasHeaderMarker, available, decrypt, containerTag, resolveBinary, verifyBinary, UNSEAL_PUBKEY_HEX };

