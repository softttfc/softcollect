// lsf_ui.cpp —— 界面与交互（Win32 原生）
#include "lsf_core.h"
#include "lsf_json.h"
#include <commctrl.h>
#include <commdlg.h>
#include <shlobj.h>
#include <shellapi.h>
#include <algorithm>
#include <cstdio>
#include <atomic>

namespace lsf {
namespace ui {

// ---------------- 控件 ----
static HWND hMain = nullptr, hList = nullptr, hDetail = nullptr, hLog = nullptr, hStat = nullptr;
static HFONT hFont = nullptr;
static HANDLE g_thread = nullptr;
static std::wstring g_taskUrl;
static std::atomic<int> g_done(0), g_total(0);
static std::atomic<bool> g_cancel(false);
static bool g_filling = false;

enum {
    IDB_IMPORT = 1001, IDB_DIR, IDB_REMOVE, IDB_UP, IDB_DOWN,
    IDB_ALL, IDB_NONE, IDB_ANALYZE, IDB_DEDUP, IDB_PROBE, IDB_ALLINONE, IDB_MERGE,
    IDB_FETCH, IDB_DEEP,
    IDB_LIB, IDB_SELF, IDB_SET, IDB_ABOUT,
    IDC_LIST, IDC_DETAIL, IDC_LOG, IDC_STAT
};

#define WM_PROBE_PROGRESS (WM_APP + 11)
#define WM_TASK_DONE      (WM_APP + 12)
#define WM_TASK_LOG       (WM_APP + 13)

struct BtnDef { int id; const wchar_t* text; int w; };
static const BtnDef kBtns[] = {
    { IDB_IMPORT,  L"导入文件", 88 },
    { IDB_DIR,     L"导入目录", 88 },
    { IDB_REMOVE,  L"移除", 64 },
    { IDB_UP,      L"上移", 56 },
    { IDB_DOWN,    L"下移", 56 },
    { IDB_ALL,     L"全选", 56 },
    { IDB_NONE,    L"全不选", 64 },
    { IDB_ANALYZE, L"判定", 64 },
    { IDB_DEDUP,   L"去重", 64 },
    { IDB_PROBE,   L"诊断存活", 88 },
    { IDB_ALLINONE, L"一键处理", 80 },
    { IDB_MERGE,   L"合并输出", 80 },
    { IDB_FETCH,   L"联网搜集", 80 },
    { IDB_DEEP,    L"深度实测", 80 },
    { IDB_LIB,     L"更新库", 68 },
    { IDB_SELF,    L"检查更新", 76 },
    { IDB_SET,     L"设置", 52 },
    { IDB_ABOUT,   L"关于", 52 },
};
static const int kBtnCount = (int)(sizeof(kBtns) / sizeof(kBtns[0]));
static HWND hBtns[kBtnCount] = { 0 };

// ---------------- 工具 ----------------
static void setText(HWND h, const std::wstring& s) {
    SetWindowTextW(h, s.c_str());
}

static void updateStatus() {
    int total = (int)g.doc.blocks.size();
    int sel = 0;
    for (auto& b : g.doc.blocks) if (b.selected) ++sel;
    wchar_t buf[512];
    swprintf(buf, 512, L"  音源块 %d 个 / 已选 %d    ", total, sel);
    std::wstring s1 = buf;
    wchar_t buf2[512];
    swprintf(buf2, 512, L"  库 %s (%s)  ", g.lib.version.c_str(),
             g.lib.source == L"remote" ? L"远程" : (g.lib.source == L"cache" ? L"缓存" : L"内置"));
    std::wstring s2 = buf2;
    wchar_t buf3[256];
    swprintf(buf3, 256, L"  %s  ", g.online ? L"联网正常" : L"未联网/未校验");
    std::wstring s3 = buf3;
    if (hStat) {
        SendMessageW(hStat, SB_SETTEXTW, 0, (LPARAM)s1.c_str());
        SendMessageW(hStat, SB_SETTEXTW, 1, (LPARAM)s2.c_str());
        SendMessageW(hStat, SB_SETTEXTW, 2, (LPARAM)s3.c_str());
    }
}

static void refreshLog() {
    if (!hLog) return;
    std::wstring all;
    size_t from = g.log.size() > 400 ? g.log.size() - 400 : 0;
    for (size_t i = from; i < g.log.size(); ++i) { all += g.log[i]; all += L"\r\n"; }
    setText(hLog, all);
    SendMessageW(hLog, EM_SETSEL, (WPARAM)-1, (LPARAM)-1);
    SendMessageW(hLog, EM_SCROLLCARET, 0, 0);
}

static std::wstring platformsText(const Block& b) {
    std::wstring s;
    for (size_t i = 0; i < b.platforms.size(); ++i) { if (i) s += L","; s += b.platforms[i]; }
    return s;
}

static std::wstring aliveText(const Block& b) {
    if (b.probeTotal == 0) return b.probeNote.empty() ? L"-" : b.probeNote;
    return std::to_wstring(b.probeOk) + L"/" + std::to_wstring(b.probeTotal);
}

static std::wstring statusText(const Block& b) {
    if (b.isSystem) return L"系统";
    if (!b.dupNote.empty()) return b.enabled ? L"重复" : L"重复已排除";
    if (b.danger) return L"高危";
    if (b.probeTotal > 0) {
        if (b.probeOk == 0) return L"全失联";
        if (b.probeOk < b.probeTotal) return L"部分可用";
        return L"可用";
    }
    return L"待诊断";
}

static void refreshList() {
    if (!hList) return;
    g_filling = true;
    SendMessageW(hList, WM_SETREDRAW, FALSE, 0);
    ListView_DeleteAllItems(hList);
    for (size_t i = 0; i < g.doc.blocks.size(); ++i) {
        Block& b = g.doc.blocks[i];
        LVITEMW it; ZeroMemory(&it, sizeof(it));
        it.mask = LVIF_TEXT | LVIF_STATE | LVIF_PARAM;
        it.iItem = (int)i;
        it.stateMask = LVIS_STATEIMAGEMASK;
        it.state = INDEXTOSTATEIMAGEMASK(b.selected ? 2 : 1);
        it.lParam = (LPARAM)i;
        std::wstring idx = std::to_wstring(i + 1);
        it.pszText = (LPWSTR)idx.c_str();
        ListView_InsertItem(hList, &it);
        auto setCol = [&](int col, const std::wstring& s) {
            ListView_SetItemText(hList, (int)i, col, (LPWSTR)s.c_str());
        };
        setCol(0, std::to_wstring(i + 1));
        setCol(1, b.name);
        setCol(2, b.version);
        setCol(3, formatBytes(b.bytes));
        setCol(4, std::to_wstring(b.urlCount));
        setCol(5, platformsText(b));
        setCol(6, statusText(b));
        setCol(7, aliveText(b));
        setCol(8, b.dupNote);
    }
    SendMessageW(hList, WM_SETREDRAW, TRUE, 0);
    InvalidateRect(hList, nullptr, TRUE);
    g_filling = false;
    updateStatus();
}

static void showDetail(int idx) {
    if (!hDetail) return;
    if (idx < 0 || idx >= (int)g.doc.blocks.size()) { setText(hDetail, L"（未选择音源块）\r\n\r\n导入一个音源脚本后，在左侧点击任意一行查看该块的判定详情。"); return; }
    const Block& b = g.doc.blocks[idx];
    std::wstring s;
    wchar_t buf[600];
    s += L"名称      " + b.name + L"\r\n";
    s += L"版本      " + (b.version.empty() ? L"(无)" : b.version) + L"\r\n";
    s += L"源文件    " + b.srcFile + L"\r\n";
    swprintf(buf, 600, L"%u 字节 / %u 行\r\n", (unsigned)b.bytes, (unsigned)b.lines);
    s += L"体积      "; s += buf;
    s += L"SHA-256   " + b.sha + L"\r\n";
    s += L"平台      " + (b.platforms.empty() ? L"(未识别)" : platformsText(b)) + L"\r\n";
    swprintf(buf, 600, L"%u 个\r\n", (unsigned)b.urlCount);
    s += L"可测端点  ";
    s += (b.isSystem ? std::wstring(L"(系统段)\r\n") : std::wstring(buf));
    s += L"判定      " + b.verdict + L"\r\n";
    s += L"更新检查  " + std::wstring(b.hasUpdateCheck ? L"含（建议移除）" : L"无") + L"\r\n";
    s += L"上报链路  " + std::wstring(b.hasReport ? L"含（上报/IP 探测）" : L"无") + L"\r\n";
    if (b.danger) s += L"危险特征  " + b.dangerNote + L"\r\n";
    if (!b.dupNote.empty()) s += L"去重      " + b.dupNote + L"\r\n";
    s += L"存活      " + b.probeNote + L"\r\n";
    s += L"\r\n";
    if (!b.probeDetail.empty()) {
        s += L"----- 端点探测明细 -----\r\n";
        for (size_t i = 0; i < b.probeDetail.size(); ++i)
            s += L"  " + b.probeDetail[i].first + L"  ->  " + b.probeDetail[i].second + L"\r\n";
        s += L"\r\n";
    }
    if (!b.hosts.empty()) {
        s += L"----- 主机清单 (" + std::to_wstring(b.hosts.size()) + L") -----\r\n";
        for (size_t i = 0; i < b.hosts.size(); ++i) s += L"  " + b.hosts[i] + L"\r\n";
        s += L"\r\n";
    }
    if (g.lib.blocks.size()) {
        std::wstring lowName = lowerOf(b.name);
        for (auto& lb : g.lib.blocks) {
            if (lowerOf(lb.name) == lowName || (!lb.id.empty() && lowName.find(lowerOf(lb.id)) != std::wstring::npos)) {
                s += L"----- 库记录 -----\r\n";
                s += L"  库内部名称  " + lb.name + L"\r\n";
                s += L"  库版本      " + lb.version + L"\r\n";
                s += L"  状态        " + lb.status + L"\r\n";
                if (!lb.note.empty()) s += L"  备注        " + lb.note + L"\r\n";
                if (!lb.version.empty() && !b.version.empty()) {
                    int c = 0;
                    // 版本粗比较
                    if (lb.version != b.version) c = 1;
                    if (c) s += L"  提示        库内版本与本地版本不一致，可考虑更新\r\n";
                }
                break;
            }
        }
    }
    setText(hDetail, s);
    SendMessageW(hDetail, EM_SETSEL, 0, 0);
}

// ---------------- 导入 ----------------
static void renumber() {
    for (size_t i = 0; i < g.doc.blocks.size(); ++i) g.doc.blocks[i].id = (int)i + 1;
}

static void importPaths(const std::vector<std::wstring>& paths) {
    int added = 0, failed = 0;
    for (size_t i = 0; i < paths.size(); ++i) {
        Doc d;
        std::wstring err;
        if (!parseDocument(paths[i], d, err)) {
            logLine(L"导入失败 " + paths[i] + L"：" + err);
            ++failed;
            continue;
        }
        if (g.doc.preamble.empty()) g.doc.preamble = d.preamble;
        for (auto& b : d.blocks) {
            // 同一文件同一块重复导入则跳过（按 SHA 判断在判定阶段做，这里按名称+源文件）
            bool dup = false;
            for (auto& e : g.doc.blocks)
                if (e.name == b.name && e.srcFile == b.srcFile && e.version == b.version) { dup = true; break; }
            if (dup) continue;
            g.doc.blocks.push_back(b);
            ++added;
        }
        logLine(L"已导入 " + paths[i] + L"：识别 " + std::to_wstring(d.blocks.size()) + L" 段");
    }
    renumber();
    for (auto& b : g.doc.blocks) analyzeBlock(b, g.lib);
    refreshList();
    logLine(L"本次新增 " + std::to_wstring(added) + L" 个块，失败 " + std::to_wstring(failed) + L" 个文件");
    refreshLog();
    if (!g.doc.blocks.empty()) showDetail(0);
}

static void doImportFile() {
    wchar_t buf[8192] = { 0 };
    OPENFILENAMEW ofn; ZeroMemory(&ofn, sizeof(ofn));
    ofn.lStructSize = sizeof(ofn);
    ofn.hwndOwner = hMain;
    ofn.lpstrFilter = L"音源脚本 (*.js)\0*.js\0所有文件\0*.*\0";
    ofn.lpstrFile = buf;
    ofn.nMaxFile = 8192;
    ofn.Flags = OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_ALLOWMULTISELECT | OFN_HIDEREADONLY;
    if (!GetOpenFileNameW(&ofn)) return;
    std::vector<std::wstring> paths;
    std::wstring dir = buf;
    const wchar_t* p = buf + dir.size() + 1;
    if (*p == 0) paths.push_back(dir);
    else {
        while (*p) {
            std::wstring f = p;
            paths.push_back(dir + L"\\" + f);
            p += f.size() + 1;
        }
    }
    importPaths(paths);
}

static void doImportDir() {
    BROWSEINFOW bi; ZeroMemory(&bi, sizeof(bi));
    bi.hwndOwner = hMain;
    bi.lpszTitle = L"选择包含音源脚本的目录（递归扫描 *.js）";
    bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
    LPITEMIDLIST pidl = SHBrowseForFolderW(&bi);
    if (!pidl) return;
    wchar_t path[MAX_PATH] = { 0 };
    SHGetPathFromIDListW(pidl, path);
    CoTaskMemFree(pidl);
    std::wstring root = path;
    if (root.empty()) return;
    std::vector<std::wstring> files;
    std::wstring pattern = root + L"\\*.js";
    WIN32_FIND_DATAW fd;
    HANDLE h = FindFirstFileW(pattern.c_str(), &fd);
    if (h != INVALID_HANDLE_VALUE) {
        do {
            if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY))
                files.push_back(root + L"\\" + fd.cFileName);
        } while (FindNextFileW(h, &fd));
        FindClose(h);
    }
    if (files.empty()) { logLine(L"目录内没有 .js 文件: " + root); refreshLog(); return; }
    importPaths(files);
}

static std::vector<int> listSelection() {
    std::vector<int> out;
    if (!hList) return out;
    int i = -1;
    for (;;) {
        i = ListView_GetNextItem(hList, i, LVNI_SELECTED);
        if (i < 0) break;
        out.push_back(i);
    }
    return out;
}

// ---------------- 任务 ----------------
static void joinWorker() {
    if (g_thread) {
        WaitForSingleObject(g_thread, INFINITE);
        CloseHandle(g_thread);
        g_thread = nullptr;
    }
}

static DWORD WINAPI ProbeTask(LPVOID) {
    lsf::probeAll(g.doc.blocks, 6, 6000, 8, g_done, g_total, g_cancel);
    PostMessageW(hMain, WM_TASK_DONE, 2, 0);
    return 0;
}

static void startProbe() {
    if (!hMain) return;
    if (g.doc.blocks.empty()) {
        logLine(L"还没有导入音源：请先点「导入文件」选择 .js，或用「导入目录」批量加载");
        refreshLog(); updateStatus();
        return;
    }
    int sel = 0;
    for (auto& b : g.doc.blocks) if (b.selected && !b.isSystem) ++sel;
    if (sel == 0) {
        for (auto& b : g.doc.blocks) if (!b.isSystem) b.selected = true;
        refreshList();
        logLine(L"未勾选任何块，已自动全选后再诊断（左列勾选框可单独关闭某个源）");
        for (auto& b : g.doc.blocks) if (b.selected && !b.isSystem) ++sel;
        if (sel == 0) { logLine(L"没有可诊断的音源块"); refreshLog(); return; }
    }
    joinWorker();
    g_cancel = false;
    g_done = 0; g_total = sel;
    g.busy = true;
    updateStatus();
    logLine(L"开始诊断存活：每块最多 6 个端点，8 线程并发，单端 6 秒超时");
    refreshLog();
    g_thread = CreateThread(nullptr, 0, ProbeTask, nullptr, 0, nullptr);
}

static void doMerge() {
    int sel = 0;
    for (auto& b : g.doc.blocks) if (b.selected) ++sel;
    if (!sel) { logLine(L"没有勾选任何块，无法合并"); refreshLog(); return; }
    wchar_t buf[MAX_PATH] = { 0 };
    SYSTEMTIME st; GetLocalTime(&st);
    swprintf(buf, MAX_PATH, L"合并音源-%04d%02d%02d-%02d%02d.js", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute);
    OPENFILENAMEW ofn; ZeroMemory(&ofn, sizeof(ofn));
    ofn.lStructSize = sizeof(ofn);
    ofn.hwndOwner = hMain;
    ofn.lpstrFilter = L"音源脚本 (*.js)\0*.js\0所有文件\0*.*\0";
    ofn.lpstrFile = buf;
    ofn.nMaxFile = MAX_PATH;
    ofn.lpstrDefExt = L"js";
    ofn.Flags = OFN_EXPLORER | OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST;
    if (!GetSaveFileNameW(&ofn)) return;
    std::wstring err, summary;
    if (mergeDocument(g.doc, buf, err, summary)) {
        g.outPath = buf;
        logLine(summary);
        logLine(L"提示：合并后请在洛雪里导入该文件验证；如需去掉某个源的更新检查，可先用「判定」查看标记再移除该块。");
    } else {
        logLine(L"合并失败：" + err);
    }
    refreshLog();
    updateStatus();
}

static DWORD WINAPI LibUpdateTask(LPVOID) {
    std::wstring msg;
    bool ok = lsf::updateLibraryFromRemote(g.lib, g_taskUrl, msg, true);
    g.online = ok;
    lsf::logLine(L"[库] " + msg);
    PostMessageW(hMain, WM_TASK_DONE, ok ? 1 : 0, 0);
    return 0;
}

// ---------------- 联网搜集 / 深度实测 ----------------
static std::vector<std::wstring> g_fetchFiles;
static std::wstring g_deepJsonl;

static DWORD WINAPI FetchTask(LPVOID) {
    std::wstring outDir = lsf::exeDir() + L"\\cache\\remote";
    lsf::DiscoverStat st = lsf::discoverFromGithub(g.lib, outDir, g_done, g_total, g_cancel);
    lsf::logLine(st.note);
    g_fetchFiles = st.savedFiles;
    PostMessageW(hMain, WM_TASK_DONE, 4, 0);
    return 0;
}

static void doFetch() {
    if (g.lib.discoverRepos.empty()) {
        logLine(L"库里没有搜集仓库清单：请先「更新库」拉取带 discover.repos 的 library.json，或在「设置」里指定库文件。");
        refreshLog(); updateStatus();
        return;
    }
    joinWorker();
    g.busy = true; g_cancel = false;
    g_done = 0; g_total = (int)g.lib.discoverRepos.size();
    updateStatus();
    logLine(L"开始联网搜集：仓库 " + std::to_wstring(g.lib.discoverRepos.size()) +
            L" 个，单仓库最多 " + std::to_wstring(g.lib.discoverMaxPerRepo) +
            L" 个文件，总体上限 " + std::to_wstring(g.lib.discoverMaxFiles) + L" 个");
    refreshLog();
    g_thread = CreateThread(nullptr, 0, FetchTask, nullptr, 0, nullptr);
}

static std::wstring findTesterScript() {
    std::vector<std::wstring> cands;
    std::wstring d = lsf::exeDir();
    cands.push_back(d + L"\\scripts\\tester.js");
    cands.push_back(d + L"\\..\\scripts\\tester.js");
    cands.push_back(d + L"\\tester.js");
    for (size_t i = 0; i < cands.size(); ++i)
        if (GetFileAttributesW(cands[i].c_str()) != INVALID_FILE_ATTRIBUTES) return cands[i];
    return L"";
}

static DWORD WINAPI DeepTask(LPVOID) {
    std::wstring node = lsf::findNodeExe();
    if (node.empty()) {
        lsf::logLine(L"未找到 node.exe：深度实测需要本机安装 Node.js（其余功能不受影响）");
        PostMessageW(hMain, WM_TASK_DONE, 5, 0);
        return 0;
    }
    std::wstring tester = findTesterScript();
    if (tester.empty()) {
        lsf::logLine(L"未找到 tester.js：请把它放到 exe 同级 scripts\\ 目录");
        PostMessageW(hMain, WM_TASK_DONE, 5, 0);
        return 0;
    }
    std::wstring dir = lsf::exeDir() + L"\\cache\\remote";
    std::wstring out = lsf::exeDir() + L"\\cache\\deep-results.jsonl";
    DeleteFileW(out.c_str());
    lsf::logLine(L"深度实测：node=" + node);
    lsf::logLine(L"          脚本=" + tester);
    lsf::logLine(L"          目录=" + dir);
    std::wstring err;
    if (!lsf::runDeepTest(node, tester, dir, out, err)) lsf::logLine(err);
    g_deepJsonl = out;
    PostMessageW(hMain, WM_TASK_DONE, 5, 0);
    return 0;
}

static void doDeep() {
    joinWorker();
    g.busy = true; g_cancel = false;
    updateStatus();
    logLine(L"深度实测开始：真实歌曲 ID 取链 + Range 总长 + 音频魔数 + 码率门禁，逐源执行，耗时较长");
    refreshLog();
    g_thread = CreateThread(nullptr, 0, DeepTask, nullptr, 0, nullptr);
}

static void doUpdateLib() {
    if (g.lib.updateUrl.empty()) {
        logLine(L"当前库没有配置更新地址。点「设置」填入 library.json 的 URL 后即可远程动态更新。");
        refreshLog();
        return;
    }
    joinWorker();
    g.busy = true;
    g_taskUrl = g.lib.updateUrl;
    logLine(L"开始拉取远程库: " + g_taskUrl);
    refreshLog();
    g_thread = CreateThread(nullptr, 0, LibUpdateTask, nullptr, 0, nullptr);
}

static DWORD WINAPI SelfUpdateTask(LPVOID) {
    std::vector<std::pair<std::wstring, std::wstring>> h;
    std::vector<std::wstring> cand = lsf::splitUrls(g_taskUrl);
    std::wstring ver, url, sha;
    bool got = false;
    for (size_t i = 0; i < cand.size(); ++i) {
        HttpResult r = lsf::httpRequest(cand[i], L"GET", 10000, h);
        if (r.err != 0 || r.status != 200) {
            lsf::logLine(L"自身更新检查失败(源" + std::to_wstring(i + 1) + L")：状态 " +
                         std::to_wstring(r.status) + L" " + r.errMsg);
            continue;
        }
        std::wstring v2, u2, s2;
        if (!lsf::parseManifest(r.body, v2, u2, s2)) {
            lsf::logLine(L"manifest 解析失败（需要 version / url 字段）：" + cand[i]);
            continue;
        }
        ver = v2; url = u2; sha = s2; got = true;
        break;
    }
    if (!got) {
        lsf::logLine(L"所有 manifest 源均不可用");
        PostMessageW(hMain, WM_TASK_DONE, 0, 0);
        return 0;
    }
    if (lsf::verCmp(ver, g.selfVersion) <= 0) {
        lsf::logLine(L"已是最新版本 " + g.selfVersion);
        PostMessageW(hMain, WM_TASK_DONE, 0, 0);
        return 0;
    }
    lsf::logLine(L"发现新版本 " + ver + L"，开始下载");
    HttpResult d = lsf::httpRequest(url, L"GET", 60000, h);
    if (d.err != 0 || d.status != 200) {
        lsf::logLine(L"下载失败：状态 " + std::to_wstring(d.status));
        PostMessageW(hMain, WM_TASK_DONE, 0, 0);
        return 0;
    }
    std::wstring hex = lsf::sha256Hex(d.body);
    if (!sha.empty() && lsf::lowerOf(hex) != lsf::lowerOf(sha)) {
        lsf::logLine(L"下载校验失败（SHA 不符），已放弃");
        PostMessageW(hMain, WM_TASK_DONE, 0, 0);
        return 0;
    }
    wchar_t me[MAX_PATH] = { 0 };
    GetModuleFileNameW(nullptr, me, MAX_PATH);
    std::wstring exePath = me;
    std::wstring newPath = exePath + L".new";
    lsf::writeFileUtf8(newPath, d.body);
    std::wstring bat = lsf::appDataDir() + L"\\replace.bat";
    std::string script;
    script += "@echo off\r\n";
    script += "timeout /t 2 /nobreak >nul\r\n";
    script += "move /y \"" + lsf::toUtf8(newPath) + "\" \"" + lsf::toUtf8(exePath) + "\"\r\n";
    script += "start \"\" \"" + lsf::toUtf8(exePath) + "\"\r\n";
    script += "del \"%~f0\"\r\n";
    lsf::writeFileUtf8(bat, script);
    lsf::logLine(L"新版本已下载，确认后自动替换并重启");
    PostMessageW(hMain, WM_TASK_DONE, 3, 0);
    return 0;
}

static void doSelfUpdate() {
    if (g.lib.manifestUrl.empty()) {
        logLine(L"未配置自身更新地址（设置里填 manifest.json 的 URL，多个源用 | 分隔）。");
        refreshLog();
        return;
    }
    joinWorker();
    g_taskUrl = g.lib.manifestUrl;
    logLine(L"检查工具自身更新: " + g_taskUrl);
    refreshLog();
    g_thread = CreateThread(nullptr, 0, SelfUpdateTask, nullptr, 0, nullptr);
}



// ---------------- 设置（自建输入框） ----------------
struct InputCtx { bool ok; std::wstring val; HWND edit; const wchar_t* hint; };

static LRESULT CALLBACK InputProc(HWND h, UINT m, WPARAM w, LPARAM l) {
    InputCtx* c = (InputCtx*)GetWindowLongPtrW(h, GWLP_USERDATA);
    switch (m) {
    case WM_CREATE: {
        CREATESTRUCTW* cs = (CREATESTRUCTW*)l;
        c = (InputCtx*)cs->lpCreateParams;
        SetWindowLongPtrW(h, GWLP_USERDATA, (LONG_PTR)c);
        c->edit = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"", WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL,
                                  12, 40, cs->cx - 40, 26, h, (HMENU)1, GetModuleHandleW(nullptr), nullptr);
        SendMessageW(c->edit, WM_SETFONT, (WPARAM)hFont, TRUE);
        SetWindowTextW(c->edit, c->val.c_str());
        HWND st = CreateWindowW(L"STATIC", c->hint, WS_CHILD | WS_VISIBLE, 12, 14, cs->cx - 24, 20, h, (HMENU)2, GetModuleHandleW(nullptr), nullptr);
        SendMessageW(st, WM_SETFONT, (WPARAM)hFont, TRUE);
        HWND b1 = CreateWindowW(L"BUTTON", L"确定", WS_CHILD | WS_VISIBLE | BS_DEFPUSHBUTTON, cs->cx - 200, 78, 84, 28, h, (HMENU)IDOK, GetModuleHandleW(nullptr), nullptr);
        HWND b2 = CreateWindowW(L"BUTTON", L"取消", WS_CHILD | WS_VISIBLE, cs->cx - 108, 78, 84, 28, h, (HMENU)IDCANCEL, GetModuleHandleW(nullptr), nullptr);
        SendMessageW(b1, WM_SETFONT, (WPARAM)hFont, TRUE);
        SendMessageW(b2, WM_SETFONT, (WPARAM)hFont, TRUE);
        SetFocus(c->edit);
        SendMessageW(c->edit, EM_SETSEL, 0, -1);
        return 0;
    }
    case WM_COMMAND:
        if (LOWORD(w) == IDOK) {
            wchar_t buf[4096] = { 0 };
            GetWindowTextW(c->edit, buf, 4096);
            c->val = buf;
            c->ok = true;
            DestroyWindow(h);
            return 0;
        }
        if (LOWORD(w) == IDCANCEL) { c->ok = false; DestroyWindow(h); return 0; }
        break;
    case WM_CLOSE:
        c->ok = false;
        DestroyWindow(h);
        return 0;
    }
    return DefWindowProcW(h, m, w, l);
}

static bool askText(HWND parent, const wchar_t* title, const wchar_t* hint, std::wstring& val) {
    WNDCLASSW wc; ZeroMemory(&wc, sizeof(wc));
    wc.lpfnWndProc = InputProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1);
    wc.lpszClassName = L"LSFInput";
    RegisterClassW(&wc);
    InputCtx c; c.ok = false; c.val = val; c.hint = hint; c.edit = nullptr;
    RECT r; GetWindowRect(parent, &r);
    HWND h = CreateWindowExW(WS_EX_DLGMODALFRAME, L"LSFInput", title,
                             WS_POPUP | WS_CAPTION | WS_SYSMENU | WS_VISIBLE,
                             r.left + 180, r.top + 140, 640, 150, parent, nullptr, GetModuleHandleW(nullptr), &c);
    if (!h) return false;
    SetWindowLongPtrW(h, GWLP_USERDATA, (LONG_PTR)&c);
    EnableWindow(parent, FALSE);
    MSG msg;
    while (IsWindow(h) && GetMessageW(&msg, nullptr, 0, 0)) {
        if (!IsDialogMessageW(h, &msg)) { TranslateMessage(&msg); DispatchMessageW(&msg); }
    }
    EnableWindow(parent, TRUE);
    SetForegroundWindow(parent);
    if (c.ok) val = c.val;
    return c.ok;
}

static void doSettings() {
    std::wstring url = g.lib.updateUrl;
    if (askText(hMain, L"库更新地址", L"library.json 的 URL（留空则只使用内置库）", url)) {
        g.lib.updateUrl = url;
        lsf::saveSettings(g.lib);
        logLine(L"库更新地址已设为：" + (url.empty() ? std::wstring(L"(空)") : url));
    }
    std::wstring mu = g.lib.manifestUrl;
    if (askText(hMain, L"自身更新地址", L"manifest.json 的 URL（用于 exe 自身更新）", mu)) {
        g.lib.manifestUrl = mu;
        lsf::saveSettings(g.lib);
        logLine(L"自身更新地址已设为：" + (mu.empty() ? std::wstring(L"(空)") : mu));
    }
    refreshLog();
    updateStatus();
}

static void doAbout() {
    std::wstring s;
    s += L"LX Source Forge  " + g.selfVersion + L"\n\n";
    s += L"洛雪音源离线工坊：导入音源脚本后可直接完成\n";
    s += L"分段识别、结构判定、重复清理、端点存活诊断、\n";
    s += L"多源合并输出，以及音源库与工具本体的联网更新。\n\n";
    s += L"库版本：" + g.lib.version + L"\n";
    s += L"库来源：" + g.lib.source + L"\n";
    s += L"库条目：" + std::to_wstring(g.lib.blocks.size()) + L" 个音源 / " + std::to_wstring(g.lib.endpoints.size()) + L" 个端点\n";
    s += L"库 SHA：" + g.lib.sha.substr(0, 24) + L"\n\n";
    s += L"配置文件：" + appDataDir() + L"\\settings.ini\n";
    MessageBoxW(hMain, s.c_str(), L"关于 LX Source Forge", MB_OK | MB_ICONINFORMATION);
}

// ---------------- 布局 ----------------
static void layout(HWND h) {
    RECT rc; GetClientRect(h, &rc);
    int W = rc.right, H = rc.bottom;
    int x = 8, y = 8, bh = 30;
    for (int i = 0; i < kBtnCount; ++i) {
        if (x + kBtns[i].w > W - 10 && x > 8) { x = 8; y += bh + 6; }
        if (hBtns[i]) MoveWindow(hBtns[i], x, y, kBtns[i].w, bh, TRUE);
        x += kBtns[i].w + 6;
    }
    int top = y + bh + 8;
    int statH = 24;
    int logH = 150;
    int sideW = W > 980 ? (int)(W * 0.36) : 340;
    int listW = W - sideW - 24;
    if (listW < 320) listW = 320;
    if (hStat) MoveWindow(hStat, 0, H - statH, W, statH, TRUE);
    int bodyH = H - top - statH - logH - 16;
    if (bodyH < 120) bodyH = 120;
    if (hList) MoveWindow(hList, 8, top, listW, bodyH, TRUE);
    if (hDetail) MoveWindow(hDetail, 8 + listW + 8, top, sideW, bodyH, TRUE);
    int logY = top + bodyH + 8;
    if (hLog) MoveWindow(hLog, 8, logY, W - 16, H - statH - logY - 4, TRUE);
}

// ---------------- 窗口过程 ----------------
static LRESULT CALLBACK WndProc(HWND h, UINT msg, WPARAM w, LPARAM l) {
    switch (msg) {
    case WM_CREATE: {
        hFont = CreateFontW(-13, 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET,
                            OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                            DEFAULT_PITCH, L"Microsoft YaHei UI");
        HINSTANCE inst = GetModuleHandleW(nullptr);
        for (int i = 0; i < kBtnCount; ++i) {
            hBtns[i] = CreateWindowW(L"BUTTON", kBtns[i].text, WS_CHILD | WS_VISIBLE | BS_PUSHBUTTON,
                                     0, 0, 10, 10, h, (HMENU)(INT_PTR)kBtns[i].id, inst, nullptr);
            SendMessageW(hBtns[i], WM_SETFONT, (WPARAM)hFont, TRUE);
        }
        hList = CreateWindowExW(WS_EX_CLIENTEDGE, WC_LISTVIEWW, L"",
                                WS_CHILD | WS_VISIBLE | LVS_REPORT | LVS_SHOWSELALWAYS | LVS_SINGLESEL,
                                0, 0, 10, 10, h, (HMENU)IDC_LIST, inst, nullptr);
        ListView_SetExtendedListViewStyle(hList, LVS_EX_FULLROWSELECT | LVS_EX_GRIDLINES | LVS_EX_CHECKBOXES | LVS_EX_DOUBLEBUFFER);
        SendMessageW(hList, WM_SETFONT, (WPARAM)hFont, TRUE);
        struct Col { const wchar_t* t; int w; };
        static const Col cols[] = {
            { L"#", 40 }, { L"名称", 220 }, { L"版本", 90 }, { L"体积", 80 },
            { L"端点", 52 }, { L"平台", 110 }, { L"状态", 90 }, { L"存活", 80 }, { L"去重/备注", 220 }
        };
        for (int i = 0; i < (int)(sizeof(cols) / sizeof(cols[0])); ++i) {
            LVCOLUMNW c; ZeroMemory(&c, sizeof(c));
            c.mask = LVCF_TEXT | LVCF_WIDTH | LVCF_SUBITEM;
            c.pszText = (LPWSTR)cols[i].t;
            c.cx = cols[i].w;
            c.iSubItem = i;
            ListView_InsertColumn(hList, i, &c);
        }
        hDetail = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"",
                                  WS_CHILD | WS_VISIBLE | ES_MULTILINE | ES_READONLY | WS_VSCROLL | WS_HSCROLL,
                                  0, 0, 10, 10, h, (HMENU)IDC_DETAIL, inst, nullptr);
        SendMessageW(hDetail, WM_SETFONT, (WPARAM)hFont, TRUE);
        hLog = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"",
                               WS_CHILD | WS_VISIBLE | ES_MULTILINE | ES_READONLY | WS_VSCROLL,
                               0, 0, 10, 10, h, (HMENU)IDC_LOG, inst, nullptr);
        SendMessageW(hLog, WM_SETFONT, (WPARAM)hFont, TRUE);
        hStat = CreateWindowExW(0, STATUSCLASSNAMEW, L"", WS_CHILD | WS_VISIBLE | SBARS_SIZEGRIP,
                                0, 0, 10, 10, h, (HMENU)IDC_STAT, inst, nullptr);
        SendMessageW(hStat, WM_SETFONT, (WPARAM)hFont, TRUE);
        int parts[4];
        RECT rc; GetClientRect(h, &rc);
        parts[0] = (int)(rc.right * 0.34);
        parts[1] = (int)(rc.right * 0.68);
        parts[2] = rc.right - 60;
        parts[3] = -1;
        SendMessageW(hStat, SB_SETPARTS, 4, (LPARAM)parts);
        layout(h);
        showDetail(-1);
        logLine(L"LX Source Forge " + g.selfVersion + L" 已启动");
        logLine(L"库：" + g.lib.version + L"（来源 " + g.lib.source + L"，" + std::to_wstring(g.lib.blocks.size()) + L" 条音源记录）");
        logLine(L"用法：导入文件 → 判定 → 去重 → 诊断存活 → 合并输出。库可通过「设置」填 URL 后远程更新。");
        refreshLog();
        updateStatus();
        return 0;
    }
    case WM_SIZE:
        layout(h);
        return 0;
    case WM_GETMINMAXINFO: {
        MINMAXINFO* mm = (MINMAXINFO*)l;
        mm->ptMinTrackSize.x = 920;
        mm->ptMinTrackSize.y = 560;
        return 0;
    }
    case WM_COMMAND: {
        int id = LOWORD(w);
        switch (id) {
        case IDB_IMPORT: doImportFile(); return 0;
        case IDB_DIR: doImportDir(); return 0;
        case IDB_REMOVE: {
            auto sel = listSelection();
            if (sel.empty()) return 0;
            std::sort(sel.rbegin(), sel.rend());
            for (int i : sel) if (i >= 0 && i < (int)g.doc.blocks.size()) g.doc.blocks.erase(g.doc.blocks.begin() + i);
            renumber();
            refreshList();
            showDetail(-1);
            logLine(L"已移除 " + std::to_wstring(sel.size()) + L" 个块");
            refreshLog();
            return 0;
        }
        case IDB_UP:
        case IDB_DOWN: {
            auto sel = listSelection();
            if (sel.size() != 1) { logLine(L"请先选中一行再上下移动"); refreshLog(); return 0; }
            int i = sel[0];
            int j = (id == IDB_UP) ? i - 1 : i + 1;
            if (j < 0 || j >= (int)g.doc.blocks.size()) return 0;
            std::swap(g.doc.blocks[i], g.doc.blocks[j]);
            renumber();
            refreshList();
            ListView_SetItemState(hList, j, LVIS_SELECTED | LVIS_FOCUSED, LVIS_SELECTED | LVIS_FOCUSED);
            showDetail(j);
            return 0;
        }
        case IDB_ALL:
        case IDB_NONE: {
            for (auto& b : g.doc.blocks) b.selected = (id == IDB_ALL);
            refreshList();
            return 0;
        }
        case IDB_ANALYZE: {
            if (g.doc.blocks.empty()) {
                logLine(L"还没有导入音源：请先点「导入文件」选择 .js，或用「导入目录」批量加载");
                refreshLog(); updateStatus();
                return 0;
            }
            logLine(L"开始判定 " + std::to_wstring(g.doc.blocks.size()) + L" 块...");
            refreshLog();
            int upd = 0, rep = 0, dg = 0, off = 0;
            for (auto& b : g.doc.blocks) {
                analyzeBlock(b, g.lib);
                if (b.hasUpdateCheck) ++upd;
                if (b.hasReport) ++rep;
                if (b.danger) ++dg;
                if (b.verdict.find(L"已停用") != std::wstring::npos) ++off;
            }
            refreshList();
            ListView_SetItemState(hList, 0, LVIS_SELECTED | LVIS_FOCUSED, LVIS_SELECTED | LVIS_FOCUSED);
            ListView_EnsureVisible(hList, 0, FALSE);
            showDetail(0);
            logLine(L"判定完成：共 " + std::to_wstring(g.doc.blocks.size()) + L" 块；含更新检查 " +
                    std::to_wstring(upd) + L" 块（已停用 " + std::to_wstring(off) + L"），含上报 " +
                    std::to_wstring(rep) + L" 块，高危 " + std::to_wstring(dg) + L" 块。结果见「状态/判定」列与上方详情。");
            refreshLog();
            updateStatus();
            return 0;
        }
        case IDB_ALLINONE: {
            if (g.doc.blocks.empty()) {
                logLine(L"还没有导入音源：请先点「导入文件」选择 .js，或用「导入目录」批量加载");
                refreshLog(); updateStatus();
                return 0;
            }
            for (auto& b : g.doc.blocks) analyzeBlock(b, g.lib);
            refreshList();
            logLine(L"一键处理 1/3：判定完成，共 " + std::to_wstring(g.doc.blocks.size()) + L" 块");
            { std::wstring dr; dedupBlocks(g.doc, dr); refreshList(); logLine(L"一键处理 2/3：" + dr); }
            logLine(L"一键处理 3/3：开始诊断存活");
            refreshLog(); updateStatus();
            startProbe();
            return 0;
        }
        case IDB_DEDUP: {
            std::wstring rep;
            dedupBlocks(g.doc, rep);
            refreshList();
            logLine(rep);
            refreshLog();
            return 0;
        }
        case IDB_PROBE: startProbe(); return 0;
        case IDB_MERGE: doMerge(); return 0;
        case IDB_FETCH: doFetch(); return 0;
        case IDB_DEEP: doDeep(); return 0;
        case IDB_LIB: doUpdateLib(); return 0;
        case IDB_SELF: doSelfUpdate(); return 0;
        case IDB_SET: doSettings(); return 0;
        case IDB_ABOUT: doAbout(); return 0;
        }
        return 0;
    }
    case WM_NOTIFY: {
        LPNMHDR nh = (LPNMHDR)l;
        if (nh->idFrom == IDC_LIST) {
            if (nh->code == LVN_ITEMCHANGED) {
                LPNMLISTVIEW nv = (LPNMLISTVIEW)l;
                if (g_filling) return 0;
                if ((nv->uChanged & LVIF_STATE) && ((nv->uNewState ^ nv->uOldState) & LVIS_STATEIMAGEMASK)) {
                    int checked = (nv->uNewState >> 12) == 2 ? 1 : 0;
                    if (nv->iItem >= 0 && nv->iItem < (int)g.doc.blocks.size()) {
                        g.doc.blocks[nv->iItem].selected = checked != 0;
                        updateStatus();
                    }
                }
                if ((nv->uChanged & LVIF_STATE) && (nv->uNewState & LVIS_SELECTED)) {
                    if (nv->iItem >= 0) showDetail(nv->iItem);
                }
                return 0;
            }
        }
        return 0;
    }
    case WM_PROBE_PROGRESS: {
        wchar_t b[128];
        swprintf(b, 128, L"  诊断中 %d/%d  ", (int)w, (int)l);
        SendMessageW(hStat, SB_SETTEXTW, 0, (LPARAM)b);
        return 0;
    }
    case WM_TASK_DONE: {
        int kind = (int)w;
        g.busy = false;
        joinWorker();
        if (kind == 2) {
            refreshList();
            logLine(L"存活诊断完成：结果见「存活」列（2xx/206=可达，403=需鉴权，5xx=异常，超时=不可达）");
            refreshLog();
        } else if (kind == 1) {
            refreshList();
            refreshLog();
        } else if (kind == 4) {
            refreshList();
            if (!g_fetchFiles.empty()) {
                logLine(L"搜集完成，正在把 " + std::to_wstring(g_fetchFiles.size()) + L" 个新源载入列表…");
                std::vector<std::wstring> files = g_fetchFiles;
                g_fetchFiles.clear();
                importPaths(files);
                std::vector<std::wstring> dlogs;
                lsf::dedupByBackend(g.doc.blocks, dlogs);
                for (size_t i = 0; i < dlogs.size(); ++i) logLine(dlogs[i]);
                if (dlogs.empty()) logLine(L"后端去重：未发现共用同一批 API 的重复源");
                refreshList();
            } else {
                logLine(L"搜集没有新增文件（可能已存在或全部下载失败，见上方日志）");
            }
            refreshLog();
        } else if (kind == 5) {
            std::wstring sd;
            lsf::applyDeepTestResults(g_deepJsonl, g.doc.blocks, sd);
            refreshList();
            logLine(sd);
            logLine(L"实测无 OK 档的源已自动取消勾选，可直接「合并输出」");
            refreshLog();
        } else if (kind == 3) {
            refreshLog();
            if (MessageBoxW(hMain, L"新版本已下载完成。\n现在退出本程序以完成替换并自动重启？", L"自身更新",
                            MB_YESNO | MB_ICONQUESTION) == IDYES) {
                std::wstring bat = appDataDir() + L"\\replace.bat";
                ShellExecuteW(nullptr, L"open", bat.c_str(), nullptr, nullptr, SW_HIDE);
                PostMessageW(hMain, WM_CLOSE, 0, 0);
            }
        } else {
            refreshLog();
        }
        updateStatus();
        return 0;
    }
    case WM_CLOSE: {
        g_cancel = true;
        joinWorker();
        DestroyWindow(h);
        return 0;
    }
    case WM_DESTROY:
        logFlush();
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(h, msg, w, l);
}

void uiImportPaths(const std::vector<std::wstring>& v) { importPaths(v); }
void uiRunAnalyze() {
    if (g.doc.blocks.empty()) return;
    for (auto& b : g.doc.blocks) analyzeBlock(b, g.lib);
    refreshList(); showDetail(0);
    logLine(L"自动判定完成，可点\u300c\u4e00\u952e\u5904\u7406\u300d跑完去重与诊断");
    refreshLog(); updateStatus();
}


} // namespace ui

// 供 ui 内部调用
void saveSettings(const Library& lib) {
    std::string s;
    s += "[library]\n";
    s += "updateUrl=" + toUtf8(lib.updateUrl) + "\n";
    s += "manifestUrl=" + toUtf8(lib.manifestUrl) + "\n";
    s += "[app]\n";
    s += "version=" + toUtf8(g.selfVersion) + "\n";
    writeFileUtf8(appDataDir() + L"\\settings.ini", s);
}

void loadSettings(Library& lib) {
    std::string raw;
    if (!readFileUtf8(appDataDir() + L"\\settings.ini", raw)) return;
    std::vector<std::wstring> lines;
    {
        std::wstring w = toWide(raw);
        size_t i = 0;
        while (i <= w.size()) {
            size_t j = w.find(L'\n', i);
            std::wstring line = (j == std::wstring::npos) ? w.substr(i) : w.substr(i, j - i);
            if (!line.empty() && line.back() == L'\r') line.pop_back();
            lines.push_back(line);
            if (j == std::wstring::npos) break;
            i = j + 1;
        }
    }
    for (auto& l : lines) {
        size_t p = l.find(L'=');
        if (p == std::wstring::npos) continue;
        std::wstring k = l.substr(0, p), v = l.substr(p + 1);
        if (k == L"updateUrl") lib.updateUrl = v;
        else if (k == L"manifestUrl") lib.manifestUrl = v;
    }
    // 若库自带地址为空，则用配置补上
    if (lib.updateUrl.empty()) {
        for (auto& l : lines) {
            if (l.find(L"updateUrl=") == 0) lib.updateUrl = l.substr(10);
        }
    }
}

bool parseManifest(const std::string& json, std::wstring& ver, std::wstring& url, std::wstring& sha) {
    JVal root;
    std::string e;
    if (!parseJson(json, root, e)) return false;
    if (root.t != JVal::OBJ) return false;
    ver = toWide(root.str("version", ""));
    url = toWide(root.str("url", ""));
    sha = toWide(root.str("sha256", ""));
    if (ver.empty() || url.empty()) return false;
    return true;
}

} // namespace lsf

namespace lsf { namespace ui { void uiImportPaths(const std::vector<std::wstring>& v); void uiRunAnalyze(); } }
static std::vector<std::wstring> g_startPaths;

// ---------------- 入口 ----------------
int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, LPWSTR, int) {
    using namespace lsf;
    {
        int argc = 0;
        LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
        if (argv) {
            std::wstring a1 = argc >= 2 ? argv[1] : L"";
            if (a1 == L"--updatelib") {
                std::wstring urls = argc >= 3 ? argv[2] : L"";
                std::wstring rep = argc >= 4 ? argv[3] : (appDataDir() + L"\\updatelib.txt");
                Library lb = builtinLibrary();
                Library c3; std::wstring e3;
                if (loadLibrary(appDataDir() + L"\\library.json", c3, e3)) lb = c3;
                if (urls.empty()) urls = lb.updateUrl;
                std::wstring msg;
                bool ok = updateLibraryFromRemote(lb, urls, msg, true);
                writeFileUtf8(rep, std::string(ok ? "OK " : "FAIL ") + toUtf8(msg) + "\n");
                LocalFree(argv);
                return ok ? 0 : 1;
            }
            if (a1 == L"--exportlib") {
                std::wstring dst = argc >= 3 ? argv[2] : (appDataDir() + L"\\library.json");
                Library lb = builtinLibrary();
                Library cached2; std::wstring e2;
                if (loadLibrary(appDataDir() + L"\\library.json", cached2, e2)) lb = cached2;
                { Library defLib = builtinLibrary(); if (lb.updateUrl.empty()) lb.updateUrl = defLib.updateUrl; if (lb.manifestUrl.empty()) lb.manifestUrl = defLib.manifestUrl; }
                bool ok = exportLibraryTo(lb, dst);
                LocalFree(argv);
                return ok ? 0 : 2;
            }
            if (a1 == L"--fetch") {
                // 命令行联网搜集（用于无人值守/脚本化验证）
                std::wstring outDir = argc >= 3 ? argv[2] : (exeDir() + L"\\cache\\remote");
                std::wstring rep = argc >= 4 ? argv[3] : (appDataDir() + L"\\fetch.txt");
                Library lb = builtinLibrary();
                Library c0; std::wstring e0;
                if (loadLibrary(appDataDir() + L"\\library.json", c0, e0)) {
                    if (c0.updateUrl.empty()) c0.updateUrl = lb.updateUrl;
                    if (c0.manifestUrl.empty()) c0.manifestUrl = lb.manifestUrl;
                    if (c0.discoverRepos.empty()) {
                        c0.discoverRepos = lb.discoverRepos;
                        c0.discoverMaxFiles = lb.discoverMaxFiles;
                        c0.discoverMaxPerRepo = lb.discoverMaxPerRepo;
                        c0.discoverMaxKB = lb.discoverMaxKB;
                    }
                    lb = c0;
                }
                std::atomic<int> dn(0), tt(0);
                std::atomic<bool> cc(false);
                DiscoverStat st = discoverFromGithub(lb, outDir, dn, tt, cc);
                std::wstring outMsg = st.note + L"\n";
                for (size_t i = 0; i < st.savedFiles.size(); ++i) outMsg += st.savedFiles[i] + L"\n";
                writeFileUtf8(rep, toUtf8(outMsg));
                LocalFree(argv);
                return st.saved > 0 ? 0 : 3;
            }
            if (a1 == L"--deep") {
                // 命令行深度实测：--deep <源目录> <结果jsonl>
                std::wstring dir = argc >= 3 ? argv[2] : (exeDir() + L"\\cache\\remote");
                std::wstring out = argc >= 4 ? argv[3] : (exeDir() + L"\\cache\\deep-results.jsonl");
                std::wstring node = findNodeExe();
                std::wstring tester = exeDir() + L"\\scripts\\tester.js";
                if (GetFileAttributesW(tester.c_str()) == INVALID_FILE_ATTRIBUTES)
                    tester = exeDir() + L"\\..\\scripts\\tester.js";
                std::wstring err;
                bool ok = runDeepTest(node, tester, dir, out, err);
                if (!ok) writeFileUtf8(appDataDir() + L"\\deep.txt", toUtf8(err));
                LocalFree(argv);
                return ok ? 0 : 4;
            }
            if (a1 == L"--dedup") {
                // 命令行后端去重：--dedup <源目录> <报告>
                std::wstring dir = argc >= 3 ? argv[2] : (exeDir() + L"\\cache\\remote");
                std::wstring rep = argc >= 4 ? argv[3] : (appDataDir() + L"\\dedup.txt");
                Library lb = builtinLibrary();
                Library c1; std::wstring e1;
                if (loadLibrary(appDataDir() + L"\\library.json", c1, e1)) {
                    if (c1.dangerTokens.empty()) { c1.dangerTokens = lb.dangerTokens; }
                    if (c1.updateTokens.empty()) { c1.updateTokens = lb.updateTokens; }
                    if (c1.reportTokens.empty()) { c1.reportTokens = lb.reportTokens; }
                    lb = c1;
                }
                std::vector<Block> blocks;
                WIN32_FIND_DATAW fd;
                std::wstring pat = dir + L"\\*.js";
                HANDLE hf = FindFirstFileW(pat.c_str(), &fd);
                if (hf != INVALID_HANDLE_VALUE) {
                    do {
                        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) continue;
                        std::wstring p = dir + L"\\" + fd.cFileName;
                        std::string raw;
                        if (!readFileUtf8(p, raw)) continue;
                        Block b;
                        b.name = fd.cFileName;
                        b.srcFile = fd.cFileName;
                        b.bytes = raw.size();
                        b.code = toWide(raw);
                        analyzeBlock(b, lb);
                        blocks.push_back(b);
                    } while (FindNextFileW(hf, &fd));
                    FindClose(hf);
                }
                std::vector<std::wstring> dlogs;
                dedupByBackend(blocks, dlogs);
                std::wstring out;
                int kept = 0, danger = 0;
                for (size_t i = 0; i < blocks.size(); ++i) {
                    if (blocks[i].selected) ++kept;
                    if (blocks[i].danger) ++danger;
                }
                out += L"输入 " + std::to_wstring(blocks.size()) + L" 个源，后端去重后保留 " +
                       std::to_wstring(kept) + L" 个；高危标记 " + std::to_wstring(danger) + L" 个\n";
                for (size_t i = 0; i < dlogs.size(); ++i) out += dlogs[i] + L"\n";
                out += L"\n保留清单（按后端主机数排序）:\n";
                std::vector<size_t> idx;
                for (size_t i = 0; i < blocks.size(); ++i) if (blocks[i].selected) idx.push_back(i);
                std::stable_sort(idx.begin(), idx.end(), [&](size_t a, size_t b) {
                    return blocks[a].hosts.size() > blocks[b].hosts.size();
                });
                for (size_t i = 0; i < idx.size(); ++i) {
                    const Block& b = blocks[idx[i]];
                    wchar_t line[512];
                    swprintf(line, 512, L"  %-58ls hosts=%2d urls=%3d %ls%ls%ls",
                             b.name.size() > 56 ? (b.name.substr(0, 56) + L"..").c_str() : b.name.c_str(),
                             (int)b.hosts.size(), (int)b.urlCount,
                             b.danger ? L"[高危] " : L"",
                             b.hasUpdateCheck ? L"[含更新] " : L"",
                             b.hosts.empty() ? L"[未解析出端点]" : L"");
                    out += std::wstring(line) + L"\n";
                }
                writeFileUtf8(rep, toUtf8(out));
                LocalFree(argv);
                return 0;
            }
            if (!a1.empty() && a1[0] != L'-') {
                for (int i = 1; i < argc; ++i) g_startPaths.push_back(argv[i]);
            }
            if (a1 == L"--selftest") {
                std::wstring target = argc >= 3 ? argv[2] : L"";
                std::wstring rep = argc >= 4 ? argv[3] : (appDataDir() + L"\\selftest.txt");
                int rc = selfTest(target, rep);
                LocalFree(argv);
                return rc;
            }
            LocalFree(argv);
        }
    }
    SetProcessDPIAware();
    INITCOMMONCONTROLSEX icc; icc.dwSize = sizeof(icc); icc.dwICC = ICC_LISTVIEW_CLASSES | ICC_BAR_CLASSES | ICC_STANDARD_CLASSES;
    InitCommonControlsEx(&icc);
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

    g.lib = builtinLibrary();
    Library cached;
    std::wstring err;
    if (loadLibrary(appDataDir() + L"\\library.json", cached, err)) {
        // 保留内置的默认地址（若缓存没写）
        if (cached.updateUrl.empty()) cached.updateUrl = g.lib.updateUrl;
        if (cached.manifestUrl.empty()) cached.manifestUrl = g.lib.manifestUrl;
        // 旧缓存可能没有搜集清单，用内置补全
        if (cached.discoverRepos.empty()) {
            cached.discoverRepos = g.lib.discoverRepos;
            cached.discoverMaxFiles = g.lib.discoverMaxFiles;
            cached.discoverMaxPerRepo = g.lib.discoverMaxPerRepo;
            cached.discoverMaxKB = g.lib.discoverMaxKB;
        }
        g.lib = cached;
    }
    g.lib.source = g.lib.source.empty() ? L"builtin" : g.lib.source;
    loadSettings(g.lib);

    WNDCLASSEXW wc; ZeroMemory(&wc, sizeof(wc));
    wc.cbSize = sizeof(wc);
    wc.style = CS_HREDRAW | CS_VREDRAW;
    wc.lpfnWndProc = ui::WndProc;
    wc.hInstance = inst;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
    wc.lpszClassName = L"LXSourceForgeWnd";
    wc.hIcon = LoadIconW(nullptr, IDI_APPLICATION);
    RegisterClassExW(&wc);

    HWND h = CreateWindowExW(0, L"LXSourceForgeWnd", L"LX Source Forge  ·  洛雪音源工坊",
                             WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, 1280, 800,
                             nullptr, nullptr, inst, nullptr);
    if (!h) return 1;
    if (!g_startPaths.empty()) {
        std::vector<std::wstring> pv;
        for (size_t si = 0; si < g_startPaths.size(); ++si) {
            std::wstring p = g_startPaths[si];
            DWORD at = GetFileAttributesW(p.c_str());
            if (at != INVALID_FILE_ATTRIBUTES && (at & FILE_ATTRIBUTE_DIRECTORY)) {
                WIN32_FIND_DATAW fd; HANDLE hf = FindFirstFileW((p + L"\\*.js").c_str(), &fd);
                if (hf != INVALID_HANDLE_VALUE) {
                    do { if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) pv.push_back(p + L"\\" + fd.cFileName); } while (FindNextFileW(hf, &fd));
                    FindClose(hf);
                }
            } else pv.push_back(p);
        }
        g_startPaths.clear();
        if (!pv.empty()) { lsf::ui::uiImportPaths(pv); lsf::ui::uiRunAnalyze(); }
    }
    ShowWindow(h, SW_SHOW);
    UpdateWindow(h);

    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    CoUninitialize();
    return 0;
}
