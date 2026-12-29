// lsf_discover.cpp —— LXSourceForge 联网搜集 / 后端去重 / 深度实测
#include "lsf_core.h"
#include "lsf_json.h"
#include <algorithm>
#include <cstdio>
#include <wincred.h>

namespace lsf {

// 取 GitHub token：环境变量优先，其次 Windows 凭据管理器（提升 API 限额 60/h → 5000/h）
static std::wstring githubToken() {
    static std::wstring cached;
    static bool tried = false;
    if (tried) return cached;
    tried = true;
    wchar_t buf[1024];
    const wchar_t* envs[] = { L"GITHUB_TOKEN", L"GH_TOKEN" };
    for (size_t i = 0; i < 2; ++i) {
        if (GetEnvironmentVariableW(envs[i], buf, 1024) > 0) { cached = buf; return cached; }
    }
    const wchar_t* targets[] = {
        L"git:https://pojianhuaidao@github.com",
        L"github.com",
        L"git:https://github.com"
    };
    for (size_t i = 0; i < 3; ++i) {
        PCREDENTIALW cred = nullptr;
        if (!CredReadW(targets[i], CRED_TYPE_GENERIC, 0, &cred)) continue;
        if (cred->CredentialBlob && cred->CredentialBlobSize > 0) {
            cached.assign((const wchar_t*)cred->CredentialBlob,
                          cred->CredentialBlobSize / sizeof(wchar_t));
        }
        CredFree(cred);
        if (!cached.empty()) break;
    }
    return cached;
}

static bool endsWithNoCase(const std::wstring& s, const std::wstring& suf) {
    if (s.size() < suf.size()) return false;
    return lowerOf(s.substr(s.size() - suf.size())) == lowerOf(suf);
}

static bool hasAny(const std::wstring& l, const std::vector<std::wstring>& keys) {
    for (size_t i = 0; i < keys.size(); ++i) if (l.find(keys[i]) != std::wstring::npos) return true;
    return false;
}

std::wstring urlEncode(const std::wstring& s) {
    std::string u = toUtf8(s);
    std::wstring out;
    static const wchar_t* hx = L"0123456789ABCDEF";
    for (size_t i = 0; i < u.size(); ++i) {
        unsigned char c = (unsigned char)u[i];
        if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
            c == '-' || c == '_' || c == '.' || c == '~' || c == '/') {
            out += (wchar_t)c;
        } else {
            out += L'%'; out += hx[c >> 4]; out += hx[c & 0x0F];
        }
    }
    return out;
}

// 判断仓库内某个 blob 是否像音源脚本
static bool isCandidateJs(const std::wstring& path, size_t sizeBytes, int maxKB) {
    std::wstring l = lowerOf(path);
    if (!endsWithNoCase(l, L".js")) return false;
    if (sizeBytes > (size_t)maxKB * 1024 || sizeBytes < 1500) return false;
    if (l.find(L"node_modules") != std::wstring::npos) return false;
    if (l.find(L".min.js") != std::wstring::npos) return false;
    if (l.find(L".map") != std::wstring::npos) return false;
    if (l.find(L"/dist/") != std::wstring::npos) return false;
    if (l.find(L"/build/") != std::wstring::npos) return false;
    if (l.find(L"/test") != std::wstring::npos) return false;
    if (l.find(L"/docs/") != std::wstring::npos) return false;
    if (l.find(L"/example") != std::wstring::npos) return false;
    if (l.find(L"/demo") != std::wstring::npos) return false;
    if (l.find(L"package") != std::wstring::npos) return false;
    if (l.find(L"webpack") != std::wstring::npos) return false;
    if (l.find(L".plugin.js") != std::wstring::npos) return false;   // MusicFree 插件，非洛雪音源
    if (l.find(L"musicfree") != std::wstring::npos) return false;
    if (l.find(L"cerumusic") != std::wstring::npos) return false;
    // 层级过深多为构建产物
    int slash = 0;
    for (size_t i = 0; i < l.size(); ++i) if (l[i] == L'/') ++slash;
    if (slash > 4) return false;

    std::vector<std::wstring> good = { L"source", L"yinyuan", L"音源", L"plugin", L"userapi",
                                       L"lx-music", L"lxmusic", L"custom", L"music" };
    return hasAny(l, good);
}

// 候选优先级：路径含音源关键字、层级浅者优先
static int candidateRank(const std::wstring& path) {
    std::wstring l = lowerOf(path);
    int s = 0;
    std::vector<std::wstring> strong = { L"source", L"音源", L"yinyuan" };
    std::vector<std::wstring> weak = { L"plugin", L"userapi", L"custom", L"lxmusic", L"lx-music" };
    if (hasAny(l, strong)) s += 10;
    if (hasAny(l, weak)) s += 5;
    int slash = 0;
    for (size_t i = 0; i < l.size(); ++i) if (l[i] == L'/') ++slash;
    s -= slash * 2;
    s += (int)(60 - l.size() > 0 ? (60 - l.size()) / 10 : 0);
    return s;
}

bool githubListJs(const std::wstring& repo, const std::wstring& branch,
                  std::vector<std::wstring>& jsPaths, std::wstring& err) {
    jsPaths.clear();
    std::wstring url = L"https://api.github.com/repos/" + urlEncode(repo) +
                       L"/git/trees/" + urlEncode(branch) + L"?recursive=1";
    std::vector<std::pair<std::wstring, std::wstring>> h;
    h.push_back(std::make_pair(L"Accept", L"application/vnd.github+json"));
    std::wstring tok = githubToken();
    if (!tok.empty()) h.push_back(std::make_pair(L"Authorization", L"token " + tok));
    HttpResult r = httpRequest(url, L"GET", 15000, h);
    if (r.err != 0) { err = L"网络失败(" + std::to_wstring(r.err) + L"): " + repo; return false; }
    if (r.status == 403 || r.status == 429) {
        err = L"API 限速（" + std::to_wstring(r.status) + L"）：请在设置 GitHub token 后重试（匿名 60 次/小时）";
        return false;
    }
    if (r.status == 404) { err = L"仓库或分支不存在: " + repo + L"@" + branch; return false; }
    if (r.status != 200) { err = L"HTTP " + std::to_wstring(r.status) + L": " + repo; return false; }
    JVal root; std::string e;
    if (!parseJson(r.body, root, e)) { err = L"文件树 JSON 解析失败: " + repo; return false; }
    const JVal* tree = root.arr("tree");
    if (!tree) { err = L"文件树为空: " + repo; return false; }
    for (size_t i = 0; i < tree->a.size(); ++i) {
        const JVal& it = tree->a[i];
        std::string t = it.str("type");
        if (t != "blob") continue;
        std::wstring p = toWide(it.str("path"));
        size_t sz = (size_t)it.num("size", 0);
        if (!isCandidateJs(p, sz, 900)) continue;
        jsPaths.push_back(p);
    }
    std::stable_sort(jsPaths.begin(), jsPaths.end(), [](const std::wstring& a, const std::wstring& b) {
        int ra = candidateRank(a), rb = candidateRank(b);
        return ra != rb ? ra > rb : a.size() < b.size();
    });
    return true;
}

static bool writeBytes(const std::wstring& path, const std::string& data) {
    HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    DWORD wrote = 0;
    const char* p = data.data();
    size_t left = data.size();
    while (left) {
        DWORD want = (DWORD)(left > 0x100000 ? 0x100000 : left);
        if (!WriteFile(h, p, want, &wrote, nullptr)) { CloseHandle(h); return false; }
        p += wrote; left -= wrote;
    }
    CloseHandle(h);
    return true;
}

bool httpDownload(const std::wstring& repo, const std::wstring& branch, const std::wstring& path,
                  const std::wstring& outPath, std::wstring& usedUrl) {
    std::vector<std::wstring> urls;
    urls.push_back(L"https://cdn.jsdelivr.net/gh/" + urlEncode(repo) + L"@" + urlEncode(branch) + L"/" + urlEncode(path));
    urls.push_back(L"https://raw.githubusercontent.com/" + urlEncode(repo) + L"/" + urlEncode(branch) + L"/" + urlEncode(path));
    std::vector<std::pair<std::wstring, std::wstring>> h;
    for (size_t i = 0; i < urls.size(); ++i) {
        HttpResult r = httpRequest(urls[i], L"GET", 20000, h);
        if (r.err != 0 || r.status != 200 || r.body.size() < 500) continue;
        if (!writeBytes(outPath, r.body)) continue;
        usedUrl = urls[i];
        return true;
    }
    return false;
}

static void ensureDir(const std::wstring& dir) {
    if (dir.empty()) return;
    std::wstring cur;
    for (size_t i = 0; i < dir.size(); ++i) {
        cur += dir[i];
        if (dir[i] == L'\\' || dir[i] == L'/' || i + 1 == dir.size()) {
            if (cur.size() > 3) CreateDirectoryW(cur.c_str(), nullptr);
        }
    }
}

static bool splitRepoSpec(const std::wstring& spec, std::wstring& repo, std::wstring& branch) {
    branch = L"main";
    std::wstring s = spec;
    size_t at = s.find(L'@');
    if (at != std::wstring::npos) { branch = s.substr(at + 1); s = s.substr(0, at); }
    repo = s;
    while (!repo.empty() && (repo[0] == L' ' || repo[0] == L'\t')) repo.erase(0, 1);
    while (!repo.empty() && (repo[repo.size() - 1] == L' ' || repo[repo.size() - 1] == L'\t')) repo.erase(repo.size() - 1);
    return !repo.empty() && repo.find(L'/') != std::wstring::npos;
}

// 整仓库级排除：这些仓库装的是 MusicFree / 澜音等非洛雪插件，逐个下载再校验太浪费
static bool repoSkippable(const std::wstring& repo) {
    std::wstring l = lowerOf(repo);
    static const wchar_t* kBad[] = { L"musicfree", L"cerumusic", L"music-free", L"musicfree-plugins" };
    for (size_t i = 0; i < sizeof(kBad) / sizeof(kBad[0]); ++i)
        if (l.find(kBad[i]) != std::wstring::npos) return true;
    return false;
}

static std::wstring baseNameOf(const std::wstring& path) {
    size_t p = path.find_last_of(L"/\\");
    std::wstring n = (p == std::wstring::npos) ? path : path.substr(p + 1);
    return n;
}

// 被剔除的文件不直接删，挪到 _rejected 子目录，方便复查
static void archiveRejected(const std::wstring& outDir, const std::wstring& outPath) {
    std::wstring rej = outDir + L"\\_rejected";
    ensureDir(rej);
    std::wstring dst = rej + L"\\" + baseNameOf(outPath);
    if (GetFileAttributesW(dst.c_str()) != INVALID_FILE_ATTRIBUTES) DeleteFileW(dst.c_str());
    if (!MoveFileW(outPath.c_str(), dst.c_str())) DeleteFileW(outPath.c_str());
}

// 判断下载到的文件是否真的是洛雪音源（MusicFree / 普通 JS 库要剔除）
static bool isLxSourceFile(const std::wstring& path, std::string& content) {
    if (!readFileUtf8(path, content)) return false;
    if (content.size() < 800) return false;
    if (content.find("lx.on(") != std::string::npos) return true;
    if (content.find("lx.send(") != std::string::npos) return true;
    if (content.find("EVENT_NAMES") != std::string::npos) return true;
    if (content.find("globalThis.lx") != std::string::npos) return true;
    return false;
}

DiscoverStat discoverFromGithub(const Library& lib, const std::wstring& outDir,
                                std::atomic<int>& done, std::atomic<int>& total, std::atomic<bool>& cancel) {
    DiscoverStat st;
    ensureDir(outDir);
    st.repos = (int)lib.discoverRepos.size();
    total.store(st.repos);
    done.store(0);
    std::set<std::wstring> usedNames;
    std::set<std::wstring> seenBase;   // 跨仓库同名去重
    std::set<std::wstring> seenSha;    // 内容级去重

    for (size_t i = 0; i < lib.discoverRepos.size(); ++i) {
        if (cancel.load()) { logLine(L"搜集已取消"); break; }
        std::wstring repo, branch;
        if (!splitRepoSpec(lib.discoverRepos[i], repo, branch)) {
            logLine(L"跳过无效仓库写法: " + lib.discoverRepos[i]);
            ++st.failed; done.store((int)i + 1); continue;
        }
        logLine(L"搜集 " + repo + L"@" + branch + L" ...");
        if (repoSkippable(repo)) {
            logLine(L"  = 该仓库为非洛雪插件库，整仓跳过");
            ++st.skipped; done.store((int)i + 1); continue;
        }
        std::vector<std::wstring> js;
        std::wstring err;
        if (!githubListJs(repo, branch, js, err)) {
            logLine(L"  " + err + L"（尝试 main）");
            if (branch != L"main" && githubListJs(repo, L"main", js, err)) {
                branch = L"main";
            } else {
                ++st.failed; done.store((int)i + 1); continue;
            }
        }
        ++st.reposOk;
        st.candFiles += (int)js.size();
        logLine(L"  候选 " + std::to_wstring(js.size()) + L" 个 js");

        int perRepo = 0;
        for (size_t k = 0; k < js.size() && perRepo < lib.discoverMaxPerRepo; ++k) {
            if (cancel.load()) break;
            if (st.saved >= lib.discoverMaxFiles) break;
            // 文件名：owner__repo__basename
            std::wstring flat = repo;
            for (size_t q = 0; q < flat.size(); ++q) if (flat[q] == L'/') flat[q] = L'_';
            std::wstring fn = flat + L"__" + baseNameOf(js[k]);
            if (usedNames.count(fn)) { fn = flat + L"__" + std::to_wstring(k) + L"_" + baseNameOf(js[k]); }
            usedNames.insert(fn);
            std::wstring outPath = outDir + L"\\" + fn;
            if (GetFileAttributesW(outPath.c_str()) != INVALID_FILE_ATTRIBUTES) { ++st.skipped; ++perRepo; continue; }
            std::wstring baseKey = lowerOf(baseNameOf(js[k]));
            if (seenBase.count(baseKey)) {
                ++st.skipped;
                logLine(L"  = 同名重复，跳过：" + baseNameOf(js[k]));
                continue;
            }
            std::wstring used;
            if (!httpDownload(repo, branch, js[k], outPath, used)) {
                ++st.failed;
                logLine(L"  × 下载失败 " + js[k]);
                continue;
            }
            std::string content;
            if (!isLxSourceFile(outPath, content)) {
                archiveRejected(outDir, outPath);
                ++st.skipped;
                logLine(L"  × 非洛雪音源格式，已归档到 _rejected：" + baseNameOf(js[k]));
                continue;
            }
            std::wstring sha = sha256Hex(content);
            if (seenSha.count(sha)) {
                archiveRejected(outDir, outPath);
                ++st.skipped;
                logLine(L"  = 内容重复（与已下载源完全一致），已归档：" + baseNameOf(js[k]));
                continue;
            }
            seenSha.insert(sha);
            seenBase.insert(baseKey);
            ++st.saved; ++perRepo;
            st.savedFiles.push_back(outPath);
            logLine(L"  ✓ " + fn + L"  (" + js[k] + L")");
        }
        done.store((int)i + 1);
    }
    st.note = L"仓库 " + std::to_wstring(st.reposOk) + L"/" + std::to_wstring(st.repos) +
              L"，候选 " + std::to_wstring(st.candFiles) + L"，已下载 " + std::to_wstring(st.saved) +
              L"，跳过 " + std::to_wstring(st.skipped) + L"，失败 " + std::to_wstring(st.failed);
    return st;
}

// ---------------- 后端去重 ----------------
static bool isFrontendHost(const std::wstring& host) {
    static const wchar_t* kFront[] = {
        L"github.com", L"githubusercontent.com", L"jsdelivr.net", L"unpkg.com", L"gitee.com",
        L"lxmusic.cn", L"npmjs.com", L"npmjs.org", L"raw.gitmirror.com", L"ghproxy.com",
        L"fonts.googleapis.com", L"w3.org", L"googletagmanager.com", L"beian.miit.gov.cn"
    };
    std::wstring l = lowerOf(host);
    for (size_t i = 0; i < sizeof(kFront) / sizeof(kFront[0]); ++i) {
        if (l.find(kFront[i]) != std::wstring::npos) return true;
    }
    return false;
}

void dedupByBackend(std::vector<Block>& blocks, std::vector<std::wstring>& logs) {
    // 计算每个块的"后端签名"（去掉前端/CDN 域名后的 host 集合）
    std::vector<std::set<std::wstring>> sigs(blocks.size());
    for (size_t i = 0; i < blocks.size(); ++i) {
        for (size_t k = 0; k < blocks[i].hosts.size(); ++k) {
            std::wstring h = lowerOf(blocks[i].hosts[k]);
            if (isFrontendHost(h)) continue;
            if (h.empty()) continue;
            sigs[i].insert(h);
        }
    }
    // 贪心合并：签名重合度高视为同一后端
    std::vector<bool> killed(blocks.size(), false);
    for (size_t i = 0; i < blocks.size(); ++i) {
        if (killed[i] || sigs[i].empty()) continue;
        for (size_t j = i + 1; j < blocks.size(); ++j) {
            if (killed[j] || sigs[j].empty()) continue;
            size_t inter = 0;
            for (std::set<std::wstring>::iterator it = sigs[j].begin(); it != sigs[j].end(); ++it)
                if (sigs[i].count(*it)) ++inter;
            size_t smaller = sigs[i].size() < sigs[j].size() ? sigs[i].size() : sigs[j].size();
            if (smaller == 0) continue;
            double ratio = (double)inter / (double)smaller;
            if (ratio < 0.7) continue;
            // 保留更能打的那个：probeOk 高 → 签名大（聚合广）→ 体积小
            size_t keep = i, drop = j;
            if (blocks[j].probeOk > blocks[i].probeOk) { keep = j; drop = i; }
            else if (blocks[j].probeOk == blocks[i].probeOk) {
                if (sigs[j].size() > sigs[i].size()) { keep = j; drop = i; }
                else if (sigs[j].size() == sigs[i].size() && blocks[j].bytes < blocks[i].bytes) { keep = j; drop = i; }
            }
            killed[drop] = true;
            blocks[drop].selected = false;
            wchar_t buf[256];
            swprintf(buf, 256, L"后端重合 %.0f%%（与「%ls」共用同一批 API）",
                     ratio * 100.0, blocks[keep].name.c_str());
            blocks[drop].dupNote = buf;
            logs.push_back(L"后端去重: 剔除「" + blocks[drop].name + L"」，" + std::wstring(buf));
            if (drop == i) break; // i 被剔除，跳出内层
        }
    }
}

// ---------------- 深度实测（node） ----------------
std::wstring findNodeExe() {
    std::vector<std::wstring> cands;
    cands.push_back(L"C:\\Program Files\\nodejs\\node.exe");
    cands.push_back(L"C:\\Program Files (x86)\\nodejs\\node.exe");
    wchar_t buf[MAX_PATH];
    if (GetEnvironmentVariableW(L"LOCALAPPDATA", buf, MAX_PATH))
        cands.push_back(std::wstring(buf) + L"\\Programs\\nodejs\\node.exe");
    if (GetEnvironmentVariableW(L"APPDATA", buf, MAX_PATH))
        cands.push_back(std::wstring(buf) + L"\\npm\\node.exe");
    for (size_t i = 0; i < cands.size(); ++i)
        if (GetFileAttributesW(cands[i].c_str()) != INVALID_FILE_ATTRIBUTES) return cands[i];
    // PATH
    wchar_t pathBuf[32768];
    if (GetEnvironmentVariableW(L"PATH", pathBuf, 32768)) {
        std::wstring p = pathBuf, cur;
        for (size_t i = 0; i <= p.size(); ++i) {
            if (i == p.size() || p[i] == L';') {
                std::wstring t = cur + L"\\node.exe";
                if (!cur.empty() && GetFileAttributesW(t.c_str()) != INVALID_FILE_ATTRIBUTES) return t;
                cur.clear();
            } else cur += p[i];
        }
    }
    return L"";
}

bool runDeepTest(const std::wstring& nodeExe, const std::wstring& testerJs,
                 const std::wstring& srcDir, const std::wstring& jsonlOut, std::wstring& err) {
    if (nodeExe.empty() || GetFileAttributesW(nodeExe.c_str()) == INVALID_FILE_ATTRIBUTES) {
        err = L"未找到 node.exe"; return false;
    }
    if (GetFileAttributesW(testerJs.c_str()) == INVALID_FILE_ATTRIBUTES) {
        err = L"未找到实测脚本: " + testerJs; return false;
    }
    std::wstring cmd = L"\"" + nodeExe + L"\" \"" + testerJs + L"\" \"" + srcDir + L"\" \"" + jsonlOut + L"\" 4";
    STARTUPINFOW si; ZeroMemory(&si, sizeof(si)); si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW; si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi; ZeroMemory(&pi, sizeof(pi));
    std::vector<wchar_t> mutableCmd(cmd.begin(), cmd.end());
    mutableCmd.push_back(0);
    if (!CreateProcessW(nullptr, mutableCmd.data(), nullptr, nullptr, FALSE,
                        CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
        err = L"启动 node 失败 (" + std::to_wstring(GetLastError()) + L")"; return false;
    }
    DWORD wait = WaitForSingleObject(pi.hProcess, 15 * 60 * 1000);
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
    if (wait == WAIT_TIMEOUT) { err = L"实测超时（15 分钟）"; return false; }
    if (GetFileAttributesW(jsonlOut.c_str()) == INVALID_FILE_ATTRIBUTES) {
        err = L"实测未产生结果文件 (exit " + std::to_wstring(code) + L")"; return false;
    }
    return true;
}

void applyDeepTestResults(const std::wstring& jsonl, std::vector<Block>& blocks, std::wstring& summary) {
    std::string raw;
    if (!readFileUtf8(jsonl, raw)) { summary = L"未找到深度实测结果: " + jsonl; return; }
    std::map<std::wstring, std::wstring> note;
    std::map<std::wstring, int> okCount, totalCount;
    size_t pos = 0;
    int lines = 0;
    while (pos < raw.size()) {
        size_t e = raw.find('\n', pos);
        std::string line = raw.substr(pos, (e == std::string::npos ? raw.size() : e) - pos);
        pos = (e == std::string::npos) ? raw.size() : e + 1;
        if (line.size() < 12) continue;
        JVal r; std::string jerr;
        if (!parseJson(line, r, jerr)) continue;
        if (r.get("__finished")) continue;
        std::wstring file = toWide(r.str("file"));
        if (file.empty()) continue;
        const JVal* res = r.get("results");
        int ok = 0, total = 0;
        std::wstring okList, firstHost;
        if (res && res->t == JVal::OBJ) {
            for (size_t i = 0; i < res->o.size(); ++i) {
                ++total;
                const JVal& rv = res->o[i].second;
                if (rv.str("verdict") == "OK") {
                    ++ok;
                    std::wstring k = toWide(res->o[i].first);
                    if (okList.size() < 70) okList += k + L" ";
                    if (firstHost.empty()) firstHost = toWide(rv.str("host"));
                }
            }
        }
        wchar_t buf[320];
        swprintf(buf, 320, L"实测 %d/%d 档 OK", ok, total);
        std::wstring nn = buf;
        if (ok > 0) {
            nn += L"：" + okList;
            if (!firstHost.empty()) nn += L"（" + firstHost + L"）";
        }
        note[file] = nn;
        okCount[file] = ok;
        totalCount[file] = total;
        ++lines;
    }
    int applied = 0;
    for (size_t i = 0; i < blocks.size(); ++i) {
        Block& b = blocks[i];
        std::wstring base = baseNameOf(b.srcFile);
        std::map<std::wstring, std::wstring>::iterator it = note.find(base);
        if (it == note.end()) {
            // 下载文件名形如 owner_repo__name.js，用后缀匹配
            for (std::map<std::wstring, std::wstring>::iterator k = note.begin(); k != note.end(); ++k) {
                if (base.size() > k->first.size() &&
                    base.compare(base.size() - k->first.size(), k->first.size(), k->first) == 0) {
                    it = k; break;
                }
            }
        }
        if (it == note.end()) continue;
        b.probeNote = it->second;
        b.probeOk = okCount[it->first];
        b.probeTotal = totalCount[it->first];
        if (!b.verdict.empty()) b.verdict += L"；";
        b.verdict += it->second;
        if (b.probeOk == 0) b.selected = false;
        ++applied;
    }
    summary = L"深度实测回填 " + std::to_wstring(applied) + L" 块（实测数据 " +
              std::to_wstring(lines) + L" 个源）";
}

} // namespace lsf
