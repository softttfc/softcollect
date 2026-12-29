---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: 67425aee6b41b6be2f991b4754092804_c1356d25026f11f29b6352540072b1e8
    ReservedCode1: MIHzHp3dyndcKWKwoS3E7WthS00Z6ryL3wOJ8rZeM65nS7CKXDRW01uqA2GppRqTSGPYvDYMIKaDRXu50mzYd/9C6pFLxSC13oEL8qJUuGeGwFE5jaRimY76Sue49dOOSuSv+wT/vKEyyE4BBPtQ3JzozIlIF4DVBViHzdMZa9+dJX0HflsxUtrLdcs=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: 67425aee6b41b6be2f991b4754092804_c1356d25026f11f29b6352540072b1e8
    ReservedCode2: MIHzHp3dyndcKWKwoS3E7WthS00Z6ryL3wOJ8rZeM65nS7CKXDRW01uqA2GppRqTSGPYvDYMIKaDRXu50mzYd/9C6pFLxSC13oEL8qJUuGeGwFE5jaRimY76Sue49dOOSuSv+wT/vKEyyE4BBPtQ3JzozIlIF4DVBViHzdMZa9+dJX0HflsxUtrLdcs=
---

# LX Source Forge 使用说明（v1.0 / 2026-12-28）

音源脚本一体化编辑器：导入 → 判定 → 去重 → 诊断存活 → 合并输出，全流程离线可用，联网部分（库更新、自身更新）可关。

## 一、交付文件

| 文件 | 说明 |
| --- | --- |
| `LXSourceForge.exe` | 主程序，Win32 GUI，单文件运行（WinHTTP 直连，无浏览器内核依赖） |
| `libwinpthread-1.dll` | **必须与 exe 放在同一目录**，缺失会报 0xc0000135 无法启动 |
| `LXSourceForge-library.json` | 内置库导出的可托管版本，上传到任意静态站点/对象存储后，把 URL 填进“设置→库更新地址”即可云端分发 |
| `LXSourceForge-manifest.json` | 自身更新清单模板，`url` 换成你的真实地址上传即可 |
| `GitHub托管与更新流程.md` | 用 GitHub raw / jsDelivr 托管库与 exe 的完整步骤与踩坑表 |
| `合并音源-20261228-v1.6.2-lite-去更新版.js` | 本次交付的去更新版合并音源 |

## 二、界面与按钮

工具栏从左到右：

1. **导入文件**：选 1 个或多个 `.js` 音源脚本。
2. **导入目录**：递归收集目录内所有 `.js`。
3. **移除 / 上移 / 下移**：调整列表与合并顺序（顺序影响合并后的调度优先级）。
4. **全选 / 全不选**：控制哪些块参与合并。
5. **判定**：计算 SHA-256、体积、行数、平台覆盖（wy/tx/kw/kg/mg）、端点数、更新检查、上报、高危特征，写入“判定”列。
6. **去重**：完全重复（同 SHA）、同名同版本、同名多版本（保留最高版本）三类自动取消勾选。
7. **诊断存活**：对每个块抽样最多 6 个端点，8 线程并发、单端 6 秒超时，输出状态码/耗时/可达性。
8. **合并输出**：把勾选块按顺序拼成一个脚本，带生成头（名称、版本、时间、工具版本、组成清单），UTF-8 BOM 写出。
9. **更新库**：按“设置”里的 library.json URL 拉取并校验 schema，写入 `%LOCALAPPDATA%\LXSourceForge\library.json`。
10. **检查更新**：按 manifest.json 检查自身新版本，下载后校验 SHA-256，落地 `exe.new` 与 `replace.bat`，确认后替换重启。
11. **设置 / 关于**。

列表下方三栏：块详情（名称、版本、体积、SHA、平台、端点、判定原文）、日志（所有操作留痕）、状态栏（库来源、版本、联网开关）。

## 三、判定口径

- **SHA-256**：块正文（不含分段标记）的哈希，用于识别完全重复。
- **端点数**：从源码中抽取的 http(s) URL 去重计数，非“可用接口数”。
- **更新检查 / 上报**：命中规则表中的关键词即标记；若同时识别到开关已关闭（`UPDATE_ENABLE = false`、`PANEL_REPORT_URL = ''`），文案显示为“更新检查已停用(残留代码) / 上报已停用(残留代码)”，表示源码保留但运行时不再联网。
- **高危特征**：`child_process`、`execSync`、`spawnSync`、`shutdown /s`、`reg add`、`taskkill` 等，命中会在判定列展开具体词。
- 系统段（兼容层、请求净化层、调度器、歌词引擎等）不参与去重，默认保留。

## 四、去重规则

1. 同 SHA → 后出现的块取消勾选，并在详情里标注与第几块重复。
2. 同名同版本 → 后出现的块取消勾选。
3. 同名多版本 → 仅保留版本号最高的一块勾选，其余标注旧版本。

版本比较支持 `1.7.17`、`v2.2.2-261031-fix`、`260925` 这类混合写法（数字段逐段比较，非数字段按字典序）。

## 五、诊断存活规则

不是取源码里前 6 个 URL，而是按“像不像取链接口”打分排序后抽样：

- 加分：`geturl`、`/url`、`/music`、`/api`、`/play`、`/song`、`quality`、`level`、`br`、`api.php`。
- 减分：`lxmusic.cn`、`github.com`、`gitee.com`、超长 URL、`.css`、`.js?`、`.png`、`.svg`。

判定标准：HTTP 2xx/206 视为可达；403 记“需鉴权”；404 记“路径不存在”；5xx 记“异常”；连接失败给 WinHTTP 错误码（如 12002 超时）。该结果只用于快速摸排，不等同于真实歌曲取链验证。

## 六、联网与动态更新

- **离线**：不点“更新库/检查更新”，程序不发任何网络请求（诊断存活除外，那是用户主动触发）。
- **库更新**：设置里填 `library.json` 的 URL → 点“更新库” → 校验 `schema` 与字段 → 覆盖本地缓存。库内容包含音源条目、端点条目、判定关键词三张表，改库即可改变判定口径，无需重编译。
- **多源回退**：库地址与自身更新地址都支持用 `|` 分隔多个 URL（也可用 `;`、`,`），按顺序尝试，第一个成功即用，失败项逐条写日志，避免单点。
- **导出可托管库**：`LXSourceForge.exe --exportlib D:\pub\library.json`，把导出文件放到你自己的静态托管（对象存储 / 内网 nginx / GitHub raw 均可）。
- **自身更新**：设置里填 `manifest.json` 的 URL，格式：

```json
{
  "version": "1.0.1",
  "url": "https://your.host/LXSourceForge.exe",
  "sha256": "…下载文件的 SHA-256…",
  "notes": "可选更新说明"
}
```

SHA-256 不匹配会拒绝替换。

- 配置文件：`%LOCALAPPDATA%\LXSourceForge\settings.ini`（updateUrl / manifestUrl / version），可直接文本编辑。
- 库缓存：`%LOCALAPPDATA%\LXSourceForge\library.json`。
- 日志与自测报告同目录。

## 七、命令行

```
LXSourceForge.exe                                   # 打开 GUI
LXSourceForge.exe --selftest [目标js] [报告路径]     # 自测：库/网络/解析/去重/合并/BOM/端点，报告默认 %LOCALAPPDATA%\LXSourceForge\selftest.txt
LXSourceForge.exe --exportlib [输出json路径]         # 导出当前库用于云端托管
LXSourceForge.exe --updatelib <url或多个url用|分隔> [日志路径]   # 命令行更新库，便于计划任务/脚本化
```

自测退出码 0 = 全部通过，1 = 有失败项。

## 八、已知限制

1. `libwinpthread-1.dll` 需外带，尚未做到纯单文件（MinGW 运行库依赖，静态链接已尝试，仍在导入表残留）。
2. 库更新与自身更新必须有可访问的 HTTPS/HTTP 托管地址；程序不内置公共库服务器，避免把别人的域名写死成单点。多源请用 `|` 挂第二、第三备源。
3. “诊断存活”只探测端点连通性，不验证真实歌曲取链结果；真实取链仍需在洛雪里跑一次。
4. 分段识别依赖 `/* ==================== 音源: … | 源文件: … ==================== */` 标记；无标记的脚本按单块导入。
5. 合并只做拼接与生成头，不重写各子源内部逻辑，也不做变量重命名防冲突。
*（内容由AI生成，仅供参考）*


---

## 点「判定」「诊断存活」没反应怎么办（v1.0.2）

**三条例判断**，先确认自己在哪一步：

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 列表里一行都没有 | 还没导入文件，旧版只往日志写一句，看着像没反应 | 先「导入文件」选 .js；v1.0.2 会明确提示到日志 |
| 列表有行但「状态」列空白 | 没点过「判定」 | 点「判定」，结果写在状态/端点/平台/备注列 + 上方详情框 |
| 点了「诊断存活」什么也没变 | 左边勾选框一个都没勾，旧版只写日志 | 勾选目标块再点；v1.0.2 会自动全选后开跑 |

结果都**不弹消息框**，只出现在三处：列表列、上方详情框、右侧日志框。

## 针对单个源文件的标准流程（以 G:\宇宙音源 v1.0.3.js 为例）

1. 双击 `LXSourceForge.exe`，`libwinpthread-1.dll` 必须同目录。
2. 点「导入文件」→ 选 `宇宙音源 v1.0.3.js`。列表出现 1 行：名称「宇宙音源」、版本 1.0.3、体积 20.0 KB、端点 27、平台 wy/tx/kw/kg/mg。
3. 点「判定」：状态列出现「含更新检查 / 含上报 / 高危 / 停用」等标记，详情框展开指纹、端点清单。单文件源没有分段标记，「系统段 0 段」属正常。
4. 点「诊断存活」（未勾选会自动全选）：存活列给出可达状态。该源抽样端点为 `music.163.com` 200、约 60–130ms。
5. 需要完整跑一遍：点「一键处理」＝判定 → 去重 → 诊断存活。
6. 要产出可导入洛雪的源：点「合并输出」，生成带生成头 + UTF-8 BOM 的合并 .js（该源输出约 20.3 KB），到洛雪「自定义源」里导入。

**省事写法**：直接把 .js 拖到 exe 图标上，或命令行 `LXSourceForge.exe "G:\宇宙音源 v1.0.3.js"`，启动后自动导入并判定；也可传目录，自动收目录内所有 .js。

## v1.0.2 变更

- 未导入时点判定/诊断，日志给出明确提示，不再静默。
- 诊断存活在未勾选时自动全选，并提示「已自动全选」。
- 判定完成后自动选中第 1 块、滚动到顶部、展开详情。
- 新增「一键处理」按钮（判定 + 去重 + 诊断）。
- 自测对单文件源不再误报「识别系统段 0 段」。
- 支持启动参数/拖放自动导入；版本号 1.0.2。
