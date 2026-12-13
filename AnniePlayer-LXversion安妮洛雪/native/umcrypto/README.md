# um_crypto（QQ mflac / mgg 解密）— Windows 端

与 Android 端同一份算法（`um_crypto` 上游，Apache-2.0 + MIT），这里编成 **WASM** 给主进程用。
不引入 `.node` 原生模块：Electron 里 `WebAssembly.instantiate` 就够了，也没有 ABI / 重编风险，
和现有的 `annie/main/streaming/am/temari.wasm`（Apple FairPlay）走同一套加载方式。

## 分层（和 Android 端一一对应）

```
annie/main/streaming/umcrypto.js      格式表 FORMATS（kind → id / 扩展名）+ wasm 桥
annie/main/streaming/umProxy.js       本机解密代理（与格式无关，入参是 descriptor）
annie/main/streaming/native/umcrypto.wasm
native/umcrypto/umcrypto-wasm/src/lib.rs   界面层：um_probe / um_probe_ekey / um_open / um_decrypt / um_kinds
native/umcrypto/um_crypto/qmc             具体算法（上游）
```

| Android | Windows | 职责 |
|---|---|---|
| `UmCryptoFormat` 枚举 | `FORMATS` 表 | kind ↔ 展示名 ↔ 扩展名 |
| `format.rs` 的 `Decoder` + `open()` | `lib.rs` 的 `Decoder` + `open()` / `um_kinds()` | **唯一分发点** |
| `UmCryptoProbe` | `umcrypto.probe()` | 页脚/魔数 → descriptor |
| `UmCryptoDataSource` / `UmCryptoStreams` | `umProxy` | 按明文偏移解密（等长流密码，seek 安全） |
| `UmCryptoFailure` | `umcrypto.describeFailure()` | 失败文案 |

调用方（`index.js`）**不认识任何格式**：后缀 → kind 查表，解密由 rust registry 分发。

## 加一个新格式（三步，不动播放/下载/代理）

1. `native/umcrypto/Cargo.toml` 的 members 里加对应上游 crate（例如 `um_crypto/ncm`）；
2. `umcrypto-wasm/src/lib.rs`：加 `KIND_NCM` 常量、`Decoder` 加一个变体、`open()` 加一条 match、
   `KIND_BITMAP` 补一位（`um_kinds()` 让 JS 侧自动看见）；
3. `annie/main/streaming/umcrypto.js` 的 `FORMATS` 加一条（`id` / `exts` / `contentType`）。

重建 wasm（`build-wasm.ps1`）→ `node scripts/umcrypto-test.js`。

## 内容

| 路径 | 说明 |
|---|---|
| `um_crypto/qmc`、`um_crypto/utils` | 上游解密实现（只取了 QMC，其它格式按需再加） |
| `umcrypto-wasm/src/lib.rs` | C ABI 门面：`um_probe / um_probe_ekey / um_open / um_decrypt / um_close / um_kinds` |
| `build-wasm.ps1` | 交叉编译 → `annie/main/streaming/native/umcrypto.wasm`（**产物入库**） |
| `test/` | 真值夹具：`qmc_head_enc.bin` / `qmc_head_dec.bin`（各 64 KiB）+ `qmc_head.ekey` |
| `../../annie/main/streaming/umcrypto.js` | 格式表 + wasm 桥：`probe / open / parseMediaUrl / describeFailure` |
| `../../annie/main/streaming/umProxy.js` | 本机 `127.0.0.1` 解密代理（支持 Range/seek，与格式无关） |

## 为什么要代理

C# 引擎（`engine/src/Decode.cs`）用 ffmpeg 直接拉 `http(s)` URL，它不会解密。
所以主进程把「CDN 密文 URL + ekey」换成一个本机地址：

```
renderer → stream:songUrl → 插件返回 http://…/x.mflac?vkey=…#ekey=<704 字符>
                                   │
                     qmc.parseMediaUrl 拆出 ekey
                                   ▼
         umProxy 起 127.0.0.1:随机端口，令牌换真实地址（ekey 不出现在引擎/日志里）
                                   ▼
  引擎拉 http://127.0.0.1:P/u/<token> → 代理按 Range 拉 CDN 密文 → 原地解密 → 明文
```

密文只在内存里过一遍；下载走的也是这条 URL，落盘的是明文。

## 重建

```powershell
powershell -ExecutionPolicy Bypass -File native\umcrypto\build-wasm.ps1
```

## 自测

```bash
node scripts/umcrypto-test.js      # 与 Android 端同一份夹具，逐字节比对
```

覆盖：64 KiB 整段解密、按明文偏移解密（seek）、句柄重入、明文魔数、无页脚时 probe 为空、
`#ekey=` fragment 拆解。

## 知道的两件事

1. **密钥来自接口，不在文件里**。`sample.mflac`（55,397,039 字节）尾部没有任何 QTag/STag/EKey
   标记，key 由坤音 `/app/getUrl` 的 `ekey` 字段给出 → 插件放进 URL fragment 带回来。
   文件自带页脚（QTag / PC1legacy）的包只是兜底，`um_footer_len`/`um_ekey_*` 就是给它留的。
2. **`.mgg` 是 Ogg 家族、`.mflac` 是 FLAC**，`formatOfEncrypted()` 按后缀给出落盘扩展名；
   真伪仍以解密后的魔数为准（`qmc.sniffExtension`）。
