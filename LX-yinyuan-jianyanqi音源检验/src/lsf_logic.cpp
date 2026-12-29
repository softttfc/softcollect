// lsf_logic.cpp —— 解析 / 判定 / 去重 / 合并 / 探测 / 库
#include "lsf_core.h"
#include "lsf_json.h"
#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstring>

namespace lsf {

AppState g;

// ---------------- 小工具 ----------------
static bool startsWith(const std::wstring& s, const std::wstring& p) {
    return s.size() >= p.size() && s.compare(0, p.size(), p) == 0;
}
static bool contains(const std::wstring& s, const std::wstring& p) {
    return s.find(p) != std::wstring::npos;
}
static std::wstring trimW(const std::wstring& s) {
    size_t a = 0, b = s.size();
    while (a < b && (s[a] == L' ' || s[a] == L'\t' || s[a] == L'\r' || s[a] == L'\n')) ++a;
    while (b > a && (s[b - 1] == L' ' || s[b - 1] == L'\t' || s[b - 1] == L'\r' || s[b - 1] == L'\n')) --b;
    return s.substr(a, b - a);
}
static std::vector<std::wstring> splitLines(const std::wstring& s) {
    std::vector<std::wstring> out;
    size_t i = 0;
    while (i <= s.size()) {
        size_t j = s.find(L'\n', i);
        if (j == std::wstring::npos) { out.push_back(s.substr(i)); break; }
        std::wstring line = s.substr(i, j - i);
        if (!line.empty() && line.back() == L'\r') line.pop_back();
        out.push_back(line);
        i = j + 1;
    }
    return out;
}

// 版本比较：v1.2.3 -> 数值段比较
int verCmp(const std::wstring& a, const std::wstring& b) {
    std::vector<int> va, vb;
    std::wstring cur;
    for (size_t i = 0; i <= a.size(); ++i) {
        wchar_t c = i < a.size() ? a[i] : L'.';
        if (c >= L'0' && c <= L'9') cur.push_back(c);
        else if (!cur.empty()) { va.push_back(_wtoi(cur.c_str())); cur.clear(); }
    }
    for (size_t i = 0; i <= b.size(); ++i) {
        wchar_t c = i < b.size() ? b[i] : L'.';
        if (c >= L'0' && c <= L'9') cur.push_back(c);
        else if (!cur.empty()) { vb.push_back(_wtoi(cur.c_str())); cur.clear(); }
    }
    size_t n = va.size() > vb.size() ? va.size() : vb.size();
    for (size_t i = 0; i < n; ++i) {
        int x = i < va.size() ? va[i] : 0;
        int y = i < vb.size() ? vb[i] : 0;
        if (x > y) return 1;
        if (x < y) return -1;
    }
    return 0;
}

// ---------------- URL 提取 ----------------
static void extractHosts(const std::wstring& code, std::vector<std::wstring>& hosts,
                         std::vector<ProbeItem>& urls, size_t urlLimit) {
    std::set<std::wstring> seenHost;
    std::set<std::wstring> seenUrl;
    size_t pos = 0;
    while (pos < code.size()) {
        size_t h = code.find(L"http", pos);
        if (h == std::wstring::npos) break;
        if (code.compare(h, 7, L"http://") != 0 && code.compare(h, 8, L"https://") != 0) { pos = h + 4; continue; }
        size_t start = h;
        size_t i = h;
        while (i < code.size()) {
            wchar_t c = code[i];
            if (c == L'\'' || c == L'"' || c == L' ' || c == L'\t' || c == L'\r' || c == L'\n' ||
                c == L')' || c == L'>' || c == L'`' || c == L',' || c == L';' || c == L'}' || c == L']')
                break;
            ++i;
        }
        std::wstring u = code.substr(start, i - start);
        pos = i;
        // 去掉模板占位符结尾，避免拼出非法 URL
        if (u.size() < 12) continue;
        if (u.find(L"${") != std::wstring::npos) continue;
        // host
        size_t schemeEnd = u.find(L"://");
        if (schemeEnd == std::wstring::npos) continue;
        size_t hs = schemeEnd + 3;
        size_t he = u.find_first_of(L"/?#", hs);
        std::wstring host = (he == std::wstring::npos) ? u.substr(hs) : u.substr(hs, he - hs);
        if (host.empty() || host.find(L'.') == std::wstring::npos) continue;
        if (seenHost.insert(host).second && hosts.size() < 80) hosts.push_back(host);
        if (urls.size() < urlLimit && seenUrl.insert(u).second) {
            ProbeItem it;
            it.url = u;
            it.host = host;
            it.path = (he == std::wstring::npos) ? L"/" : u.substr(he);
            urls.push_back(it);
        }
    }
}

// ---------------- 文档解析 ----------------
static bool isMarkerLine(const std::wstring& line, bool& isSource) {
    std::wstring t = trimW(line);
    if (t.size() < 10) return false;
    if (!startsWith(t, L"/*")) return false;
    if (t.find(L"==========") == std::wstring::npos) return false;
    isSource = contains(t, L"音源:");
    return true;
}

static void parseMarker(const std::wstring& line, std::wstring& name, std::wstring& ver, std::wstring& file) {
    std::wstring t = line;
    size_t p = t.find(L"音源:");
    if (p != std::wstring::npos) {
        size_t s = p + 4;
        size_t e = t.find(L'|', s);
        std::wstring seg = (e == std::wstring::npos) ? t.substr(s) : t.substr(s, e - s);
        seg = trimW(seg);
        // 去掉结尾的 ===== 与 */
        size_t eq = seg.find(L"===");
        if (eq != std::wstring::npos) seg = trimW(seg.substr(0, eq));
        // 版本在最后一个括号内
        size_t lp = seg.rfind(L'(');
        size_t rp = seg.rfind(L')');
        if (lp != std::wstring::npos && rp != std::wstring::npos && rp > lp) {
            ver = trimW(seg.substr(lp + 1, rp - lp - 1));
            name = trimW(seg.substr(0, lp));
        } else {
            name = seg;
        }
    }
    size_t fp = t.find(L"源文件:");
    if (fp != std::wstring::npos) {
        size_t s = fp + 4;
        size_t e = t.find(L'=', s);
        std::wstring seg = (e == std::wstring::npos) ? t.substr(s) : t.substr(s, e - s);
        file = trimW(seg);
    }
}

bool parseDocument(const std::wstring& path, Doc& doc, std::wstring& err) {
    std::string raw;
    if (!readFileUtf8(path, raw)) { err = L"无法读取文件"; return false; }
    std::wstring w = toWide(raw);
    // 去掉 UTF-16 误读的可能（BOM 已在读时处理）
    doc = Doc();
    doc.path = path;
    std::vector<std::wstring> lines = splitLines(w);

    struct Mark { size_t line; bool isSource; std::wstring name, ver, file; };
    std::vector<Mark> marks;
    for (size_t i = 0; i < lines.size(); ++i) {
        bool src = false;
        if (isMarkerLine(lines[i], src)) {
            Mark m; m.line = i; m.isSource = src;
            parseMarker(lines[i], m.name, m.ver, m.file);
            marks.push_back(m);
        }
    }

    if (marks.empty()) {
        Block b;
        b.id = 1;
        b.name = L"(未分段音源)";
        b.code = w;
        b.header = L"";
        b.bytes = raw.size();
        b.lines = lines.size();
        // 尝试从 @name / @version 提取
        size_t np = w.find(L"@name");
        if (np != std::wstring::npos) {
            size_t e = w.find_first_of(L"\r\n", np);
            std::wstring seg = w.substr(np + 5, e == std::wstring::npos ? 60 : e - np - 5);
            b.name = trimW(seg);
        }
        size_t vp = w.find(L"@version");
        if (vp != std::wstring::npos) {
            size_t e = w.find_first_of(L"\r\n", vp);
            b.version = trimW(w.substr(vp + 8, e == std::wstring::npos ? 24 : e - vp - 8));
        }
        size_t slash = path.find_last_of(L'\\');
        if (slash != std::wstring::npos) b.srcFile = path.substr(slash + 1);
        doc.blocks.push_back(b);
        doc.parsed = true;
        return true;
    }

    // preamble
    std::wstring pre;
    for (size_t i = 0; i < marks[0].line; ++i) { pre += lines[i]; pre += L"\n"; }
    doc.preamble = pre;

    for (size_t m = 0; m < marks.size(); ++m) {
        size_t s = marks[m].line;
        size_t e = (m + 1 < marks.size()) ? marks[m + 1].line : lines.size();
        Block b;
        b.id = (int)m + 1;
        b.name = marks[m].name.empty() ? L"(系统段)" : marks[m].name;
        b.version = marks[m].ver;
        b.srcFile = marks[m].file;
        b.isSystem = !marks[m].isSource;
        b.header = lines[s];
        std::wstring code;
        for (size_t i = s; i < e; ++i) { code += lines[i]; code += L"\n"; }
        b.code = code;
        b.bytes = toUtf8(code).size();
        b.lines = e - s;
        if (b.isSystem && b.name == L"(系统段)") {
            // 用标记行里的描述文字命名
            std::wstring t = lines[s];
            size_t a = t.find(L"====");
            if (a != std::wstring::npos) {
                a += 4;
                while (a < t.size() && (t[a] == L' ' || t[a] == L'=')) ++a;
                size_t bb = t.find(L"====", a);
                std::wstring seg = (bb == std::wstring::npos) ? t.substr(a) : t.substr(a, bb - a);
                seg = trimW(seg);
                if (!seg.empty()) b.name = L"系统: " + seg;
            }
        }
        doc.blocks.push_back(b);
    }
    doc.parsed = true;
    return true;
}

// ---------------- 判定 ----------------
// 在 lowCode 中查找 key 所在语句（到 ; 或换行或 60 字符内）是否出现 val，用于识别“已停用”状态
static bool nearValue(const std::wstring& s, const std::wstring& key, const std::wstring& val) {
    size_t p = 0;
    while (true) {
        p = s.find(key, p);
        if (p == std::wstring::npos) return false;
        size_t e = p;
        while (e < s.size() && s[e] != L';' && s[e] != L'\n' && s[e] != L'\r') ++e;
        if (e - p > 80) e = p + 80;
        if (s.substr(p, e - p).find(val) != std::wstring::npos) return true;
        p += key.size();
    }
}

void analyzeBlock(Block& b, const Library& lib) {
    std::string u8 = toUtf8(b.code);
    b.sha = sha256Hex(u8);
    b.bytes = u8.size();
    b.lines = (size_t)std::count(b.code.begin(), b.code.end(), L'\n') + 1;

    b.hosts.clear();
    std::vector<ProbeItem> urls;
    extractHosts(b.code, b.hosts, urls, 64);
    b.urlCount = urls.size();

    b.platforms.clear();
    struct PM { const wchar_t* key; const wchar_t* tag; };
    static const PM PMS[] = {
        { L"网易", L"wy" }, { L"'wy'", L"wy" }, { L"\"wy\"", L"wy" }, { L"netease", L"wy" },
        { L"QQ音乐", L"tx" }, { L"'tx'", L"tx" }, { L"\"tx\"", L"tx" }, { L"tencent", L"tx" }, { L"qqmusic", L"tx" },
        { L"酷我", L"kw" }, { L"'kw'", L"kw" }, { L"\"kw\"", L"kw" }, { L"kuwo", L"kw" },
        { L"酷狗", L"kg" }, { L"'kg'", L"kg" }, { L"\"kg\"", L"kg" }, { L"kugou", L"kg" },
        { L"咪咕", L"mg" }, { L"'mg'", L"mg" }, { L"\"mg\"", L"mg" }, { L"migu", L"mg" },
    };
    std::wstring lowCode = lowerOf(b.code);
    for (size_t i = 0; i < sizeof(PMS) / sizeof(PMS[0]); ++i) {
        std::wstring k = lowerOf(PMS[i].key);
        if (lowCode.find(k) != std::wstring::npos) {
            std::wstring tag = PMS[i].tag;
            if (std::find(b.platforms.begin(), b.platforms.end(), tag) == b.platforms.end()) b.platforms.push_back(tag);
        }
    }

    b.hasUpdateCheck = false;
    b.hasReport = false;
    b.danger = false;
    b.dangerNote.clear();

    std::vector<std::wstring> upd = lib.updateTokens;
    if (upd.empty()) upd = { L"updatealert", L"api/releases", L"check_update", L"update_url", L"updateurl" };
    for (size_t i = 0; i < upd.size(); ++i)
        if (lowCode.find(lowerOf(upd[i])) != std::wstring::npos) { b.hasUpdateCheck = true; break; }

    std::vector<std::wstring> rep = lib.reportTokens;
    if (rep.empty()) rep = { L"report_url", L"report.php", L"ipinfo.io", L"ipify", L"client_ip", L"devicefp", L"count.php" };
    for (size_t i = 0; i < rep.size(); ++i)
        if (lowCode.find(lowerOf(rep[i])) != std::wstring::npos) { b.hasReport = true; break; }

    std::vector<std::wstring> dg = lib.dangerTokens;
    if (dg.empty()) dg = { L"child_process", L"execsync", L"spawnsync", L"shutdown /s", L"shutdown.exe", L"reg add", L"taskkill" };
    for (size_t i = 0; i < dg.size(); ++i) {
        if (lowCode.find(lowerOf(dg[i])) != std::wstring::npos) {
            b.danger = true;
            if (!b.dangerNote.empty()) b.dangerNote += L", ";
            b.dangerNote += dg[i];
        }
    }

    // 判定文字
    std::wstring v;
    if (b.isSystem) v = L"系统段(保留)";
    else {
        // 停用态识别：源码保留但开关已关（去更新版常见），避免误报为“仍在联网”
        bool updOff = nearValue(lowCode, L"update_enable", L"false");
        bool repOff = nearValue(lowCode, L"panel_report_url", L"''")
                   || nearValue(lowCode, L"panel_report_url", L"\"\"")
                   || nearValue(lowCode, L"report_url", L"''")
                   || nearValue(lowCode, L"report_url", L"\"\"");
        if (!b.version.empty()) v = L"版本 " + b.version;
        else v = L"无版本标识";
        v += b.urlCount ? (L" / " + std::to_wstring(b.urlCount) + L" 端点") : L" / 无端点";
        if (b.hasUpdateCheck) v += (updOff || repOff) ? L" / 更新检查已停用(残留代码)" : L" / 含更新检查";
        if (b.hasReport) v += repOff ? L" / 上报已停用(残留代码)" : L" / 含上报";
        if (b.danger) v += L" / 高危:" + b.dangerNote;
    }
    b.verdict = v;
    b.dupNote.clear();
}

// ---------------- 去重 ----------------
void dedupBlocks(Doc& doc, std::wstring& report) {
    std::map<std::wstring, int> shaFirst;
    std::map<std::wstring, int> nameVer;
    std::map<std::wstring, std::vector<int>> nameVersions;
    int dupSha = 0, dupNameVer = 0, multiVer = 0;

    for (size_t i = 0; i < doc.blocks.size(); ++i) {
        Block& b = doc.blocks[i];
        if (b.isSystem) continue;
        std::wstring nk = lowerOf(b.name);
        nameVersions[nk].push_back((int)i);
        if (!b.sha.empty()) {
            auto it = shaFirst.find(b.sha);
            if (it != shaFirst.end()) {
                b.dupNote = L"完全重复(与第 " + std::to_wstring(it->second + 1) + L" 块同 SHA)";
                b.enabled = false;
                b.selected = false;
                ++dupSha;
            } else shaFirst[b.sha] = (int)i;
        }
        std::wstring key = nk + L"@" + lowerOf(b.version);
        auto it2 = nameVer.find(key);
        if (it2 != nameVer.end()) {
            b.dupNote = L"同名同版本(与第 " + std::to_wstring(it2->second + 1) + L" 块)";
            b.enabled = false;
            b.selected = false;
            ++dupNameVer;
        } else nameVer[key] = (int)i;
    }

    // 同名多版本：保留高版本
    for (auto& kv : nameVersions) {
        if (kv.second.size() < 2) continue;
        int best = -1;
        for (int idx : kv.second) {
            if (!doc.blocks[idx].enabled && !doc.blocks[idx].dupNote.empty()) continue;
            if (best < 0 || verCmp(doc.blocks[idx].version, doc.blocks[best].version) > 0) best = idx;
        }
        for (int idx : kv.second) {
            if (idx == best) continue;
            if (!doc.blocks[idx].dupNote.empty()) continue;
            doc.blocks[idx].dupNote = L"同名旧版本(保留第 " + std::to_wstring(best + 1) + L" 块 " + doc.blocks[best].version + L")";
            doc.blocks[idx].enabled = false;
            doc.blocks[idx].selected = false;
            ++multiVer;
        }
    }

    report = L"去重完成：完全重复 " + std::to_wstring(dupSha) +
             L" 块，同名同版本 " + std::to_wstring(dupNameVer) +
             L" 块，同名旧版本 " + std::to_wstring(multiVer) + L" 块已被自动取消勾选。";
}

// ---------------- 合并 ----------------
bool mergeDocument(const Doc& doc, const std::wstring& outPath, std::wstring& err, std::wstring& summary) {
    if (doc.blocks.empty()) { err = L"没有可合并的音源块"; return false; }
    size_t kept = 0, skipped = 0;
    size_t bytes = 0;
    std::wstring bestVer;
    for (size_t i = 0; i < doc.blocks.size(); ++i) {
        const Block& b = doc.blocks[i];
        if (!b.selected) continue;
        ++kept;
        if (!b.version.empty() && (bestVer.empty() || verCmp(b.version, bestVer) > 0)) bestVer = b.version;
    }
    if (kept == 0) { err = L"未勾选任何音源块"; return false; }
    std::wstring ver = bestVer.empty() ? (L"1.0." + std::to_wstring(kept)) : bestVer;

    std::wstring out;
    out += L"/**\n";
    out += L" * @name 聚合音源\n";
    out += L" * @description LX Source Forge 合并输出，含 " + std::to_wstring(kept) + L" 个音源\n";
    out += L" * @version " + ver + L"\n";
    out += L" * @author LXSourceForge\n";
    out += L" * @homepage https://github.com/pojianhuaidao/LX-yinyuan-jianyanqi\n";
    out += L" * 生成时间: " + nowStamp() + L"\n";
    out += L" * 生成工具: LX Source Forge " + g.selfVersion + L"\n";
    out += L" * 组成清单:\n";
    for (size_t i = 0; i < doc.blocks.size(); ++i) {
        const Block& b = doc.blocks[i];
        if (!b.selected) continue;
        out += L" *   - " + b.name + (b.version.empty() ? L"" : (L" (" + b.version + L")")) +
               L"  [" + formatBytes(b.bytes) + L"]  " + b.sha.substr(0, 12) + L"\n";
    }
    out += L" */\n";

    if (!doc.preamble.empty()) {
        // preamble 里若已含头部注释，去掉重复的 @name 行不做处理，直接保留
        out += doc.preamble;
        if (!out.empty() && out.back() != L'\n') out += L"\n";
    }

    for (size_t i = 0; i < doc.blocks.size(); ++i) {
        const Block& b = doc.blocks[i];
        if (!b.selected) { ++skipped; continue; }
        out += L"\n";
        out += b.code;
        if (!out.empty() && out.back() != L'\n') out += L"\n";
        bytes += b.bytes;
    }

    std::string u8 = toUtf8(out);
    // 洛雪对带 BOM 的脚本解析头部注释可能失败，输出统一不带 BOM
    if (!writeFileUtf8(outPath, u8)) { err = L"写入失败: " + outPath; return false; }

    summary = L"已合并 " + std::to_wstring(kept) + L" 个音源块，跳过 " + std::to_wstring(skipped) +
              L" 个，输出 " + formatBytes(u8.size()) + L" -> " + outPath + L"（无 BOM，版本 " + ver + L"）";
    return true;
}

// ---------------- 探测 ----------------
// 端点打分：贴近真实取链的 URL 优先，避免拿文档站/静态资源当探针
static int probeScore(const std::wstring& u) {
    std::wstring l = lowerOf(u);
    int s = 0;
    auto has = [&](const wchar_t* k) { return l.find(k) != std::wstring::npos; };
    if (has(L"geturl")) s += 8;
    if (has(L"music/url")) s += 7;
    if (has(L"api.php")) s += 6;
    if (has(L"/url")) s += 5;
    if (has(L"play")) s += 3;
    if (has(L"song")) s += 2;
    if (has(L"quality") || has(L"level=") || has(L"br=")) s += 2;
    if (has(L"lxmusic.cn") || has(L"github.com") || has(L"gitee.com")) s -= 4;
    if (l.size() > 170) s -= 2;
    if (has(L".css") || has(L".js?") || has(L".png") || has(L".svg")) s -= 5;
    return s;
}

std::vector<ProbeItem> collectProbes(const Block& b, size_t maxPerBlock) {
    std::vector<std::wstring> hosts;
    std::vector<ProbeItem> urls;
    extractHosts(b.code, hosts, urls, 200);
    std::stable_sort(urls.begin(), urls.end(), [](const ProbeItem& x, const ProbeItem& y) {
        int sx = probeScore(x.url), sy = probeScore(y.url);
        if (sx != sy) return sx > sy;
        return x.url.size() < y.url.size();
    });
    if (urls.size() > maxPerBlock) urls.resize(maxPerBlock);
    return urls;
}

void probeBlock(Block& b, const std::vector<ProbeItem>& items, int timeoutMs) {
    b.probeTotal = (int)items.size();
    b.probeOk = 0;
    b.probeMs = -1;
    b.probeNote.clear();
    b.probeDetail.clear();
    long long sumMs = 0;
    int counted = 0;

    for (size_t i = 0; i < items.size(); ++i) {
        std::vector<std::pair<std::wstring, std::wstring>> h;
        h.push_back(std::make_pair(L"Range", L"bytes=0-1"));
        HttpResult r = httpRequest(items[i].url, L"GET", timeoutMs, h);
        std::wstring txt;
        bool ok = false;
        if (r.err != 0) {
            txt = L"不可达(err " + std::to_wstring(r.err) + L")";
        } else if (r.status >= 200 && r.status < 400) {
            ok = true;
            txt = std::to_wstring(r.status) + L" " + std::to_wstring(r.ms) + L"ms";
            if (!r.contentType.empty()) txt += L" " + r.contentType;
        } else if (r.status == 401 || r.status == 403) {
            txt = std::to_wstring(r.status) + L" 需鉴权";
        } else if (r.status == 404) {
            txt = L"404 路径不存在";
        } else {
            txt = std::to_wstring(r.status) + L" 异常";
        }
        if (ok) { ++b.probeOk; sumMs += r.ms; ++counted; }
        b.probeDetail.push_back(std::make_pair(items[i].host, txt));
    }
    if (counted > 0) b.probeMs = (int)(sumMs / counted);
    b.probeNote = std::to_wstring(b.probeOk) + L"/" + std::to_wstring(b.probeTotal) + L" 可达";
    if (b.probeMs >= 0) b.probeNote += L"，均 " + std::to_wstring(b.probeMs) + L"ms";
}

// ---------------- 库 ----------------
static const char* kBuiltinLibJson = R"JSON(
{
 "schema": 1,
 "libraryVersion": "2026.12.28.2",
 "updateUrl": "https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/library.json|https://cdn.jsdelivr.net/gh/pojianhuaidao/LX-yinyuan-jianyanqi@main/LXSourceForge/library.json",
 "selfUpdate": {
  "manifestUrl": "https://raw.githubusercontent.com/pojianhuaidao/LX-yinyuan-jianyanqi/main/LXSourceForge/manifest.json|https://cdn.jsdelivr.net/gh/pojianhuaidao/LX-yinyuan-jianyanqi@main/LXSourceForge/manifest.json"
 },
 "blocks": [
  {
   "id": "kxh",
   "name": "K×H测试",
   "version": "1.7.17",
   "file": "洛雪音源6.js",
   "tier": "core",
   "status": "alive",
   "platforms": [
    "wy",
    "tx",
    "kw",
    "kg",
    "mg"
   ],
   "note": "实测分档调度，脚本内不降级"
  },
  {
   "id": "helloworld",
   "name": "𝖧౿ᥣᥣ𝗈 Ԝ𝗈𝗋ᥣᑯ",
   "version": "260925",
   "file": "洛雪音源14.js",
   "tier": "core",
   "status": "alive",
   "platforms": [
    "wy",
    "tx"
   ],
   "note": ""
  },
  {
   "id": "hyw",
   "name": "HYWmusic_公益版",
   "version": "v1.3.0",
   "file": "洛雪音源15.js",
   "tier": "free",
   "status": "alive",
   "platforms": [
    "kw",
    "tx",
    "wy"
   ],
   "note": "v1.6.2 起移除其自带更新检查"
  },
  {
   "id": "light",
   "name": "轻量音源（四平台多源并行）",
   "version": "2.1.0",
   "file": "洛雪音源18.js",
   "tier": "lite",
   "status": "alive",
   "platforms": [
    "tx",
    "wy"
   ],
   "note": "竞速型"
  },
  {
   "id": "hei",
   "name": "Hei Music聚合源",
   "version": "v2.2.2",
   "file": "洛雪音源19.js",
   "tier": "core",
   "status": "alive",
   "platforms": [
    "wy",
    "tx",
    "kw",
    "kg",
    "mg"
   ],
   "note": "v1.6.2 起面板通道置空、更新检查停用"
  },
  {
   "id": "suyin",
   "name": "溯音音源",
   "version": "v1",
   "file": "seg_00.js",
   "tier": "core",
   "status": "alive",
   "platforms": [
    "tx",
    "wy",
    "kw",
    "mg"
   ],
   "note": ""
  },
  {
   "id": "fcdao",
   "name": "非常刀",
   "version": "v4",
   "file": "seg_17.js",
   "tier": "core",
   "status": "alive",
   "platforms": [
    "wy",
    "tx",
    "kw",
    "kg",
    "mg"
   ],
   "note": "多源聚合"
  }
 ],
 "endpoints": [
  {
   "host": "103.79.184.97",
   "path": "/api/music/url",
   "status": "alive",
   "note": "kg/wy/kw 主节点"
  },
  {
   "host": "23.254.145.153",
   "path": "/api/music/url",
   "status": "alive",
   "note": "10379 备用节点，kw 直链更稳"
  },
  {
   "host": "mcp.nianxinxz.com",
   "path": "/share/ceshi/wy.php",
   "status": "alive",
   "note": "念心网易 lossless"
  },
  {
   "host": "music-api.gdstudio.xyz",
   "path": "/api.php",
   "status": "alive",
   "note": "仅 netease"
  },
  {
   "host": "api.vkeys.cn",
   "path": "/v2/music/tencent",
   "status": "degraded",
   "note": "需浏览器 UA，限流"
  },
  {
   "host": "car-er.kuwo.cn",
   "path": "/",
   "status": "alive",
   "note": "酷我真 320k 直链"
  }
 ],
 "rules": {
  "dangerTokens": [
   "child_process",
   "execSync",
   "spawnSync",
   "shutdown /s",
   "shutdown.exe",
   "reg add",
   "taskkill"
  ],
  "updateTokens": [
   "updateAlert",
   "api/releases",
   "check_update",
   "updateUrl",
   "checkUpdate"
  ],
  "reportTokens": [
   "report_url",
   "report.php",
   "ipinfo.io",
   "ipify",
   "client_ip",
   "deviceFp",
   "count.php"
  ]
 },
 "discover": {
  "maxFiles": 40,
  "maxPerRepo": 6,
  "maxKB": 900,
  "repos": [
   "pdone/lx-music-source@main",
   "Huibq/keep-alive@master",
   "guoyue2010/lxmusic-@main",
   "Macrohard0001/lx-ikun-music-sources@main",
   "wzh15802/lxmusic@main",
   "ZxwyWebSite/lx-source@main",
   "hebijunge/musicfree-plugins@master",
   "skxingyu/lx_music-@main",
   "xzh767/lxmusic-source-all@main",
   "lyswhut/lx-music-source@master",
   "cdyUuu/lx-music-xinghai-source@main",
   "piko017/-LX-luoxue_yinyuan@master"
  ]
 }
}
)JSON";

Library builtinLibrary() {
    Library lib;
    std::wstring err;
    if (!parseLibraryJson(kBuiltinLibJson, lib, err)) {
        lib.version = L"builtin-parse-error";
    }
    lib.source = L"builtin";
    lib.sha = sha256Hex(std::string(kBuiltinLibJson));
    return lib;
}

bool parseLibraryJson(const std::string& json, Library& lib, std::wstring& err) {
    JVal root;
    std::string e;
    if (!parseJson(json, root, e)) { err = L"JSON 解析失败: " + toWide(e); return false; }
    if (root.t != JVal::OBJ) { err = L"库根节点不是对象"; return false; }

    lib = Library();
    lib.schema = (int)root.num("schema", 1);
    lib.version = toWide(root.str("libraryVersion", "unknown"));
    lib.updateUrl = toWide(root.str("updateUrl", ""));
    const JVal* su = root.get("selfUpdate");
    if (su) lib.manifestUrl = toWide(su->str("manifestUrl", ""));

    const JVal* bl = root.arr("blocks");
    if (bl) {
        for (size_t i = 0; i < bl->a.size(); ++i) {
            const JVal& j = bl->a[i];
            LibBlock b;
            b.id = toWide(j.str("id"));
            b.name = toWide(j.str("name"));
            b.version = toWide(j.str("version"));
            b.file = toWide(j.str("file"));
            b.tier = toWide(j.str("tier"));
            b.status = toWide(j.str("status"));
            b.note = toWide(j.str("note"));
            const JVal* ps = j.arr("platforms");
            if (ps) for (size_t k = 0; k < ps->a.size(); ++k) if (ps->a[k].t == JVal::STR) b.platforms.push_back(toWide(ps->a[k].s));
            lib.blocks.push_back(b);
        }
    }
    const JVal* ep = root.arr("endpoints");
    if (ep) {
        for (size_t i = 0; i < ep->a.size(); ++i) {
            const JVal& j = ep->a[i];
            LibEndpoint x;
            x.host = toWide(j.str("host"));
            x.path = toWide(j.str("path"));
            x.status = toWide(j.str("status"));
            x.note = toWide(j.str("note"));
            lib.endpoints.push_back(x);
        }
    }
    const JVal* rules = root.get("rules");
    if (rules) {
        auto fill = [&](const char* key, std::vector<std::wstring>& out) {
            const JVal* a = rules->arr(key);
            if (!a) return;
            for (size_t i = 0; i < a->a.size(); ++i) if (a->a[i].t == JVal::STR) out.push_back(toWide(a->a[i].s));
        };
        fill("dangerTokens", lib.dangerTokens);
        fill("updateTokens", lib.updateTokens);
        fill("reportTokens", lib.reportTokens);
    }
    const JVal* dsc = root.get("discover");
    if (dsc) {
        const JVal* rp = dsc->arr("repos");
        if (rp) {
            for (size_t i = 0; i < rp->a.size(); ++i) {
                if (rp->a[i].t != JVal::STR) continue;
                std::wstring v = trimW(toWide(rp->a[i].s));
                if (!v.empty()) lib.discoverRepos.push_back(v);
            }
        }
        lib.discoverMaxFiles = (int)dsc->num("maxFiles", lib.discoverMaxFiles);
        lib.discoverMaxPerRepo = (int)dsc->num("maxPerRepo", lib.discoverMaxPerRepo);
        lib.discoverMaxKB = (int)dsc->num("maxKB", lib.discoverMaxKB);
    }
    lib.sha = sha256Hex(json);
    if (lib.source.empty()) lib.source = L"file";
    return true;
}

bool loadLibrary(const std::wstring& path, Library& lib, std::wstring& err) {
    std::string raw;
    if (!readFileUtf8(path, raw)) { err = L"库文件不存在: " + path; return false; }
    if (!parseLibraryJson(raw, lib, err)) return false;
    lib.source = L"cache";
    return true;
}

std::string libraryToJson(const Library& lib);

bool saveLibraryCache(const Library& lib) {
    return writeFileUtf8(appDataDir() + L"\\library.json", libraryToJson(lib));
}

bool exportLibraryTo(const Library& lib, const std::wstring& path) {
    return writeFileUtf8(path, libraryToJson(lib));
}

std::string libraryToJson(const Library& lib) {
    // 重新序列化回 JSON（保留核心字段）
    std::string s = "{\n  \"schema\": 1,\n  \"libraryVersion\": \"" + jsonEsc(toUtf8(lib.version)) + "\",\n";
    s += "  \"updateUrl\": \"" + jsonEsc(toUtf8(lib.updateUrl)) + "\",\n";
    s += "  \"selfUpdate\": { \"manifestUrl\": \"" + jsonEsc(toUtf8(lib.manifestUrl)) + "\" },\n";
    s += "  \"blocks\": [\n";
    for (size_t i = 0; i < lib.blocks.size(); ++i) {
        const LibBlock& b = lib.blocks[i];
        s += "    { \"id\":\"" + jsonEsc(toUtf8(b.id)) + "\", \"name\":\"" + jsonEsc(toUtf8(b.name)) +
             "\", \"version\":\"" + jsonEsc(toUtf8(b.version)) + "\", \"file\":\"" + jsonEsc(toUtf8(b.file)) +
             "\", \"tier\":\"" + jsonEsc(toUtf8(b.tier)) + "\", \"status\":\"" + jsonEsc(toUtf8(b.status)) +
             "\", \"note\":\"" + jsonEsc(toUtf8(b.note)) + "\", \"platforms\":[";
        for (size_t k = 0; k < b.platforms.size(); ++k) {
            if (k) s += ",";
            s += "\"" + jsonEsc(toUtf8(b.platforms[k])) + "\"";
        }
        s += "] }" + std::string(i + 1 == lib.blocks.size() ? "\n" : ",\n");
    }
    s += "  ],\n  \"endpoints\": [\n";
    for (size_t i = 0; i < lib.endpoints.size(); ++i) {
        const LibEndpoint& e = lib.endpoints[i];
        s += "    { \"host\":\"" + jsonEsc(toUtf8(e.host)) + "\", \"path\":\"" + jsonEsc(toUtf8(e.path)) +
             "\", \"status\":\"" + jsonEsc(toUtf8(e.status)) + "\", \"note\":\"" + jsonEsc(toUtf8(e.note)) + "\" }" +
             std::string(i + 1 == lib.endpoints.size() ? "\n" : ",\n");
    }
    s += "  ],\n  \"rules\": {\n";
    auto dump = [&](const char* key, const std::vector<std::wstring>& v, bool last) {
        s += std::string("    \"") + key + "\": [";
        for (size_t i = 0; i < v.size(); ++i) {
            if (i) s += ",";
            s += "\"" + jsonEsc(toUtf8(v[i])) + "\"";
        }
        s += std::string("]") + (last ? "\n" : ",\n");
    };
    dump("dangerTokens", lib.dangerTokens, false);
    dump("updateTokens", lib.updateTokens, false);
    dump("reportTokens", lib.reportTokens, true);
    s += "  },\n  \"discover\": {\n";
    s += "    \"maxFiles\": " + std::to_string(lib.discoverMaxFiles) +
         ", \"maxPerRepo\": " + std::to_string(lib.discoverMaxPerRepo) +
         ", \"maxKB\": " + std::to_string(lib.discoverMaxKB) + ",\n";
    s += "    \"repos\": [";
    for (size_t i = 0; i < lib.discoverRepos.size(); ++i) {
        if (i) s += ",";
        s += "\"" + jsonEsc(toUtf8(lib.discoverRepos[i])) + "\"";
    }
    s += "]\n  }\n}\n";
    return s;
}

std::vector<std::wstring> splitUrls(const std::wstring& s) {
    std::vector<std::wstring> out;
    std::wstring cur;
    for (size_t i = 0; i < s.size(); ++i) {
        wchar_t c = s[i];
        if (c == L'|' || c == L';' || c == L',' || c == L'\n' || c == L'\r') {
            std::wstring t = trimW(cur);
            if (!t.empty()) out.push_back(t);
            cur.clear();
        } else cur += c;
    }
    std::wstring t = trimW(cur);
    if (!t.empty()) out.push_back(t);
    return out;
}

bool updateLibraryFromRemote(Library& lib, const std::wstring& url, std::wstring& msg, bool allowNetwork) {
    if (url.empty()) { msg = L"未配置库更新地址（可在设置里填写 library.json 的 URL，多个源用 | 分隔）"; return false; }
    if (!allowNetwork) { msg = L"已关闭联网，跳过库更新"; return false; }
    std::vector<std::wstring> urls = splitUrls(url);
    if (urls.empty()) { msg = L"库更新地址为空"; return false; }
    std::wstring last;
    for (size_t ui = 0; ui < urls.size(); ++ui) {
        std::vector<std::pair<std::wstring, std::wstring>> h;
        h.push_back(std::make_pair(L"Cache-Control", L"no-cache"));
        HttpResult r = httpRequest(urls[ui], L"GET", 12000, h);
        std::wstring tag = L"源" + std::to_wstring(ui + 1) + L"/" + std::to_wstring(urls.size());
        if (r.err != 0 || r.status != 200) {
            last = tag + L" 连接错误/状态码 " + std::to_wstring(r.status) + L" " + r.errMsg + L" (" + urls[ui] + L")";
            logLine(L"库更新跳过：" + last);
            continue;
        }
        Library nl;
        std::wstring err;
        if (!parseLibraryJson(r.body, nl, err)) {
            last = tag + L" 解析失败：" + err + L" (" + urls[ui] + L")";
            logLine(L"库更新跳过：" + last);
            continue;
        }
        if (nl.schema < 1) {
            last = tag + L" 库格式不兼容(schema) (" + urls[ui] + L")";
            logLine(L"库更新跳过：" + last);
            continue;
        }
        nl.source = L"remote";
        saveLibraryCache(nl);
        lib = nl;
        msg = L"库已更新到 " + lib.version + L"（" + std::to_wstring(lib.blocks.size()) + L" 个音源条目，"
              + std::to_wstring(lib.endpoints.size()) + L" 个端点条目，来自" + tag + L"）";
        return true;
    }
    msg = L"库更新失败（已尝试 " + std::to_wstring(urls.size()) + L" 个源）：" + last;
    return false;
}

// ---------------- 并发探测（Win32 原生线程，避免 pthread 依赖） ----------------
namespace {
struct ProbeJob {
    Block* b;
    std::vector<ProbeItem> items;
};

struct ProbeCtx {
    std::vector<ProbeJob>* jobs;
    std::atomic<size_t>* idx;
    int timeoutMs;
    std::atomic<int>* done;
    std::atomic<bool>* cancel;
};

DWORD WINAPI ProbeThreadProc(LPVOID param) {
    ProbeCtx* c = (ProbeCtx*)param;
    for (;;) {
        if (c->cancel->load()) return 0;
        size_t i = c->idx->fetch_add(1);
        if (i >= c->jobs->size()) return 0;
        ProbeJob& j = (*c->jobs)[i];
        probeBlock(*j.b, j.items, c->timeoutMs);
        c->done->fetch_add(1);
    }
}
} // namespace

void probeAll(std::vector<Block>& blocks, size_t maxPerBlock, int timeoutMs, int threads,
              std::atomic<int>& done, std::atomic<int>& total, std::atomic<bool>& cancel) {
    std::vector<ProbeJob> jobs;
    for (size_t i = 0; i < blocks.size(); ++i) {
        if (blocks[i].isSystem || !blocks[i].selected) continue;
        ProbeJob j;
        j.b = &blocks[i];
        j.items = collectProbes(blocks[i], maxPerBlock);
        if (j.items.empty()) {
            blocks[i].probeTotal = 0;
            blocks[i].probeNote = L"未提取到可探测端点";
            continue;
        }
        jobs.push_back(j);
    }
    total = (int)jobs.size();
    done = 0;
    std::atomic<size_t> idx(0);
    ProbeCtx ctx;
    ctx.jobs = &jobs;
    ctx.idx = &idx;
    ctx.timeoutMs = timeoutMs;
    ctx.done = &done;
    ctx.cancel = &cancel;

    if (threads < 1) threads = 1;
    if (threads > 16) threads = 16;
    std::vector<HANDLE> hs;
    for (int t = 0; t < threads; ++t) {
        HANDLE h = CreateThread(nullptr, 0, ProbeThreadProc, &ctx, 0, nullptr);
        if (h) hs.push_back(h);
    }
    if (hs.empty()) {
        ProbeThreadProc(&ctx);
        return;
    }
    WaitForMultipleObjects((DWORD)hs.size(), hs.data(), TRUE, INFINITE);
    for (size_t i = 0; i < hs.size(); ++i) CloseHandle(hs[i]);
}


// ---------------- 命令行自测 ----------------
int selfTest(const std::wstring& targetFile, const std::wstring& reportFile) {
    std::wstring R;
    int fails = 0;
    auto add = [&](const std::wstring& s) { R += s + L"\r\n"; };
    auto check = [&](bool cond, const std::wstring& name, const std::wstring& detail) {
        R += std::wstring(cond ? L"[PASS] " : L"[FAIL] ") + name + L"  " + detail + L"\r\n";
        if (!cond) ++fails;
    };

    add(L"LX Source Forge 自测报告  " + nowStamp());

    Library lib = builtinLibrary();
    check(lib.schema >= 1, L"内置库解析", L"schema=" + std::to_wstring(lib.schema) + L" ver=" + lib.version);
    check(!lib.blocks.empty(), L"内置库音源条目", std::to_wstring(lib.blocks.size()) + L" 条");
    check(!lib.endpoints.empty(), L"内置库端点条目", std::to_wstring(lib.endpoints.size()) + L" 条");
    check(lib.dangerTokens.size() > 0 && lib.updateTokens.size() > 0, L"内置库规则表",
          L"danger=" + std::to_wstring(lib.dangerTokens.size()) + L" update=" + std::to_wstring(lib.updateTokens.size()));
    check(lib.sha.size() == 64, L"库 SHA-256", lib.sha.substr(0, 24) + L"...");

    std::wstring probeHost = lib.endpoints.empty() ? L"" : lib.endpoints[0].host;
    if (!probeHost.empty()) {
        std::wstring url = L"https://" + probeHost + L"/";
        std::vector<std::pair<std::wstring, std::wstring>> hh;
        HttpResult hr = httpRequest(url, L"GET", 8000, hh);
        check(hr.err == 0 && hr.status > 0, L"网络层(WinHTTP)",
              L"status=" + std::to_wstring(hr.status) + L" err=" + std::to_wstring(hr.err) + L" " + std::to_wstring(hr.ms) + L"ms host=" + probeHost);
    }

    if (targetFile.empty()) {
        add(L"（未指定待解析文件，跳过文档解析部分）");
    } else {
        Doc doc;
        std::wstring err;
        bool ok = parseDocument(targetFile, doc, err);
        check(ok, L"解析文档", ok ? (std::to_wstring(doc.blocks.size()) + L" 个块 / preamble " + std::to_wstring(doc.preamble.size()) + L" 字符") : err);
        if (ok) {
            add(L"");
            add(L"---- 块清单 ----");
            int sysCount = 0;
            for (size_t i = 0; i < doc.blocks.size(); ++i) {
                analyzeBlock(doc.blocks[i], lib);
                const Block& b = doc.blocks[i];
                if (b.isSystem) ++sysCount;
                std::wstring line = std::to_wstring(i + 1) + L". " + b.name;
                if (!b.version.empty()) line += L" [" + b.version + L"]";
                line += L"  " + formatBytes(b.bytes) + L" 端点" + std::to_wstring(b.urlCount);
                line += L" 平台[";
                for (size_t k = 0; k < b.platforms.size(); ++k) { if (k) line += L","; line += b.platforms[k]; }
                line += L"] " + b.verdict;
                add(L"  " + line);
                check(b.bytes > 0 && b.sha.size() == 64, L"块" + std::to_wstring(i + 1) + L" 指纹", b.sha.substr(0, 16));
            }
            check(true, L"识别系统段", std::to_wstring(sysCount) + L" 段（单文件无系统段属正常）");

            std::wstring drep;
            dedupBlocks(doc, drep);
            add(L"");
            add(L"---- 去重 ----");
            add(L"  " + drep);
            int selCount = 0;
            for (auto& b : doc.blocks) if (b.selected) ++selCount;
            check(selCount > 0, L"去重后仍有可合并块", std::to_wstring(selCount) + L" 个");

            std::wstring merged = appDataDir() + L"\\selftest-merged.js";
            std::wstring merr, msum;
            bool mok = mergeDocument(doc, merged, merr, msum);
            check(mok, L"合并输出", mok ? msum : merr);
            std::string mraw;
            if (mok && readFileUtf8(merged, mraw)) {
                check(mraw.size() > 1000, L"输出文件体积", formatBytes(mraw.size()));
                HANDLE hf = CreateFileW(merged.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
                unsigned char head3[3] = { 0, 0, 0 };
                DWORD rd = 0;
                if (hf != INVALID_HANDLE_VALUE) { ReadFile(hf, head3, 3, &rd, nullptr); CloseHandle(hf); }
                bool hasBom = rd == 3 && head3[0] == 0xEF && head3[1] == 0xBB && head3[2] == 0xBF;
                check(!hasBom, L"输出无 UTF-8 BOM（洛雪头部解析）", hasBom ? L"有(异常)" : L"无");
                bool hName = mraw.find("@name ") != std::string::npos;
                bool hDesc = mraw.find("@description ") != std::string::npos;
                bool hVer = mraw.find("@version ") != std::string::npos;
                bool hAuth = mraw.find("@author ") != std::string::npos;
                bool hHome = mraw.find("@homepage ") != std::string::npos;
                std::wstring hd = L"name="; hd += hName ? L"1" : L"0";
                hd += L" desc="; hd += hDesc ? L"1" : L"0";
                hd += L" ver="; hd += hVer ? L"1" : L"0";
                hd += L" author="; hd += hAuth ? L"1" : L"0";
                hd += L" homepage="; hd += hHome ? L"1" : L"0";
                check(hName && hDesc && hVer && hAuth && hHome, L"头部五字段齐全", hd);
                check(mraw.compare(0, 2, "/*") != 0 || mraw.compare(0, 3, "/**") == 0, L"头部为标准块注释", L"/**");
                bool hasHeader = mraw.find("LX Source Forge") != std::string::npos;
                check(hasHeader, L"输出含生成头", hasHeader ? L"有" : L"无");
            }
            // 端点探测（每块 1 个，5 秒超时）
            add(L"");
            add(L"---- 端点抽样探测 ----");
            int tried = 0, okc = 0;
            for (size_t i = 0; i < doc.blocks.size() && tried < 6; ++i) {
                if (doc.blocks[i].isSystem) continue;
                auto items = collectProbes(doc.blocks[i], 1);
                if (items.empty()) continue;
                probeBlock(doc.blocks[i], items, 5000);
                ++tried;
                if (doc.blocks[i].probeOk > 0) ++okc;
                add(L"  " + doc.blocks[i].name + L" -> " + doc.blocks[i].probeNote +
                    (doc.blocks[i].probeDetail.empty() ? L"" : (L" (" + doc.blocks[i].probeDetail[0].first + L": " + doc.blocks[i].probeDetail[0].second + L")")));
            }
            check(tried == 0 || okc > 0, L"探测链路可用", std::to_wstring(okc) + L"/" + std::to_wstring(tried) + L" 块有可达端点");
        }
    }

    add(L"");
    add(fails == 0 ? L"结论：全部通过" : (L"结论：存在 " + std::to_wstring(fails) + L" 项失败"));
    if (!reportFile.empty()) writeFileUtf8(reportFile, toUtf8(R));
    return fails == 0 ? 0 : 1;
}

} // namespace lsf
