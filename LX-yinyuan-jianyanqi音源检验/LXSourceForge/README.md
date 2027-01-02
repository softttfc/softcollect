---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: 67425aee6b41b6be2f991b4754092804_9616ad0b027111f2b7a2525400f8a581
    ReservedCode1: cQCDfFVzb0hGShtmgnFwCYdLWtMi2MxPlWC76Z14Lqi0zxH5ZpUxTgxa0zQxIDyJxTsrsN9jocW4Mj63tv7QgA/jQfw/0cCf8eNU9GsTb7/zgFXFMzT8ZSSzZR4xpALIfXK+X3HfpZIhGgC5qsP+5DIWltMmW4Ok9cvPLOlzCLVjMGt73vP1xT9xllY=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: 67425aee6b41b6be2f991b4754092804_9616ad0b027111f2b7a2525400f8a581
    ReservedCode2: cQCDfFVzb0hGShtmgnFwCYdLWtMi2MxPlWC76Z14Lqi0zxH5ZpUxTgxa0zQxIDyJxTsrsN9jocW4Mj63tv7QgA/jQfw/0cCf8eNU9GsTb7/zgFXFMzT8ZSSzZR4xpALIfXK+X3HfpZIhGgC5qsP+5DIWltMmW4Ok9cvPLOlzCLVjMGt73vP1xT9xllY=
---

# LXSourceForge 托管目录

本目录供 LXSourceForge.exe（洛雪音源合并/判定/去重/诊断工具）做**库更新**与**自身更新**使用。

| 文件 | 用途 | 程序内引用 |
| --- | --- | --- |
| `library.json` | 判定口径库（音源条目 / 端点条目 / 判定关键词） | 设置 → 库更新地址 |
| `manifest.json` | 自身更新清单（version / url / sha256） | 设置 → 自身更新地址 |
| `LXSourceForge.exe` | 主程序 | manifest 的 `url` 指向它 |
| `libwinpthread-1.dll` | 运行库，必须与 exe 同目录 | — |
| `merged-source-latest.js` | **最新（推荐订阅）**：v1.8.0-lite，A 系 + 墨澜合并，8 平台，无损档门禁覆盖 kg/kw；地址固定，内容随版本更新 | 洛雪「自定义源」订阅 |
| `merged-source.json` | 音源自动更新清单（version / sha256 / size / url / releaseUrl） | 订阅校验用 |
| `merged-source-v1.8.0-lite.js` | 版本化归档，与当前 latest 同内容（酷我溯音通道 + 门禁修复） | 固定版本导入 |
| `merged-source-v1.6.4-lite.js` | 旧版：在 v1.6.3 基础上给酷我档补溯音接口 | 仅供回退 |
| `merged-source-v1.6.3-lite.js` | 稳定版：去更新版合并音源，7 源聚合五平台，含出口短片段门禁 | 洛雪「自定义源」导入 |
| `merged-source-v1.6.2-lite.js` | 旧版（无出口门禁，酷我 320k 可能出 11 秒试听链） | 仅供回退 |

## 直接可用的地址

库（已内置进 exe，开箱即用）：

```
https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/library.json
```

自身更新清单：

```
https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/manifest.json
```

洛雪在线音源订阅链接（v1.8.0，推荐，地址固定、内容自动随版本更新）：

```
https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/merged-source-latest.js
```

音源自动更新清单（版本 / sha256 / 体积 / Release 地址）：

```
https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/merged-source.json
```

jsDelivr 备源（`@main` 有缓存，需即时生效时把 `@main` 换成 tag 或提交哈希）：

```
https://cdn.jsdelivr.net/gh/pojianhuaidao/LX-yinyuan-jianyanqi@main/LXSourceForge/merged-source-latest.js
```

v1.6.3（稳定版）：

```
https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/merged-source-v1.6.3-lite.js
```

国内 raw 打不开时，把域名前缀换成 jsDelivr：

```
https://cdn.jsdelivr.net/gh/pojianhuaidao/LX-yinyuan-jianyanqi@main/LXSourceForge/library.json
```

exe 内的库地址与自身更新地址已按 `raw|jsDelivr` 双源写死，第一个失败会自动换第二个。

## 更新流程

**改判定规则**：编辑 `library.json` 的 `libraryVersion`（如 `2026.12.29.1`）→ 提交 → exe 点「更新库」。
**出新版本**：上传新 exe → `(Get-FileHash .\LXSourceForge.exe -Algorithm SHA256).Hash.ToLower()` → 填进 `manifest.json` 的 `sha256`，同时改 `version` → 提交 → exe 点「检查更新」。

程序会校验 SHA-256，不匹配直接放弃替换，不会装坏文件。

## 使用步骤（v1.2.0）

1. 双击 `LXSourceForge.exe`（`libwinpthread-1.dll` 必须同目录）。
2. 点「导入文件」选单个 `.js`，或「导入目录」批量；也可以直接把 `.js` 拖到 exe 图标上，或用命令行 `LXSourceForge.exe "D:\xxx.js"`，程序会启动后自动导入并判定。
3. 点「判定」：结果不在弹窗，而在列表中列（状态 / 端点 / 平台 / 备注）和上方详情框、右侧日志框。判定后会自动选中第 1 块并在详情框展开。
4. 点「诊断存活」：未勾选任何块时会自动全选；结果看列表「存活」列（2xx/206 = 可达，403 = 需鉴权，超时 = 不可达）。
5. 想一步跑完判定 + 去重 + 诊断，直接点「一键处理」。
6. 要合并成可用音源文件，点「合并输出」，生成**标准洛雪头部**（`/**` + `@name/@description/@version/@author/@homepage`）且**不带 UTF-8 BOM** 的 `.js`，再到洛雪「自定义源」本地导入。
7. **联网搜集**（v1.1.0）：从 `library.json` 的 `discover.repos` 仓库树里筛 `.js`，按同名与内容 SHA 去重后下载到 `exe\cache\remote\`，过滤非洛雪 / MusicFree / 插件 / 构建产物，剔除项归档到 `_rejected\`。
8. **深度实测**（v1.1.0）：调用 `scripts\tester.js`，用真实歌曲 ID + `Range` 总长 + 前 4 字节音频魔数 + 码率门禁判源，结果回填「实测」列；无任何 OK 档的源自动取消勾选，避免把废源合并进成品。

v1.0.2 变更：未导入时点判定/诊断会明确提示到日志；诊断未勾选自动全选；判定后自动定位详情；新增「一键处理」；单文件源自测不再误报「系统段 0 段」；支持启动参数/拖放自动导入。

v1.0.3 变更：**合并输出改为洛雪规范**——头部由 `/*!` 改为 `/**`，补齐 `@description/@author/@homepage`，`@version` 取所并音源的真实版本号（不再是 `lsf-0`），并**去掉 UTF-8 BOM**。原先带 BOM + 头部字段不全的产物，导入洛雪会提示「无效」；此版产物实测可正常导入并初始化。同时修正合并块计数（此前统计会多 1）。

自测校验项已同步升级：输出无 BOM、头部五字段齐全、头部为标准块注释，三项任一不满足即 FAIL。

v1.1.0 变更：

- 新增「联网搜集」：按库里的 `discover.repos` 清单（内置 12 个兜底 + 远程 30 个）抓 GitHub 仓库树筛 `.js`，单次上限 40 文件 / 单仓库 6 文件 / 单文件 900KB；同名与内容 SHA 双重去重，非洛雪 / MusicFree / 插件 / 构建产物一律过滤，剔除项归档 `_rejected\`。
- 新增「深度实测」：真取链判源，靠 `Range` 总长 + 前 4 字节音频魔数 + 码率门禁识别试听片段与假源；无 OK 档的源自动取消勾选。
- 「去重」加入后端维度：按 API 后端主机集合判断，重合 ≥ 70% 视为同一壳，保留更能打的（忽略 `github.com`、`raw.githubusercontent.com`、`jsdelivr.net`、`unpkg.com`、`gitee.com`、`lxmusic.cn` 等前端域名）。
- 命令行补齐：`--fetch "<outdir>" "<report>"`、`--dedup "<srcdir>" "<report>"`、`--deep "<srcdir>" "<jsonl>"`、`--updatelib`、`--exportlib "<dst>"`、`--selftest "" "<report>"`。
- 凭据读 Windows 凭据管理器（`git:https://pojianhuaidao@github.com`）或 `GITHUB_TOKEN` / `GH_TOKEN`，不写盘、不打印；匿名 API 60 次/小时，带 token 5000 次/小时，命中限速会在日志里明示。

v1.2.0 变更：

- 界面重做：所有按钮改为自绘扁平圆角卡片，主操作（一键处理 / 合并输出 / 联网搜集）蓝底白字、强调操作（诊断存活 / 深度实测 / 更新库 / 检查更新）淡蓝底蓝字、其余白底带淡描边；补齐悬停与按下的变色反馈；按钮按「导入编辑 / 判定诊断 / 一键合并 / 联网更新 / 设置」五组留白分隔；列表去掉网格线，全局 14px 边距、浅灰底白卡片。
- 修复崩溃：**「联网搜集」进行中再点「更新库」会崩溃**。三个根因一并处理——日志容器被后台线程与界面线程无锁并发读写（`std::vector` 扩容期堆破坏）、后台任务直接改写全局库对象、按钮可重入叠跑任务。现在日志读写在临界区内、任务加了互斥（进行中再点会明确提示「有任务正在进行，请等当前任务结束再执行「更新库」」）、库更新结果交回界面线程统一应用。
- 新增崩溃转储：未处理异常会写 `%LOCALAPPDATA%\LXSourceForge\logs\crash-*.log`，含异常码、出错地址、模块、寄存器与崩溃前 200 条日志，便于后续定位。
- 已实测验证：联网搜集进行中点更新库只提示不崩溃；搜集完成后再点更新库可正常拉到远端库（日志 `库已更新到 2026.12.28.2（7 个音源条目，6 个端点条目）`）；命令行自检 6 项全 PASS。

## 合并音源 v1.6.3-lite（洛雪兼容版）

文件：`merged-source-v1.6.3-lite.js`

- 头部为 `/**` 五字段、**无 UTF-8 BOM**，洛雪可正常导入初始化。
- 新增**出口短片段门禁**：所有 musicUrl 出链统一按 `max(128KB, 时长秒数 × 3000)` 复核长度，HEAD 无长度时用 `Range: bytes=0-15` 取 `Content-Range` 总长；判定为试听片段即拒绝，交洛雪按分档降级。修复酷我 320k 返回 `car-*.kuwo.cn` 11 秒 / 0.18MB 试听链的问题。
- 实测（同一首歌，真实 ID 取链 + Range 校验魔数与总长）：网易 FLAC 30.17MB / 320k 10.64MB；QQ FLAC 52.83MB / 320k 10.29MB / 128k 4.12MB；酷我 FLAC 52.83MB / 128k OGG 9.85MB，320k 被门禁拒绝；酷狗 FLAC 30.17MB / 320k 10.29MB / 128k 4.12MB。
- 已知边界：酷我 320k 上游目前只发试听，故该档会失败并由洛雪降级，属接口能力问题。

## 合并音源 v1.8.0-lite（自动更新版）

文件：`merged-source-latest.js`（= `merged-source-v1.8.0-lite.js`），976,657 字节，无 BOM，sha256 `dc279a8bb949cd3f93663a122b2497a93647a2c85171a8c6a9a6076cade70553`。

- 基线：v1.6.3-lite（A 系）+ 墨澜 v2.5.1（B 系），并合入上游 v1.6.4 的酷我补丁。
- 8 平台：`wy` `tx` `kw` `kg` `mg` `qs` `joox` `local`；`tx`/`kg`/`mg`/`qs`/`joox` 墨澜优先，`kw`/`wy` A 系优先，全部通道去更新，加载期请求 0。
- 酷我无损档补齐：走酷我官方 `kw-er.kuwo.cn` 的 `F000…` 直链，实测真 fLaC 55,397,039 字节 / HTTP 206。
- 无损档门禁扩展至 `kg` + `kw`，并修复探测请求缺 UA 导致被 CDN 403、门禁被「无法判断」放行的问题。
- 自动更新：订阅 `merged-source-latest.js` 即可，脚本内 `@version` 递增会触发洛雪更新提示；`merged-source.json` 记录版本与 sha256；`.github/workflows/sync-merged-source.yml` 在 latest 变更后自动重算 sha256、更新清单并发 Release。
- 实测细节见 `docs/合并音源-v1.8.0-实测报告.md`。

## 注意

- jsDelivr 的 `@main` 有约 12 小时缓存，改完库想立即生效就把 `@main` 换成提交哈希或 tag。
- raw 路径大小写敏感，目录名保持 `LXSourceForge`。
- 本目录（`LXSourceForge/`）只放发布物；源码在 `src/`、文档在 `docs/`、脚本在 `scripts/`、历史合并源在 `sources/`，各自独立更新。
- 仓库不含 `build-artifacts/`、`candidates/`、`scripts-debug/`，那些是本地实测与调试产物，体积大且随时可重新生成。
*（内容由AI生成，仅供参考）*
