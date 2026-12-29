# -*- coding: utf-8 -*-
import json, ssl, re, os, urllib.request
CTX=ssl.create_default_context(); CTX.check_hostname=False; CTX.verify_mode=ssl.CERT_NONE
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120"
TMP=r"C:\Users\Tech\AppData\Roaming\Tencent\Marvis\User\oAN1i2UKyn5hGGKP5rc_ykhowmRs\workspace\conv_befff829837e4ae9ac2736b5505fad7a\temp"

def get(u, timeout=20, raw=False):
    req=urllib.request.Request(u, headers={"User-Agent":UA,"Accept":"*/*"})
    with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
        b=r.read()
    return b if raw else b.decode("utf-8","replace")

# ---------- 1. lx-cloud.js 结构 ----------
s=open(os.path.join(TMP,"src","lxcloud.js"),encoding="utf-8",errors="replace").read()
print("=== lx-cloud.js 结构 ===", len(s), "字符")
for m in re.finditer(r'(?:name|title|version|SCRIPT_VERSION|成员|MEMBER)\s*[:=]\s*[\'"`]([^\'"`]{2,60})[\'"`]', s):
    print("  ", m.group(0)[:90])
urls=set(re.findall(r'(https?://[a-zA-Z0-9._\-]+)', s))
print("  域名数:", len(urls))
print("  域名:", sorted(urls)[:40])

# ---------- 2. pdone health-status ----------
print("\n=== pdone/lx-music-source health-status ===")
for br in ["health-status","main"]:
    try:
        items=json.loads(get(f"https://api.github.com/repos/pdone/lx-music-source/contents/?ref={br}"))
        print(f"[{br}]", [i["name"] for i in items][:25])
    except Exception as e:
        print(f"[{br}] ERR", str(e)[:70])

# ---------- 3. GitHub 搜索最近活跃音源仓库 ----------
print("\n=== GitHub 最近更新的 lx 音源仓库 ===")
for q in ["lx-music+source", "洛雪+音源", "lx+music+flac+url"]:
    try:
        d=json.loads(get(f"https://api.github.com/search/repositories?q={q}&sort=updated&order=desc&per_page=12"))
        for it in d.get("items",[]):
            print(f"  {it['updated_at'][:10]} {it['full_name']:<42} ★{it['stargazers_count']}")
    except Exception as e:
        print("  ERR", str(e)[:70])
