#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""音源自动发布：读取 merged-source-latest.js，重算 sha256，更新 merged-source.json 并发布 Release。

由 .github/workflows/sync-merged-source.yml 在 latest 文件变更后调用；
也可本地手动执行（需 GH_TOKEN 具备 repo 权限）。
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LSF = os.path.join(ROOT, "LXSourceForge")
LATEST = os.path.join(LSF, "merged-source-latest.js")
MANIFEST = os.path.join(LSF, "merged-source.json")
REPO = os.environ.get("GITHUB_REPOSITORY", "pojianhuaidao/LX-yinyuan-jianyanqi")
TZ = timezone(timedelta(hours=8))


def read_version(raw: bytes) -> str:
    text = raw.decode("utf-8-sig", errors="replace")
    m = re.search(r"@version\s+([0-9][0-9A-Za-z.\-]*)", text)
    if not m:
        raise SystemExit("merged-source-latest.js 中找不到 @version")
    return m.group(1)


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def run(cmd, **kw):
    print("+", " ".join(cmd), flush=True)
    return subprocess.run(cmd, check=False, **kw)


def main() -> int:
    if not os.path.isfile(LATEST):
        raise SystemExit("缺少 LXSourceForge/merged-source-latest.js")

    raw = open(LATEST, "rb").read()
    if raw[:3] == b"\xef\xbb\xbf":
        raise SystemExit("latest 文件带 BOM，洛雪侧会解析失败")
    version = read_version(raw)
    digest = sha256_of(LATEST)
    size = len(raw)
    tag = "v" + version

    # 版本化副本
    versioned_name = "merged-source-%s.js" % tag
    versioned_path = os.path.join(LSF, versioned_name)
    if not os.path.isfile(versioned_path) or sha256_of(versioned_path) != digest:
        shutil.copyfile(LATEST, versioned_path)
        print("生成版本化副本:", versioned_name, flush=True)

    # 更新清单（保留既有字段，仅刷新动态字段）
    manifest = {}
    if os.path.isfile(MANIFEST):
        manifest = json.load(open(MANIFEST, encoding="utf-8"))
    manifest.setdefault("schema", 1)
    manifest.setdefault("name", "聚合音源（LXSourceForge 合并版）")
    manifest["version"] = version
    manifest["file"] = "merged-source-latest.js"
    manifest["updatedAt"] = datetime.now(TZ).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    manifest["sha256"] = digest
    manifest["size"] = size
    manifest["url"] = (
        "https://raw.githubusercontent.com/%s/main/LXSourceForge/merged-source-latest.js"
        "|https://cdn.jsdelivr.net/gh/%s@main/LXSourceForge/merged-source-latest.js" % (REPO, REPO)
    )
    manifest["versionedUrl"] = (
        "https://raw.githubusercontent.com/%s/main/LXSourceForge/%s" % (REPO, versioned_name)
    )
    manifest["releaseUrl"] = (
        "https://github.com/%s/releases/download/%s/%s" % (REPO, tag, versioned_name)
    )
    with open(MANIFEST, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print("清单已更新:", manifest["version"], digest, size, flush=True)

    # 提交清单与版本化副本（[skip ci] 防循环）
    run(["git", "config", "user.name", "github-actions[bot]"])
    run(["git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"])
    run(["git", "add", "-A", "LXSourceForge"])
    diff = subprocess.run(["git", "diff", "--cached", "--quiet"], capture_output=True)
    if diff.returncode != 0:
        run(["git", "commit", "-m", "release: 音源 v%s 自动同步清单 [skip ci]" % version])
        run(["git", "push"])
    else:
        print("清单无变化，跳过提交", flush=True)

    # 发布 Release
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if not token:
        print("未提供 GH_TOKEN，跳过 Release", flush=True)
        return 0

    view = subprocess.run(
        ["gh", "release", "view", tag, "--repo", REPO],
        capture_output=True, text=True, env=dict(os.environ, GH_TOKEN=token),
    )
    if view.returncode != 0:
        run([
            "gh", "release", "create", tag,
            "--repo", REPO,
            "--title", "聚合音源 %s" % version,
            "--notes", "聚合音源 %s：%s" % (version, manifest.get("notes", "")),
        ], env=dict(os.environ, GH_TOKEN=token))
    run([
        "gh", "release", "upload", tag,
        versioned_path, MANIFEST,
        "--repo", REPO, "--clobber",
    ], env=dict(os.environ, GH_TOKEN=token))
    print("Release 已就绪:", tag, flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())