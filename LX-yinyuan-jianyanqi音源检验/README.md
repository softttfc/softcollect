# LXSourceForge · 洛雪音源工坊

洛雪音乐（LX Music）自定义音源的**搜集、判定、去重、合并**工具。目标是让「找源、验源、拼源」这套原本靠人肉做的事，由工具一次跑完。

当前版本：**v1.1.0**（2026-12-28）

## 它解决什么问题

网上能搜到几十上百个「洛雪音源」脚本，但：

- 绝大部分只是同一批 API 的外壳，装一堆进去并不会变强，只会拖慢歌单解析；
- 有些带自更新检查、IP 上报、甚至 `child_process` 执行关机命令的危险逻辑；
- 有些标着 FLAC/320k，实际返回的是几秒钟试听片段或 HTML 占位；
- MusicFree、澜音等插件的格式和洛雪不兼容，混进来只会报错。

本工具把这些判断做成流水线：**抓 → 判 → 测 → 去重 → 合并**。

## 目录结构

```
LXSourceForge/                    发布包（直接可用）
  LXSourceForge.exe               主程序 v1.1.0
  libwinpthread-1.dll             运行库（必须同目录）
  library.json                    内置库：音源块、端点、判定规则、搜集仓库清单
  manifest.json                   自身更新清单（version / url / sha256）
  merged-source-v1.6.x-lite.js    各版本合并音源产物
src/                               C++ 源码（MinGW-w64 + Win32/WinHTTP，无第三方依赖）
  lsf_core.h                      公共类型与接口
  lsf_json.h                      极简 JSON 解析
  lsf_logic.cpp                   文档解析、静态判定、块去重、合并、库与诊断
  lsf_discover.cpp                联网搜集、后端去重、深度实测调度
  lsf_util.cpp                    UTF-8/宽字符、SHA-256、WinHTTP 封装、日志
  lsf_ui.cpp                      Win32 界面与命令行入口
docs/                             使用说明、托管流程与实测报告
scripts/                          批量实测（tester.js）、多曲复测、合并生成、GitHub 上传
sources/                          历史版本合并源归档（v1.5.0 ~ v1.6.3）
```

## 快速开始

1. 运行 `LXSourceForge.exe`（需与 `libwinpthread-1.dll` 同目录）。
2. 点「联网搜集」：按 `library.json` 里的仓库清单去 GitHub 抓音源脚本，自动判定 + 后端去重。
3. 点「深度实测」：用真实歌曲 ID 取链，验证每个源每档是否真能出歌（需本机 Node.js）。
4. 看一眼列表里勾选状态，点「合并输出」得到合并源。
5. 把合并源导入洛雪音乐（设置 → 自定义源 → 导入）。

也可以先「导入文件 / 导入目录」用自己的音源，再走同样的判定与合并流程。

## 判定规则（固化在工具内）

**抓取阶段**

- 整仓排除 `musicfree` / `cerumusic` 类仓库（非洛雪格式）
- 路径排除 `node_modules`、`.min.js`、`.map`、`/dist/`、`/build/`、`/test`、`/docs/`、`/example`、`.plugin.js`
- 单文件 1.5KB ~ 900KB，路径层级 > 4 跳过
- 下载后必须含 `lx.on(` / `lx.send(` / `EVENT_NAMES` / `globalThis.lx`，否则归档到 `_rejected\`
- 跨仓库同名去重 + 内容 SHA-256 去重

**静态判定**

- 危险：`child_process`、`execSync`、`spawnSync`、`shutdown /s`、`shutdown.exe`、`reg add`、`taskkill`
- 更新检查：`updateAlert`、`api/releases`、`check_update`、`updateUrl`、`checkUpdate`
- 上报探针：`report_url`、`report.php`、`ipinfo.io`、`ipify`、`client_ip`、`deviceFp`、`count.php`

**后端去重**

按脚本里出现的主机集合（剔除 github/jsdelivr/unpkg 等前端域名）计算重合度，≥70% 判定为同一后端的多个外壳，只保留实测更能打的那个。

**深度实测**（`scripts/tester.js`）

真实歌曲 ID 取链 → Range 读 `Content-Range` 总长 → 前 4 字节音频魔数 → 码率门禁（FLAC ≥ 500kbps、320K ≥ 180kbps）。`Content-Type`、文件名、`quality=flac` 一律不作数。

## 命令行

```bat
LXSourceForge.exe --fetch "D:\src-cache" "D:\fetch-report.txt"
LXSourceForge.exe --dedup "D:\src-cache" "D:\dedup-report.txt"
LXSourceForge.exe --deep  "D:\src-cache" "D:\deep-results.jsonl"
LXSourceForge.exe --selftest "" "D:\selftest.txt"
LXSourceForge.exe --updatelib
LXSourceForge.exe --exportlib "D:\library.json"
```

## GitHub API 限额

匿名 60 次/小时，带 token 5000 次/小时。工具自动依次读取 `GITHUB_TOKEN` / `GH_TOKEN` 环境变量，或 Windows 凭据管理器里的 `git:https://<user>@github.com`。

## 自行编译

MinGW-w64 g++，无外部依赖：

```bat
g++ -std=c++17 -O2 -municode -mwindows -static -static-libgcc -static-libstdc++ ^
    src\lsf_util.cpp src\lsf_logic.cpp src\lsf_discover.cpp src\lsf_ui.cpp ^
    -o LXSourceForge.exe ^
    -lwinhttp -lcomctl32 -lole32 -loleaut32 -luuid -lshell32 -lshlwapi -lgdi32 -luser32 -ladvapi32
```

注意：该工具链缺 `pthread.h`，源码用 Win32 线程 + `<atomic>`，不要引入 `std::thread`。

## 版本记录

- **v1.1.0**（2026-12-28）新增联网搜集（31 个 GitHub 仓库清单，自动筛源下载）、后端去重、深度实测；库文件新增 `discover` 段；新增 `--fetch` / `--dedup` / `--deep` 命令行。
- **v1.0.3**（2026-12-28）修复「点了没反应」、单文件源自测误报；补齐拖放导入与启动参数导入。
- **v1.0.2** 库/自身联网更新、诊断存活。
- **v1.0.0** 导入、判定、去重、合并基础流程。

## 免责

本项目只做本地音源脚本的静态分析与合并整理，不提供任何音乐内容。音源脚本版权归各自作者所有，合并产物仅供个人学习研究使用。
