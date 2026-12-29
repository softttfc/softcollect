---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: 67425aee6b41b6be2f991b4754092804_a8fe23fd027011f29b6352540072b1e8
    ReservedCode1: ns2i/yQjxt9Re/I/QOlD7XVNjgvJMP8yqIUQWyCF7fbhFCUfx2wTVzw4ZLGqX697K1CnPGKKOpFlaannCEJMQqU0rC53LvTBCYchaDZsMlvzqX3p95d534TStSTjtaaIzk1mb+y9Z/kPw2pCcdhp2n/SI1otanhx+L1ErnrkGbMQu4vex3/fexemoog=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: 67425aee6b41b6be2f991b4754092804_a8fe23fd027011f29b6352540072b1e8
    ReservedCode2: ns2i/yQjxt9Re/I/QOlD7XVNjgvJMP8yqIUQWyCF7fbhFCUfx2wTVzw4ZLGqX697K1CnPGKKOpFlaannCEJMQqU0rC53LvTBCYchaDZsMlvzqX3p95d534TStSTjtaaIzk1mb+y9Z/kPw2pCcdhp2n/SI1otanhx+L1ErnrkGbMQu4vex3/fexemoog=
---

# 用 GitHub 托管 LXSourceForge 的库与自身更新

目标：把 `library.json`（判定口径库）和 `exe`（自身更新）放到 GitHub，让 exe 每次启动/点按钮就能拉最新版，不用重编译。

## 一、前置条件

- 仓库必须是 **Public**。raw 地址不支持匿名读私有库，程序也不会带 token，私有库会一律 404。
- 记下三件事：**用户名**、**仓库名**、**默认分支名**（`main` 或 `master`，以仓库首页显示为准）。

## 二、目录规划（建议）

```
你的仓库/
├─ lx/
│  ├─ library.json      ← 判定库（决定判定口径）
│  ├─ manifest.json     ← 自身更新描述
│  └─ LXSourceForge.exe ← 可选：放 exe 供自身更新
└─ README.md
```

## 三、上传

网页上传（最简单）：GitHub 仓库页 → Add file → Upload files → 拖入文件 → Commit。

命令行上传：

```powershell
cd D:\你的本地目录
git clone https://github.com/<用户名>/<仓库>.git lxrepo
# 把 library.json / manifest.json / exe 拷进 lxrepo\lx\
copy "C:\Users\Tech\AppData\Roaming\Tencent\Marvis\User\oAN1i2UKyn5hGGKP5rc_ykhowmRs\workspace\conv_befff829837e4ae9ac2736b5505fad7a\output\LXSourceForge-library.json" lxrepo\lx\library.json
copy "C:\Users\Tech\AppData\Roaming\Tencent\Marvis\User\oAN1i2UKyn5hGGKP5rc_ykhowmRs\workspace\conv_befff829837e4ae9ac2736b5505fad7a\output\LXSourceForge-manifest.json" lxrepo\lx\manifest.json
copy "C:\Users\Tech\AppData\Roaming\Tencent\Marvis\User\oAN1i2UKyn5hGGKP5rc_ykhowmRs\workspace\conv_befff829837e4ae9ac2736b5505fad7a\output\LXSourceForge.exe" lxrepo\lx\
cd lxrepo
git add .
git commit -m "update lx library"
git push
```

## 四、raw 地址格式

```
https://raw.githubusercontent.com/<用户名>/<仓库>/<分支>/<路径>
```

按上面的目录，就是：

- 库：`https://raw.githubusercontent.com/<用户名>/<仓库>/main/lx/library.json`
- 清单：`https://raw.githubusercontent.com/<用户名>/<仓库>/main/lx/manifest.json`
- exe：`https://raw.githubusercontent.com/<用户名>/<仓库>/main/lx/LXSourceForge.exe`

注意 `raw.githubusercontent.com` 是独立域名，和 `github.com/.../raw/...` 是同一份内容但更稳定直出。文件在仓库根目录时路径就省掉 `lx/`。

本地先验证（PowerShell）：

```powershell
Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/<用户名>/<仓库>/main/lx/library.json" | Select-Object StatusCode
```

## 五、填进程序

1. **库更新**：LXSourceForge → 设置 → 库更新地址，粘贴库 URL。
2. **自身更新**：设置 → 自身更新地址，粘贴 manifest URL。
3. 保存后点「更新库」/「检查更新」验证。

**多源写法**：两个地址栏都支持用 `|` 分隔多个 URL，按顺序尝试，第一个成功即用，失败的会写日志。例如：

```
https://raw.githubusercontent.com/me/lx/main/lx/library.json|https://cdn.jsdelivr.net/gh/me/lx@main/lx/library.json
```

这正好对上你“不能单点”的要求：GitHub raw 打不开时自动换 jsDelivr。

## 六、镜像方案（可选）

jsDelivr 语法：`https://cdn.jsdelivr.net/gh/<用户名>/<仓库>@<分支或标签>/<路径>`

- 优点：`gcore.jsdelivr.net`、`fastly.jsdelivr.net` 在国内多数线路比 raw 快。
- 缺点：`@main` 有约 12 小时缓存，刚 push 完拉到的可能还是旧文件。要即时刷新就用标签或提交哈希：`@v3` / `@a1b2c3d`。
- 国内可达性：据 GreatFire 对 `cdn.jsdelivr.net` 的测量，该域名整体为“部分被屏蔽”（已测 137 个 URL 中 12 个被屏蔽、29 个间歇受扰、92 个可正常访问），不能当作稳定保证。所以建议 raw 当主、jsDelivr 当备，别反过来。

替代镜像（任选其一，同样用 `|` 挂到第二位）：`ghproxy` 类反代服务、Cloudflare Workers 自建反代、你自己的对象存储。第三方反代有掉线风险，别当唯一源。

## 七、更新流程（日常只做这些）

1. 改了判定规则 → 改 `library.json` 的 `libraryVersion`（如 `2026.12.29.1`）→ push → exe 点「更新库」。
2. 出了新 exe → 上传 → 用 PowerShell 算哈希 → 写进 `manifest.json` 的 `sha256` 并改 `version` → push → exe 点「检查更新」。
3. exe 校验 SHA-256 不通过会直接放弃替换，不会把坏文件装上去。

算哈希：

```powershell
(Get-FileHash .\LXSourceForge.exe -Algorithm SHA256).Hash.ToLower()
```

## 八、常见坑

| 现象 | 原因 |
| --- | --- |
| 404 | 仓库是 Private；分支名写错；路径大小写不符（raw 大小写敏感） |
| 200 但提示 JSON 解析失败 | 打开了 GitHub 网页地址而不是 raw 地址；或文件里混进了 HTML 错误页 |
| 拉到的还是旧库 | jsDelivr `@main` 缓存；改用 tag 或提交哈希 |
| 自身更新提示 SHA 不符 | manifest 里的 sha256 是上一个版本 exe 的，重新算 |
| 私库想用 | 必须改 Public，或换对象存储签名 URL（程序不带认证头，做不到私库匿名拉取） |
*（内容由AI生成，仅供参考）*
