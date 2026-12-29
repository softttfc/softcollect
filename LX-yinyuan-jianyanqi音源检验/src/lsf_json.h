// lsf_json.h —— 极简 JSON 解析/序列化（仅 LSF 需要的能力）
#pragma once
#include <string>
#include <vector>
#include <utility>
#include <cstdio>
#include <cmath>

namespace lsf {

struct JVal {
    enum Type { NUL = 0, BOOL, NUM, STR, ARR, OBJ };
    Type t = NUL;
    bool b = false;
    double n = 0;
    std::string s;
    std::vector<JVal> a;
    std::vector<std::pair<std::string, JVal>> o;

    const JVal* get(const std::string& k) const {
        for (size_t i = 0; i < o.size(); ++i) if (o[i].first == k) return &o[i].second;
        return nullptr;
    }
    std::string str(const std::string& k, const std::string& def = "") const {
        const JVal* v = get(k);
        return (v && v->t == STR) ? v->s : def;
    }
    double num(const std::string& k, double def = 0) const {
        const JVal* v = get(k);
        return (v && v->t == NUM) ? v->n : def;
    }
    bool boolean(const std::string& k, bool def = false) const {
        const JVal* v = get(k);
        if (!v) return def;
        if (v->t == BOOL) return v->b;
        if (v->t == NUM) return v->n != 0;
        return def;
    }
    const JVal* arr(const std::string& k) const {
        const JVal* v = get(k);
        return (v && v->t == ARR) ? v : nullptr;
    }
};

namespace jdetail {
inline void appendUtf8(std::string& out, unsigned cp) {
    if (cp < 0x80) out.push_back((char)cp);
    else if (cp < 0x800) { out.push_back((char)(0xC0 | (cp >> 6))); out.push_back((char)(0x80 | (cp & 0x3F))); }
    else if (cp < 0x10000) { out.push_back((char)(0xE0 | (cp >> 12))); out.push_back((char)(0x80 | ((cp >> 6) & 0x3F))); out.push_back((char)(0x80 | (cp & 0x3F))); }
    else { out.push_back((char)(0xF0 | (cp >> 18))); out.push_back((char)(0x80 | ((cp >> 12) & 0x3F))); out.push_back((char)(0x80 | ((cp >> 6) & 0x3F))); out.push_back((char)(0x80 | (cp & 0x3F))); }
}
struct P {
    const char* p; const char* e; std::string err;
    void ws() { while (p < e && (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n')) ++p; }
    bool lit(const char* s) {
        const char* q = p;
        while (*s) { if (q >= e || *q != *s) return false; ++q; ++s; }
        p = q; return true;
    }
    bool str(std::string& out) {
        if (p >= e || *p != '"') return false;
        ++p;
        while (p < e) {
            unsigned char c = (unsigned char)*p;
            if (c == '"') { ++p; return true; }
            if (c == '\\') {
                ++p; if (p >= e) return false;
                char esc = *p++;
                switch (esc) {
                case '"': out.push_back('"'); break;
                case '\\': out.push_back('\\'); break;
                case '/': out.push_back('/'); break;
                case 'b': out.push_back('\b'); break;
                case 'f': out.push_back('\f'); break;
                case 'n': out.push_back('\n'); break;
                case 'r': out.push_back('\r'); break;
                case 't': out.push_back('\t'); break;
                case 'u': {
                    if (e - p < 4) return false;
                    unsigned cp = 0;
                    for (int i = 0; i < 4; ++i) {
                        char h = *p++;
                        cp <<= 4;
                        if (h >= '0' && h <= '9') cp |= (unsigned)(h - '0');
                        else if (h >= 'a' && h <= 'f') cp |= (unsigned)(h - 'a' + 10);
                        else if (h >= 'A' && h <= 'F') cp |= (unsigned)(h - 'A' + 10);
                        else return false;
                    }
                    if (cp >= 0xD800 && cp <= 0xDBFF && e - p >= 6 && p[0] == '\\' && p[1] == 'u') {
                        unsigned lo = 0; const char* save = p; p += 2;
                        bool ok = true;
                        for (int i = 0; i < 4; ++i) {
                            char h = *p++;
                            lo <<= 4;
                            if (h >= '0' && h <= '9') lo |= (unsigned)(h - '0');
                            else if (h >= 'a' && h <= 'f') lo |= (unsigned)(h - 'a' + 10);
                            else if (h >= 'A' && h <= 'F') lo |= (unsigned)(h - 'A' + 10);
                            else { ok = false; break; }
                        }
                        if (ok && lo >= 0xDC00 && lo <= 0xDFFF) cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
                        else p = save;
                    }
                    appendUtf8(out, cp);
                    break;
                }
                default: return false;
                }
                continue;
            }
            out.push_back((char)c); ++p;
        }
        return false;
    }
    bool val(JVal& v, int depth = 0) {
        if (depth > 64) { err = "nest too deep"; return false; }
        ws();
        if (p >= e) { err = "eof"; return false; }
        char c = *p;
        if (c == '{') {
            ++p; v.t = JVal::OBJ; v.o.clear(); ws();
            if (p < e && *p == '}') { ++p; return true; }
            for (;;) {
                ws(); std::string k;
                if (!str(k)) { err = "key"; return false; }
                ws(); if (p >= e || *p != ':') { err = "colon"; return false; }
                ++p;
                JVal cv;
                if (!val(cv, depth + 1)) return false;
                v.o.push_back(std::make_pair(k, cv));
                ws();
                if (p < e && *p == ',') { ++p; continue; }
                if (p < e && *p == '}') { ++p; return true; }
                err = "obj"; return false;
            }
        }
        if (c == '[') {
            ++p; v.t = JVal::ARR; v.a.clear(); ws();
            if (p < e && *p == ']') { ++p; return true; }
            for (;;) {
                JVal cv;
                if (!val(cv, depth + 1)) return false;
                v.a.push_back(cv);
                ws();
                if (p < e && *p == ',') { ++p; continue; }
                if (p < e && *p == ']') { ++p; return true; }
                err = "arr"; return false;
            }
        }
        if (c == '"') { v.t = JVal::STR; return str(v.s); }
        if (lit("true")) { v.t = JVal::BOOL; v.b = true; return true; }
        if (lit("false")) { v.t = JVal::BOOL; v.b = false; return true; }
        if (lit("null")) { v.t = JVal::NUL; return true; }
        if (c == '-' || (c >= '0' && c <= '9')) {
            char* end = nullptr;
            std::string tmp(p, (size_t)(e - p));
            v.n = strtod(tmp.c_str(), &end);
            if (!end || end == tmp.c_str()) { err = "num"; return false; }
            p += (end - tmp.c_str());
            v.t = JVal::NUM;
            return true;
        }
        err = "unexpected";
        return false;
    }
};
} // namespace jdetail

inline bool parseJson(const std::string& txt, JVal& out, std::string& err) {
    jdetail::P p;
    p.p = txt.c_str();
    p.e = txt.c_str() + txt.size();
    if (p.p + 3 <= p.e && (unsigned char)p.p[0] == 0xEF && (unsigned char)p.p[1] == 0xBB) p.p += 3;
    bool ok = p.val(out);
    if (!ok) err = p.err;
    return ok;
}

inline std::string jsonEsc(const std::string& s) {
    std::string r; r.reserve(s.size() + 8);
    for (size_t i = 0; i < s.size(); ++i) {
        unsigned char c = (unsigned char)s[i];
        switch (c) {
        case '"': r += "\\\""; break;
        case '\\': r += "\\\\"; break;
        case '\n': r += "\\n"; break;
        case '\r': r += "\\r"; break;
        case '\t': r += "\\t"; break;
        default:
            if (c < 0x20) { char b[8]; sprintf(b, "\\u%04x", c); r += b; }
            else r += (char)c;
        }
    }
    return r;
}

} // namespace lsf
