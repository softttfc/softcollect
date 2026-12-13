# native/ —— 安妮独家音源「加密容器」解密器

本目录只放**产物与宿主接线**，解密器源码不随仓库分发（音源作者私有，另行交接）。

> **交接状态（2026-12-09）**：解密器源码包已**私发作者**（`安妮-unseal-源码包-20261209.zip`，
> 含 `unseal-core/`、白盒表与种子、`seal.js`/`verify.js`、`obf/`、`linkproxy/`、`android/`、`tools/jsvm/`）。
> 仓库内只保留 Windows 二进制与接线代码；**源码、种子、白盒表一律不入库、不外发**。

## 内容

| 路径 | 说明 |
|---|---|
| `bin/annie-unseal.exe` | 解密器产物（独立进程，stdin 读容器 / stdout 写明文） |
| `../annie/main/streaming/unseal.js` | 宿主侧接线：识别加密插件并调起解密器 |

## 宿主行为（两类插件并存）

- **普通混淆插件**（明文 JS）：走原路径，行为与改造前完全一致。
- **加密容器插件**：`#@` 标识块内含 `#@ecy` 标记，正文为单行 `/*BASE64:…*/` 容器；宿主解封后交给 `vm.runInContext`。
  - 标记形如 `#@ecy ANNIEPLG/2`；解密器同时兼容旧的 `ANNIEPLG/1` 容器（历史插件不用重打）。

### 自带诊断（排障用，不含明文/密钥）

```powershell
resources\native\annie-unseal.exe --fp          # 白盒表指纹，必须与发版台账一致
resources\native\annie-unseal.exe --self-test   # 内置自检（base64/容器/KDF/白盒 KAT）
resources\native\annie-unseal.exe --diag --file <插件.js>   # 一行 JSON + 退出码
```

退出码：`0` 成功 / `2` 认证失败 / `3` 容器格式非法 / `4` IO / **`5` 环境校验未通过（反调试误杀也会走这里）** / `6` 缺少宿主密钥 / `7` 自检失败 / **`8` 自身完整性失败（二进制被改过）**。
宿主侧（`unseal.js`）已把 5/6/7 翻成可读文案，避免把「环境误杀」当成「密钥不对」去查。

分流逻辑见 `annie/main/streaming/unseal.js:isSealed()`，加载点见
`annie/main/streaming/sources-worker.js:loadRuntime()`。

## 打包

`package.json` → `build.extraResources`：`native/bin → native`，
运行时落在 `resources/native/annie-unseal.exe`（`unseal.js` 按三候选路径解析：
dev 仓库 → `resources/native` → `app.asar.unpacked`）。

## 约束

- 解密器必须是独立可执行文件：Node 的 vm 沙箱禁用了 eval/Function/WebAssembly，
  密码学实现不能放 JS；独立进程还能做崩溃隔离。
- 加密插件在解密器缺失时会直接报错，不会静默降级成空脚本。


