# LXSourceForge v1.1.0 — 联网搜集 / 后端去重 / 深度实测

> 目标：把「找源、判源、合并、去重」从人工手做变成工具自己做。

## 一、新增能力

| 能力 | 入口 | 说明 |
| --- | --- | --- |
| 联网搜集 | 工具栏「联网搜集」 | 按库里的仓库清单，逐个拉 GitHub 文件树，筛出音源脚本并下载到 `exe\cache\remote\`，完成后自动载入列表并跑判定 + 后端去重 |
| 深度实测 | 工具栏「深度实测」 | 调本机 node 跑 `scripts\tester.js`，用真实歌曲 ID 取链，按 Range 总长 + 音频魔数 + 码率门禁判每个源每档是否真能出歌；无 OK 档的源自动取消勾选 |
| 后端去重 | 「联网搜集」后自动执行，「去重」按钮亦可 | 按"后端主机集合"判断两个脚本是否只是同一批 API 的外壳，重合 ≥70% 视为同一后端，只保留更能打的那个 |

原有「导入 / 判定 / 诊断存活 / 一键处理 / 合并输出 / 更新库」不变。

## 二、内置的筛选规则（原为人工判断，现固化进工具）

**下载前（仓库/路径级）**

- 整仓排除：仓库名含 `musicfree` / `cerumusic` / `music-free`（MusicFree、澜音插件库，不是洛雪音源）
- 路径排除：`node_modules`、`.min.js`、`.map`、`/dist/`、`/build/`、`/test`、`/docs/`、`/example`、`/demo`、`package*`、`webpack*`、`.plugin.js`
- 体积门限：单文件 1.5KB ~ `discover.maxKB`（默认 900KB）
- 路径层级 > 4 层视为构建产物，跳过
- 优先序：路径含 `source`/`音源`/`yinyuan` > `plugin`/`userapi`/`custom`，同分取路径短的

**下载后（内容级）**

- 必须是洛雪音源：内容需出现 `lx.on(` / `lx.send(` / `EVENT_NAMES` / `globalThis.lx` 之一；不满足 → 归档到 `_rejected\`（不直接删，可复查）
- 跨仓库同名去重（如"野花音源"出现在 3 个仓库只留 1 个）
- 内容级 SHA-256 去重（不同文件名但内容完全一致只留 1 个）

**判定 / 去重（沿用并强化）**

- 危险特征：`child_process`、`execSync`、`spawnSync`、`shutdown /s`、`shutdown.exe`、`reg add`、`taskkill`
- 更新检查残留：`updateAlert`、`api/releases`、`check_update`、`updateUrl`、`checkUpdate`
- 上报/探针残留：`report_url`、`report.php`、`ipinfo.io`、`ipify`、`client_ip`、`deviceFp`、`count.php`
- 后端去重时忽略前端域名：`github.com`、`raw.githubusercontent.com`、`jsdelivr.net`、`unpkg.com`、`gitee.com`、`lxmusic.cn` 等

## 三、库文件新增 `discover` 段

```json
"discover": {
  "maxFiles": 40,
  "maxPerRepo": 6,
  "maxKB": 900,
  "repos": [
    "pdone/lx-music-source@main",
    "Huibq/keep-alive@master",
    "guoyue2010/lxmusic-@main"
  ]
}
```

- `repos` 写法：`owner/repo@branch`，省略 `@branch` 时默认 `main`，main 拉不到会自动回落 main。
- 内置库带 12 个仓库兜底；远程 `library.json` 带 30 个，点「更新库」即可同步。
- 旧缓存库没有 `discover` 段时，启动会自动用内置清单补全。

## 四、GitHub API 限额

- 匿名：60 次/小时（30 个仓库 × 1 次文件树 + 下载走 CDN，基本能跑完一轮；跑第二轮要等配额）
- 带 token：5000 次/小时。工具按以下顺序自动取：
  1. 环境变量 `GITHUB_TOKEN` / `GH_TOKEN`
  2. Windows 凭据管理器中的 `git:https://pojianhuaidao@github.com`、`github.com`、`git:https://github.com`
- 未取到 token 时仍可运行，触发限速会明确提示 `API 限速（403）：请在设置 GitHub token 后重试`

## 五、命令行模式（可脚本化 / 无人值守）

```bat
:: 联网搜集到指定目录，输出统计报告
LXSourceForge.exe --fetch "D:\src-cache" "D:\fetch-report.txt"

:: 后端去重，输出保留清单与剔除原因
LXSourceForge.exe --dedup "D:\src-cache" "D:\dedup-report.txt"

:: 深度实测（需 node + scripts\tester.js）
LXSourceForge.exe --deep "D:\src-cache" "D:\deep-results.jsonl"

:: 老参数保留
LXSourceForge.exe --selftest "" "D:\selftest.txt"
LXSourceForge.exe --updatelib
LXSourceForge.exe --exportlib "D:\library.json"
```

## 六、2026-12-28 实测记录

**联网搜集**（30 仓库清单，单次上限 40 文件）

```
仓库 23/30，候选 296，已下载 40，跳过 27，失败 6   耗时约 100 秒
```

失败 6 个为仓库不存在 / 默认分支名不符；跳过 27 为中转仓库（MusicFree 类）、同名、内容重复、非洛雪格式。

**后端去重**（对上述 40 个源）

```
输入 40 个源，后端去重后保留 31 个
```

典型剔除：星海音源 4 个版本后端完全重合只留 1；fish-music 两个仓库同源；"椰子音源·春·清明"与"拾光音源·春·谷雨"共用同一批 API。

**深度实测**（40 源 × 8 档，基准曲《晴天》）

```
有至少 1 档 OK 的源：6 / 40
分档 OK 源数：kw/flac 3、kw/320k 3、wy/flac 1、tx/flac 1、tx/320k 1、kg/flac 1、kg/320k 1
最佳：拾光音源·春·谷雨（5/8 档），全豆要聚合 V4.1（2/8 档）
```

判定分布：`FAIL 205`、`NOLEN 20`、`NOT_AUDIO 14`、`HTTP404 6`、`HTTP410 3`、`HTTP403 2`、`SHORT 3`、`OK 11`。

`FAIL` 占比高说明大量音源在"取链"阶段就没拿到 URL（后端下线或需要特定参数），不是网络层问题——这类源合并进去也只会拖慢洛雪的歌单解析。因此工具以"实测无 OK 档即自动取消勾选"处理。

## 七、已知边界

- 深度实测依赖本机 Node.js 与 `scripts\tester.js`；找不到时只做静态判定 + URL 可达诊断，并在日志明示，不假装测过。
- 单个源的处理函数若抛异常，`tester.js` 已做隔离并记 `FAIL`，不会中断整批。
- 大体积源（>900KB，如 fish 268KB 以外的打包版）会被体积门限挡掉，需要时调大 `discover.maxKB`。
