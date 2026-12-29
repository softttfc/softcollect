// lsf_core.h —— LX Source Forge 公共类型与接口
#pragma once
#ifndef UNICODE
#define UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string>
#include <vector>
#include <map>
#include <set>
#include <cstdint>
#include <atomic>

namespace lsf {

// ---------------- 音源块 ----------------
struct Block {
    int id = 0;
    std::wstring name;         // 音源名称
    std::wstring version;      // 版本
    std::wstring srcFile;      // 源文件
    std::wstring code;         // 完整代码（含标记行）
    std::wstring header;       // 标记行
    size_t bytes = 0;
    size_t lines = 0;
    std::wstring sha;          // SHA-256 十六进制
    bool isSystem = false;     // 兼容层/净化层/调度器 等非音源段
    bool enabled = true;
    bool selected = true;

    // 判定结果
    std::vector<std::wstring> hosts;      // 出现的唯一主机
    std::vector<std::wstring> platforms;  // wy/tx/kw/kg/mg/local
    size_t urlCount = 0;
    bool hasUpdateCheck = false;          // 含更新检查/更新提示
    bool hasReport = false;              // 含上报/IP探测
    bool danger = false;                 // 高危特征
    std::wstring dangerNote;
    std::wstring verdict;                // 判定文字
    std::wstring dupNote;                // 去重标记

    // 诊断
    int probeTotal = 0;
    int probeOk = 0;
    int probeMs = -1;
    std::wstring probeNote;
    std::vector<std::pair<std::wstring, std::wstring>> probeDetail; // host -> 结果
};

// ---------------- 库 ----------------
struct LibEndpoint {
    std::wstring host;
    std::wstring path;
    std::wstring status;   // alive / dead / degraded
    std::wstring note;
};

struct LibBlock {
    std::wstring id;
    std::wstring name;
    std::wstring version;
    std::wstring file;
    std::wstring tier;
    std::wstring status;
    std::wstring note;
    std::vector<std::wstring> platforms;
};

struct Library {
    int schema = 1;
    std::wstring version = L"builtin";
    std::wstring updateUrl;
    std::wstring manifestUrl;
    std::wstring source;        // builtin / cache / remote
    std::vector<LibBlock> blocks;
    std::vector<LibEndpoint> endpoints;
    std::vector<std::wstring> dangerTokens;
    std::vector<std::wstring> updateTokens;
    std::vector<std::wstring> reportTokens;
    // 联网搜集：仓库清单（形如 "owner/repo@branch"）
    std::vector<std::wstring> discoverRepos;
    int discoverMaxFiles = 40;      // 单次搜集总文件上限
    int discoverMaxPerRepo = 6;     // 单仓库文件上限
    int discoverMaxKB = 900;        // 单文件体积上限
    std::wstring sha;
};

// ---------------- HTTP ----------------
struct HttpResult {
    int status = 0;
    int err = 0;
    std::wstring errMsg;
    std::string body;
    std::wstring contentType;
    std::wstring etag;
    int ms = 0;
};
HttpResult httpRequest(const std::wstring& url, const wchar_t* method, int timeoutMs,
                       const std::vector<std::pair<std::wstring, std::wstring>>& headers);

// ---------------- 工具 ----------------
std::string  toUtf8(const std::wstring& w);
std::wstring toWide(const std::string& s);
std::wstring sha256Hex(const std::string& data);
std::wstring lowerOf(std::wstring s);
bool readFileUtf8(const std::wstring& path, std::string& out);
bool writeFileUtf8(const std::wstring& path, const std::string& data);
std::wstring appDataDir();          // %LOCALAPPDATA%\LXSourceForge
std::wstring exeDir();
std::wstring nowStamp();
std::wstring formatBytes(size_t n);
int verCmp(const std::wstring& a, const std::wstring& b);

// ---------------- 音源文档 ----------------
struct Doc {
    std::wstring path;
    std::wstring preamble;     // 第一个音源块之前的内容
    std::wstring epilogue;     // 尾部（若有）
    std::vector<Block> blocks;
    bool parsed = false;
};

bool parseDocument(const std::wstring& path, Doc& doc, std::wstring& err);
void analyzeBlock(Block& b, const Library& lib);
void dedupBlocks(Doc& doc, std::wstring& report);
bool mergeDocument(const Doc& doc, const std::wstring& outPath, std::wstring& err, std::wstring& summary);

// ---------------- 诊断 ----------------
struct ProbeItem {
    std::wstring url;
    std::wstring host;
    std::wstring path;
};
std::vector<ProbeItem> collectProbes(const Block& b, size_t maxPerBlock);
void probeBlock(Block& b, const std::vector<ProbeItem>& items, int timeoutMs);
void probeAll(std::vector<Block>& blocks, size_t maxPerBlock, int timeoutMs, int threads,
              std::atomic<int>& done, std::atomic<int>& total, std::atomic<bool>& cancel);

// ---------------- 库 ----------------
Library builtinLibrary();
bool loadLibrary(const std::wstring& path, Library& lib, std::wstring& err);
bool parseLibraryJson(const std::string& json, Library& lib, std::wstring& err);
bool saveLibraryCache(const Library& lib);
std::string libraryToJson(const Library& lib);
bool exportLibraryTo(const Library& lib, const std::wstring& path);
std::vector<std::wstring> splitUrls(const std::wstring& s);
bool updateLibraryFromRemote(Library& lib, const std::wstring& url, std::wstring& msg, bool allowNetwork);

void saveSettings(const Library& lib);
void loadSettings(Library& lib);
bool parseManifest(const std::string& json, std::wstring& ver, std::wstring& url, std::wstring& sha);

// ---------------- 联网搜集（GitHub 多源抓取） ----------------
struct DiscoverStat {
    int repos = 0;          // 尝试的仓库数
    int reposOk = 0;        // 成功拿到文件树的仓库数
    int candFiles = 0;      // 命中候选的 js 数量
    int saved = 0;          // 实际下载成功的文件数
    int skipped = 0;        // 因体积/类型/取消跳过
    int failed = 0;         // 下载失败
    std::vector<std::wstring> savedFiles;
    std::wstring note;
};

std::wstring urlEncode(const std::wstring& s);
// 取仓库 js 文件清单（GitHub tree API）
bool githubListJs(const std::wstring& repo, const std::wstring& branch,
                  std::vector<std::wstring>& jsPaths, std::wstring& err);
// 下载到本地（jsdelivr 优先，raw 兜底），返回实际使用的源
bool httpDownload(const std::wstring& repo, const std::wstring& branch, const std::wstring& path,
                  const std::wstring& outPath, std::wstring& usedUrl);
// 全流程：遍历库中 discoverRepos，筛选 + 下载
DiscoverStat discoverFromGithub(const Library& lib, const std::wstring& outDir,
                                std::atomic<int>& done, std::atomic<int>& total, std::atomic<bool>& cancel);
// 按后端主机集合去重（同一 API 的多个壳只留一个）
void dedupByBackend(std::vector<Block>& blocks, std::vector<std::wstring>& logs);
// 深度实测：调用 node 跑 tester.js 做真实取链验证
std::wstring findNodeExe();
bool runDeepTest(const std::wstring& nodeExe, const std::wstring& testerJs,
                 const std::wstring& srcDir, const std::wstring& jsonlOut, std::wstring& err);
// 把 jsonl 实测结果回填到块（probeOk/probeTotal/probeNote/verdict）
void applyDeepTestResults(const std::wstring& jsonl, std::vector<Block>& blocks, std::wstring& summary);

// ---------------- 全局状态 ----------------
struct AppState {
    Doc doc;
    Doc original;
    Library lib;
    std::vector<std::wstring> log;
    bool busy = false;
    bool online = false;
    std::wstring status;
    std::wstring outPath;
    std::wstring selfVersion = L"1.1.0";
    std::wstring selfUpdateUrl;
    std::wstring libUpdateUrl;
};

extern AppState g;

int selfTest(const std::wstring& targetFile, const std::wstring& reportFile);
void logLine(const std::wstring& s);
void logFlush();

} // namespace lsf
