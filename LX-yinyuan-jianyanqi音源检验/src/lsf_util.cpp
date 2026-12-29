// lsf_util.cpp —— SHA-256 / UTF 转换 / 文件 / WinHTTP / 日志
#include "lsf_core.h"
#include <cstdio>
#include <cstring>
#include <shlobj.h>
#include <winhttp.h>

namespace lsf {

// ---------------- UTF ----------------
std::string toUtf8(const std::wstring& w) {
    if (w.empty()) return std::string();
    int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    std::string s((size_t)n, 0);
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &s[0], n, nullptr, nullptr);
    return s;
}

std::wstring toWide(const std::string& s) {
    if (s.empty()) return std::wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), nullptr, 0);
    std::wstring w((size_t)n, 0);
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &w[0], n);
    return w;
}

std::wstring lowerOf(std::wstring s) {
    for (size_t i = 0; i < s.size(); ++i) if (s[i] >= L'A' && s[i] <= L'Z') s[i] = (wchar_t)(s[i] - L'A' + L'a');
    return s;
}

// ---------------- SHA-256 ----------------
namespace {
struct SHA256 {
    uint32_t h[8];
    uint64_t len;
    uint8_t buf[64];
    size_t idx;
    SHA256() { reset(); }
    void reset() {
        h[0] = 0x6a09e667; h[1] = 0xbb67ae85; h[2] = 0x3c6ef372; h[3] = 0xa54ff53a;
        h[4] = 0x510e527f; h[5] = 0x9b05688c; h[6] = 0x1f83d9ab; h[7] = 0x5be0cd19;
        len = 0; idx = 0;
    }
    static uint32_t ror(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }
    void block(const uint8_t* p) {
        static const uint32_t K[64] = {
            0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
            0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
            0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
            0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
            0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
            0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
            0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
            0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2 };
        uint32_t w[64];
        for (int i = 0; i < 16; ++i)
            w[i] = ((uint32_t)p[i * 4] << 24) | ((uint32_t)p[i * 4 + 1] << 16) | ((uint32_t)p[i * 4 + 2] << 8) | (uint32_t)p[i * 4 + 3];
        for (int i = 16; i < 64; ++i) {
            uint32_t s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >> 3);
            uint32_t s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
        for (int i = 0; i < 64; ++i) {
            uint32_t S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
            uint32_t ch = (e & f) ^ ((~e) & g);
            uint32_t t1 = hh + S1 + ch + K[i] + w[i];
            uint32_t S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
            uint32_t mj = (a & b) ^ (a & c) ^ (b & c);
            uint32_t t2 = S0 + mj;
            hh = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    void update(const uint8_t* p, size_t n) {
        len += n;
        while (n) {
            size_t take = 64 - idx;
            if (take > n) take = n;
            memcpy(buf + idx, p, take);
            idx += take; p += take; n -= take;
            if (idx == 64) { block(buf); idx = 0; }
        }
    }
    std::wstring hex() {
        uint64_t bits = len * 8;
        uint8_t pad = 0x80;
        update(&pad, 1);
        uint8_t z = 0;
        while (idx != 56) update(&z, 1);
        uint8_t lb[8];
        for (int i = 0; i < 8; ++i) lb[i] = (uint8_t)((bits >> (56 - i * 8)) & 0xFF);
        update(lb, 8);
        wchar_t out[65];
        for (int i = 0; i < 8; ++i) swprintf(out + i * 8, 9, L"%08x", h[i]);
        out[64] = 0;
        return std::wstring(out);
    }
};
} // namespace

std::wstring sha256Hex(const std::string& data) {
    SHA256 s;
    if (!data.empty()) s.update((const uint8_t*)data.data(), data.size());
    return s.hex();
}

// ---------------- 文件 ----------------
bool readFileUtf8(const std::wstring& path, std::string& out) {
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz; sz.QuadPart = 0;
    GetFileSizeEx(h, &sz);
    out.clear();
    out.resize((size_t)sz.QuadPart);
    DWORD got = 0;
    size_t off = 0;
    while (off < out.size()) {
        DWORD want = (DWORD)((out.size() - off) > 0x100000 ? 0x100000 : (out.size() - off));
        if (!ReadFile(h, &out[off], want, &got, nullptr) || got == 0) break;
        off += got;
    }
    CloseHandle(h);
    out.resize(off);
    // 去 BOM
    if (out.size() >= 3 && (unsigned char)out[0] == 0xEF && (unsigned char)out[1] == 0xBB && (unsigned char)out[2] == 0xBF)
        out.erase(0, 3);
    return true;
}

bool writeFileUtf8(const std::wstring& path, const std::string& data) {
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

std::wstring appDataDir() {
    wchar_t buf[MAX_PATH] = { 0 };
    if (FAILED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, buf))) return L".";
    std::wstring d = std::wstring(buf) + L"\\LXSourceForge";
    CreateDirectoryW(d.c_str(), nullptr);
    return d;
}

std::wstring exeDir() {
    wchar_t buf[MAX_PATH] = { 0 };
    GetModuleFileNameW(nullptr, buf, MAX_PATH);
    std::wstring s(buf);
    size_t p = s.find_last_of(L'\\');
    return p == std::wstring::npos ? L"." : s.substr(0, p);
}

std::wstring nowStamp() {
    SYSTEMTIME st;
    GetLocalTime(&st);
    wchar_t b[32];
    swprintf(b, 32, L"%04d-%02d-%02d %02d:%02d:%02d", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    return b;
}

std::wstring formatBytes(size_t n) {
    wchar_t b[48];
    if (n < 1024) swprintf(b, 48, L"%u B", (unsigned)n);
    else if (n < 1024 * 1024) swprintf(b, 48, L"%.1f KB", n / 1024.0);
    else swprintf(b, 48, L"%.2f MB", n / 1048576.0);
    return b;
}

// ---------------- HTTP ----------------
// 0=跟随系统代理（自动探测），1=强制直连；send/connect 失败时自动切换直连重试一次
static volatile LONG g_proxyDirect = 0;

HttpResult httpRequest(const std::wstring& url, const wchar_t* method, int timeoutMs,
                       const std::vector<std::pair<std::wstring, std::wstring>>& headers) {
    HttpResult r;
    if (url.empty()) { r.err = -1; r.errMsg = L"empty url"; return r; }
    DWORD t0 = GetTickCount();

    URL_COMPONENTS uc; memset(&uc, 0, sizeof(uc)); uc.dwStructSize = sizeof(uc);
    wchar_t host[256] = { 0 }, path[2048] = { 0 }, extra[2048] = { 0 };
    uc.lpszHostName = host; uc.dwHostNameLength = 255;
    uc.lpszUrlPath = path; uc.dwUrlPathLength = 2047;
    uc.lpszExtraInfo = extra; uc.dwExtraInfoLength = 2047;
    if (!WinHttpCrackUrl(url.c_str(), (DWORD)url.size(), 0, &uc)) {
        r.err = -2; r.errMsg = L"bad url"; return r;
    }
    std::wstring full = std::wstring(path) + std::wstring(extra);
    if (full.empty()) full = L"/";

    HINTERNET ses = WinHttpOpen(L"LXSourceForge/1.0",
        (g_proxyDirect != 0) ? WINHTTP_ACCESS_TYPE_NO_PROXY : WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!ses) { r.err = (int)GetLastError(); r.errMsg = L"open session"; return r; }
    WinHttpSetTimeouts(ses, timeoutMs, timeoutMs, timeoutMs, timeoutMs);

    HINTERNET con = WinHttpConnect(ses, host, uc.nPort, 0);
    if (!con) { r.err = (int)GetLastError(); r.errMsg = L"connect"; WinHttpCloseHandle(ses); return r; }

    DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    HINTERNET req = WinHttpOpenRequest(con, method, full.c_str(), nullptr, WINHTTP_NO_REFERER,
                                       WINHTTP_DEFAULT_ACCEPT_TYPES, flags);
    if (!req) { r.err = (int)GetLastError(); r.errMsg = L"open request"; WinHttpCloseHandle(con); WinHttpCloseHandle(ses); return r; }

    // 忽略证书错误（部分音源端点使用过期/自签证书，探测仍需要结果）
    DWORD sec = SECURITY_FLAG_IGNORE_UNKNOWN_CA | SECURITY_FLAG_IGNORE_CERT_CN_INVALID |
                SECURITY_FLAG_IGNORE_CERT_DATE_INVALID | SECURITY_FLAG_IGNORE_CERT_WRONG_USAGE;
    WinHttpSetOption(req, WINHTTP_OPTION_SECURITY_FLAGS, &sec, sizeof(sec));

    std::wstring hdr;
    hdr += L"User-Agent: lx-music-desktop/2.0.0\r\n";
    hdr += L"Accept: */*\r\n";
    for (size_t i = 0; i < headers.size(); ++i) hdr += headers[i].first + L": " + headers[i].second + L"\r\n";

    BOOL ok = WinHttpSendRequest(req, hdr.c_str(), (DWORD)hdr.size(), WINHTTP_NO_REQUEST_DATA, 0, 0, 0);
    if (!ok) {
        r.err = (int)GetLastError(); r.errMsg = L"send";
    } else if (!(ok = WinHttpReceiveResponse(req, nullptr))) {
        r.err = (int)GetLastError(); r.errMsg = L"recv";
    } else {
        DWORD st = 0, len = sizeof(st);
        WinHttpQueryHeaders(req, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &st, &len, nullptr);
        r.status = (int)st;
        wchar_t buf[1024];
        DWORD bl = sizeof(buf);
        if (WinHttpQueryHeaders(req, WINHTTP_QUERY_CONTENT_TYPE, nullptr, buf, &bl, nullptr)) r.contentType = buf;
        bl = sizeof(buf);
        if (WinHttpQueryHeaders(req, WINHTTP_QUERY_ETAG, nullptr, buf, &bl, nullptr)) r.etag = buf;
        // 限制读取体积，避免误读整首音频
        size_t total = 0;
        for (;;) {
            DWORD avail = 0;
            if (!WinHttpQueryDataAvailable(req, &avail) || avail == 0) break;
            if (avail > 1u << 20) avail = 1u << 20;
            std::string chunk; chunk.resize(avail);
            DWORD got = 0;
            if (!WinHttpReadData(req, &chunk[0], avail, &got) || got == 0) break;
            r.body.append(chunk.data(), got);
            total += got;
            if (total > (size_t)256 * 1024) break;   // 256KB 足够判断响应特征
        }
    }
    WinHttpCloseHandle(req);
    WinHttpCloseHandle(con);
    WinHttpCloseHandle(ses);
    r.ms = (int)(GetTickCount() - t0);
        if (r.err != 0 && g_proxyDirect == 0) {
        g_proxyDirect = 1;
        HttpResult r2 = httpRequest(url, method, timeoutMs, headers);
        g_proxyDirect = 0;
        if (r2.err == 0 || r2.status != 0) return r2;
    }
return r;
}

// ---------------- 日志 ----------------
void logLine(const std::wstring& s) {
    g.log.push_back(std::wstring(L"[") + nowStamp().substr(11) + L"] " + s);
    if (g.log.size() > 4000) g.log.erase(g.log.begin(), g.log.begin() + 1000);
}

void logFlush() {
    if (g.log.empty()) return;
    std::wstring all;
    for (size_t i = 0; i < g.log.size(); ++i) { all += g.log[i]; all += L"\r\n"; }
    writeFileUtf8(appDataDir() + L"\\last-run.log", toUtf8(all));
}

} // namespace lsf
