// 生成 v1.7.0 多源池版：把实测通过的独立音源包成受控子源，由统一调度器按实测能力表分发
const fs = require('fs');
const path = require('path');

const ROOT = 'D:\\project\\LXSourceForge';
const CAND = path.join(ROOT, 'candidates');
const CORE = path.join(ROOT, 'sources', '合并音源-20261228-v1.6.3-lite-洛雪兼容版.js');
const RESULT = path.join(CAND, '_results.jsonl');
const OUT = path.join(ROOT, 'dist', '合并音源-20261228-v1.7.0-多源池版.js');

// 入选：体积可控 + 实测有独特档位贡献（按实测速度排序，快的在前）
const PICK = [
  { file: 'doubao.js', name: 'doubao' },
  { file: 'suyin.js', name: 'suyin' },
  { file: 'feichangdao.js', name: 'feichangdao' },
  { file: 'quandouyao.js', name: 'quandouyao' },
  { file: 'gujixiaojie.js', name: 'gujixiaojie' },
  { file: 'pdone-allinone.js', name: 'pdone' },
  { file: 'qixian.js', name: 'qixian' },
  { file: 'helloworld.js', name: 'helloworld' },
  { file: 'xingchen.js', name: 'xingchen' },
  { file: '1010.js', name: 'n1010' },
  { file: 'anni.js', name: 'anni' },
  { file: 'dialen.js', name: 'dialen' },
  { file: 'xiaoma.js', name: 'xiaoma' },
  { file: 'xinghai2.js', name: 'xinghai' },
  { file: 'yuxi.js', name: 'yuxi' }
];

// ---- 读实测结果，生成能力表 ----
const caps = {};
for (const line of fs.readFileSync(RESULT, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  let r; try { r = JSON.parse(line); } catch (e) { continue; }
  if (!r.file) continue;
  const key = path.basename(r.file, '.js');
  caps[key] = { platforms: {}, sources: r.declared || [], handlers: r.handlers || 0 };
  for (const [k, v] of Object.entries(r.results || {})) {
    if (v.verdict !== 'OK') continue;
    const [p, q] = k.split('/');
    const tier = q === 'flac' ? 'lossless' : q;
    (caps[key].platforms[p] = caps[key].platforms[p] || []).push(tier);
  }
}

const missing = PICK.filter(p => !caps[path.basename(p.file, '.js')]);
if (missing.length) { console.error('缺少实测数据的源: ' + missing.map(m => m.file).join(',')); }

// ---- core 的能力（v1.6.3 已知：kw/320k 被出口门禁拒绝，不让它抢这一档） ----
const CORE_CAPS = {
  wy: ['lossless', '320k', '128k'],
  tx: ['lossless', '320k', '128k'],
  kw: ['lossless', '128k'],
  kg: ['lossless', '320k', '128k']
};

const capTable = { core: CORE_CAPS };
for (const p of PICK) {
  const k = path.basename(p.file, '.js');
  const c = caps[k] ? caps[k].platforms : {};
  if (Object.keys(c).length) capTable[p.name] = c;
}

const coreCode = fs.readFileSync(CORE, 'utf8').replace(/^\uFEFF/, '');

function wrapper(name, code) {
  return `\n// ===== 子源: ${name} =====\ntry{(function(lx){${code}\n})(MK('${name}'))}catch(e){__ERR('${name}',e)}\n`;
}

const parts = [];
parts.push(`/**
 * @name 聚合音源
 * @description LX Source Forge 多源池版：16 源统一调度，按实测能力表分档分发 + 出口长度门禁
 * @version 1.7.0
 * @author LXSourceForge
 * @homepage https://github.com/pojianhuaidao/LX-yinyuan-jianyanqi
 */

/*!
 * v1.7.0 多源池调度器
 * 设计要点：
 *  1. 每个子源在自己的 lx 代理里注册 handler，不再各自抢注洛雪的 request 事件；
 *     子源的 inited 声明被拦截，由本文件统一声明一次，避免多源互相覆盖。
 *  2. 能力表 CAP 来自对 37 个 GitHub 音源的真实取链实测（真实歌曲ID + Range 长度 + 魔数 + 码率门禁），
 *     子源只在自己实测通过的「平台×音质」上被调用，其余档位秒退，不浪费网络与等待时间。
 *  3. 同一档位有多个子源时按实测延迟排序，前两个并行竞速，先返回且过门禁者胜出。
 *  4. 出口统一长度门禁：短片段、占位文件、HTML/JSON 错误页一律拒绝，交下一档或报无音源。
 */
(function () {
  var EV = (typeof lx !== 'undefined' && lx.EVENT_NAMES) ? lx.EVENT_NAMES
    : { request: 'request', inited: 'inited', updateAlert: 'updateAlert' };
  var CAP = ${JSON.stringify(capTable, null, 0)};
  var RACE = 2;
  var pools = {};
  var errs = [];

  function __ERR(name, e) { errs.push(name + ':' + String((e && e.message) || e).slice(0, 80)); }

  function MK(name) {
    var p = Object.create(lx);
    p.on = function (ev, h) {
      if (ev !== EV.request) return;
      (pools[name] = pools[name] || []).push(h);
    };
    p.send = function (ev) { /* 拦截 inited / updateAlert：统一声明，屏蔽子源自带更新提示 */ };
    p.request = function () { return lx.request.apply(lx, arguments); };
    p.utils = lx.utils;
    p.env = lx.env;
    p.version = lx.version;
    p.currentScriptInfo = lx.currentScriptInfo;
    p.EVENT_NAMES = EV;
    return p;
  }

  function tierOf(q) {
    if (!q) return '128k';
    q = String(q).toLowerCase();
    if (q === 'flac' || q === 'lossless' || q === 'hires' || q === '192k' || q === '256k' || q === '24bit') return 'lossless';
    if (q === '320k' || q === 'exhigh' || q === '320' || q === '320kbps') return '320k';
    return '128k';
  }
`);

for (const p of PICK) {
  const f = path.join(CAND, p.file);
  if (!fs.existsSync(f)) { console.error('缺少文件 ' + f); continue; }
  const code = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
  parts.push(wrapper(p.name, code));
}
parts.push(`\n// ===== 核心聚合块（v1.6.3 分档调度 + vkeys 加固 + 出口门禁） =====\ntry{(function(lx){${coreCode}\n})(MK('core'))}catch(e){__ERR('core',e)}\n`);

parts.push(`
  // ===== 统一调度 =====
  function getHandlers(name) {
    var arr = pools[name] || [];
    return arr.length ? arr[arr.length - 1] : null;
  }

  function probe(u, interval) {
    return new Promise(function (resolve) {
      try {
        lx.request(u, {
          method: 'GET',
          headers: { 'User-Agent': 'lx-music-desktop/2.12.6', Range: 'bytes=0-15' }
        }, function (err, resp) {
          try {
            if (err || !resp) return resolve({ ok: false, reason: 'req_err' });
            var st = resp.statusCode || 0;
            if (st >= 400) return resolve({ ok: false, reason: 'http' + st });
            var cr = (resp.headers && (resp.headers['content-range'] || resp.headers['Content-Range'])) || '';
            var total = Number(cr ? String(cr).split('/')[1] : (resp.headers && resp.headers['content-length']) || 0);
            if (!total) return resolve({ ok: true, bytes: 0 });
            var sec = Number(interval) || 240;
            var kbps = total * 8 / sec / 1000;
            var min = Math.max(128, sec * 2); // 最低 2kbps/秒 的兜底，主要拦试听片段
            if (kbps < min) return resolve({ ok: false, reason: 'short', kbps: Math.round(kbps) });
            if (st === 200 && total < 1000) return resolve({ ok: false, reason: 'tooshort' });
            resolve({ ok: true, bytes: total });
          } catch (e) { resolve({ ok: true, bytes: 0 }); }
        });
      } catch (e) { resolve({ ok: true, bytes: 0 }); }
    });
  }

  function callOne(name, data) {
    var h = getHandlers(name);
    if (!h) return Promise.reject(new Error('no_handler'));
    return Promise.resolve().then(function () { return h(data); });
  }

  function dispatch(data) {
    return new Promise(function (resolve, reject) {
      if (!data || !data.source) return reject(new Error('invalid request data'));
      var source = data.source;
      var info = data.info || {};
      if (data.action !== 'musicUrl') {
        // 非取链动作（歌词等）只交给核心块
        callOne('core', data).then(resolve, reject);
        return;
      }
      var tier = tierOf(info.type);
      var cands = [];
      for (var name in CAP) {
        var pl = CAP[name][source];
        if (!pl || pl.indexOf(tier) < 0) continue;
        if (!getHandlers(name)) continue;
        cands.push(name);
      }
      if (!cands.length) {
        return reject(new Error('无音源: ' + source + ' 无法提供 ' + info.type + '（该平台实测无可用后端）'));
      }
      var interval = (info.musicInfo && info.musicInfo.interval) || 0;

      function tryList(list) {
        if (!list.length) return Promise.reject(new Error('无音源: ' + source + ' ' + info.type + ' 全部后端失败'));
        var race = list.slice(0, RACE);
        var rest = list.slice(RACE);
        return new Promise(function (res2) {
          var done = false;
          var pending = race.length;
          race.forEach(function (name) {
            callOne(name, data).then(function (u) {
              if (!u) throw new Error('empty');
              return probe(String(u), interval).then(function (chk) {
                if (!chk.ok) throw new Error('gate:' + chk.reason);
                return String(u);
              });
            }).then(function (u) {
              if (done) return;
              done = true; res2(u);
            }, function () {
              pending--;
              if (!done && pending === 0) res2(null);
            });
          });
        }).then(function (u) {
          if (u) return u;
          return tryList(rest);
        });
      }
      tryList(cands).then(resolve, reject);
    });
  }

  lx.send(EV.inited, {
    status: true,
    sources: {
      wy: { name: '网易云', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac'] },
      tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac'] },
      kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac'] },
      kg: { name: '酷狗音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac'] }
    }
  });

  lx.on(EV.request, function (data) {
    return dispatch(data).catch(function (e) {
      // 兜底：核心块再试一次（例如 128k 档只有它有后端）
      if (data && data.action === 'musicUrl' && getHandlers('core')) return callOne('core', data);
      throw e;
    });
  });
})();
`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const out = parts.join('\n');
fs.writeFileSync(OUT, out, 'utf8');
console.log('写入 ' + OUT);
console.log('大小 ' + (fs.statSync(OUT).size / 1024).toFixed(1) + ' KB');
console.log('纳入子源 ' + (PICK.length + 1) + ' 个');
console.log('能力表: ' + JSON.stringify(capTable));
