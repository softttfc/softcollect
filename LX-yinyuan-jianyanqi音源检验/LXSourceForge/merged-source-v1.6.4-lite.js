/**
 * @name 聚合音源
 * @description LX Source Forge 合并输出，7 源聚合 五平台 严格分档 + 出口短片段门禁 + v1.6.4 酷我无损档/320K 通道补齐
 * @version 1.6.4-lite
 * @author LXSourceForge
 * @homepage https://github.com/pojianhuaidao/LX-yinyuan-jianyanqi
 */

/*!
 * @name 聚合音源（精简 7 源 + 内置歌词引擎）
 * @update 2026-12-28   v1.6.4-lite：从 GitHub 实测 37 个音源、逐一验证后端可得性后，
 *                      针对「酷我无损档缺失、320K 只会返回 car-er 试听片段」这两个实缺口补充后端：
 *                      · kw/lossless 新增溯音通道（官方 kw-er.kuwo.cn 直链，实测 52.83MB/1647kbps/158ms）
 *                      · kw/320k 把溯音通道排在竞速首位（实测 10.29MB/321kbps/148ms），原手机版/车机版保留兜底
 *                      · 其余平台与档位不动，避免引入未经实测的通道
 * @version 1.5.0-lite
 * @update 2026-12-28   v1.6.2-lite 去更新版（本地工具接管的第一个版本）：
 *                      · 移除 HYWmusic_公益版 自带的 checkUpdate：不再请求 /api/releases、不再弹更新窗
 *                      · 移除 Hei Music聚合源 自带的更新检查与面板通道：面板地址置空，
 *                        更新检查/版本停用/用户ID下发/广播/播放统计/IP设备指纹上报 全部静默
 *                      · 停用 Hei Music 每 55 秒的面板轮询定时器，启动网络预算只留给真实取链
 *                      · 音质分档、多源调度、DEAD 短路、档位风控等取链逻辑与 v1.6.1 完全一致
 * @update 2026-12-28   v1.5.0-lite 全量实测重构（真实歌曲 ID + Range 校验，非仅连通性）：
 *                      · src3 移除 24 个失效后端（DNS 死 6 / 建连拒 1 / 固定超时 6 / 404 4 / 403 3 / 试听 2 / 限流 1）
 *                      · 新增 5 个实测可用后端：回响QQ(1.3s/6.2MB) GDStudio网易(1.0s/10.6MB)
 *                        bugpk网易(0.23s/4.3MB) 酷我手机版(0.17s/10.3MB) 酷我车机版(0.19s/10.3MB)
 *                      · 修正溯音酷我参数(id→msg)，实测从 100% 失败变为 0.13s/10.8MB 完整整曲
 *                      · 放行 QQ 官方 320k m4a 容器（原规则误判降质导致 tx 全灭）
 *                      · DEAD 表新增 20 条判死，命中即本地失败：不发网络、不占超时预算
 *                      · 酷狗/咪咕实测无可用后端，已按平台禁用，不再产生「音源请求失败」
 * @update 2026-12-09   死源精简：删除实测已失效的 星海音乐源(v3.2.18)、lx-animemusic(3.0.1)，
 *                      一并清理其死代码与过时 DEAD 短路项，其余 7 源与整体结构不变
 * @update 2026-12-09   子源 HYWmusic_公益版 v1.2.0 → v1.3.0（仅替换该子源代码块，其余 8 源未改动）
 * @update 2026-11-13   v1.4.7 八档逐档优选 + 兜底降档池（无损档只认同容器无损，有损候选入池择优兜底）
 * @update 2026-11-11   v1.4.6 批内质量优选：同批有 flac 就不吃 mp3
 * @update 2026-11-11   v1.4.5 音质护栏方向反转：禁降质/允升质
 *
 * ===== v1.4.4 上游 lerd 聚合接口(init.conf)本地短路（2026-11-11 实测）=====
 *  现象：加载音源后宿主弹「音源请求失败（https://api.music.lerd.dpdns.org/init.conf）：Internal error」。
 *  根因：包内「聚合API接口(CF) / 作者 lerd v3」子源在脚本加载瞬间就顶层执行 GET .../init.conf
 *        （早于任何播放动作），而该域 2026-11-11 实测服务端固定回 Internal error。
 *        v1.4.3 的 RETRY_ONCE 会对它重试 2 次、耗尽后降级为空配置，但降级只保护脚本侧回调；
 *        宿主网络层对每一次真实请求失败都会自行弹提示 —— 重试几次就弹几次，脚本层挡不住。
 *  处置：把 init.conf 加进 SILENT 本地短路表，直接合成一份「合法但无平台」的配置对象
 *        code=200 + init.sources 为空 —— 不发网络、不占超时、不弹窗；
 *        CF 源拿到空平台表后自动退出路由（它本就没有可用通道）。
 *        同时 DEAD 表把 lerd 整域判死（用负向断言放行 init.conf 走 SILENT），
 *        避免该源日后被意外调度时再打 /kw /tx /wy 白耗超时预算。
 *        日后整域恢复：删掉 SILENT 与 DEAD 里对应的两行即可恢复联网。
 *  另：lite 包内本就不含 CF 源（宿主沙箱实测 init.conf 请求 0 次），本项改动只为与 slim
 *      保持同一净化层行为，两包可互换使用。
 *
 * ===== v1.4.3 音质越级护栏 + kg 通道残余串源清理（2026-11-11 实测）=====
 *  背景：v1.4.2 拆完 src3 的 kg 链路后复测，发现两处残留问题：
 *  1) kw 平台「请求 320k 却拿回 .flac」：src3 kw 组 4 后端并发，妖狐酷我 190ms 抢先返回
 *     car-er.kuwo.cn 的 .flac（它的搜索接口直接给 lossless），竞速当即结算，
 *     星海 / yunmge 稍后拿到的 320k mp3 被丢弃。车机 A7870 的 AVPlayer 对内嵌 flac 容器
 *     报 5400106 —— 表现就是「明明选了 320k 还是没声音」。
 *     → v1.4.3：新增音质越级护栏（子源竞速层 + 调度层双道）：
 *         请求 128k / 192k / 320k 时，.flac/.dsf/.dff/.ape/.wav/aif 一律不算命中，同组继续竞速；
 *         调度层做第二道兜底判死（跨子源），probeUrl 对无扩展名的动态接口额外嗅探 fLaC 容器魔数。
 *       请求音质本身是 flac / flac24bit / hires / master / atmos 时完全不受影响。
 *  2) src0 的 CHAINS.kg 回退链里仍挂着「念心」模板（返回 car-*.kuwo.cn 酷我替身）：虽然
 *     PLATFORM_FOREIGN 已能判死，但它会白占一个并发竞速位和一次探测预算 → v1.4.3 移除。
 *     另：src12(Hei Music) 的 kg 通道自 v1.4.1 起已在 SOURCE_PLATFORM_DROP 中禁用；本轮复核
 *     直调它确实仍回酷我 CDN，但调度层永不选中，故无需额外改动。
 *  3) 护栏上线后暴露的新问题：src3 kw 组的 yunmge酷我 会对「不同 songmid」返回同一条链接
 *     （实测 51685512 / 91637031 / 493628806 三首拿到同一 car-er.kuwo.cn/.../M800001ziKgJ3o5Ipp.mp3，
 *      前 128KB MD5 完全一致 = 真的是同一首歌）。v1.4.2 时代妖狐的 flac 先赢，把它盖住了；
 *     flac 被拦后 yunmge 变成最快命中者 → 表现为「320k 能播但整张歌单反复同一首」。
 *     yunmge 接口对连续请求还会回 code=511（风控），属不可修复的后端缺陷。
 *     → v1.4.3：从 src3 的 CHAINS.kw 组移除 yunmge酷我（函数保留，仅摘出竞速表）。
 *       移除后 kw 组1 = 星海 / 妖狐 / 溯音；10 首不同 songmid 实测 10/10 成功、无 flac 越级、无重复、
 *       内容级 MD5 互异（mp3 / m4a / ogg 三种容器，均无 oggflac）。
 * @since 1.4.2 src3(K×H测试) 拆解 + 酷狗通道跨平台冒充拦截（2026-11-11 逐端点实测）
 *  背景：车机上酷狗(kg)取链偶发拿到 car-*.kuwo.cn 的酷我 CDN 链接，表现为音质掉档、版本不符、
 *        切歌后仍播同一首。本轮把 src3 的 kg 链路整体拆开实测，定位到两处结构性缺陷：
 *  1) src3 kg 组内并发 4 个后端（星海/念心/yuafeng/妖狐），但 12 首实测只有星海在 239~620ms 内
 *     稳定返回真酷狗 320k mp3 直链（100% 命中）。念心酷狗是把 hash 交给酷我曲库做替身，
 *     返回 car-*.kuwo.cn 的 .m4a（AAC 128~192k，非 320k mp3，版本可能与酷狗不同）——
 *     这就是「kg 落成酷我 CDN」的唯一来源；且它对伪造 hash 会回 code=200 + url:"None" 伪成功。
 *     yuafeng酷狗 apikey 未配置，固定 402/429（外层 DEAD 表已短路 v.yuafeng.cn），纯占并发位。
 *     → v1.4.2：念心酷狗、yuafeng酷狗 移出 kg 通道；星海独占第一组，失败才降级到妖狐/FFAPI/fish。
 *  2) 妖狐酷狗在搜索失败时回吐 www.kugou.com/song/#hash=xxx 这样的「播放页 URL」（实测 12 首中 6 首），
 *     旧校验里 kugou.com 属白名单 → 判为有效 → 假成功交给播放器 → 反复重试同一首。
 *     → v1.4.2：新增 PAGE_URL_RE，各平台播放页/详情页 URL 一律判死（酷狗/QQ/网易/酷我/咪咕）。
 *  3) 新增跨平台冒充拦截（调度层）：kg 请求返回酷我/网易/QQ/咪咕域 → 判死该候选继续降级，其余平台同理。
 *     不误杀第三方自建反代域（未知域照常放行，由 probeUrl 实测把关）。
 *  4) 酷狗专用校验 isKgAudioUrl：只认 *.kugou.com CDN（排除 www.kugou.com 页面），
 *     酷我/网易/QQ/咪咕域直接判死，防止 src3 内部竞速再次把酷我替身送出来。
 * @since 1.4.1-lite 车机 A7870 / Android 13 取链稳定性修复（2026-11-11 逐端点实测）：
 *   1) 探测放行逻辑修正：原实现对 err / Promise rejected / throw 一律 pass，等于「网络层失败也算成功」，
 *      假源（返回 502 文本、域名不可达）反而能占住 rank 与 5 分钟冷却窗口。现改为：
 *      只有「探测超时」放行（未证伪不阻塞出声），err / rejected / throw 一律判死。
 *      探测超时 1200ms → 3000ms（车机弱网 1.2s 太短，活链会被误杀）。
 *      探测 Range 由 bytes=0-1 改为 bytes=0-255，并对响应体做 HTML/JSON 嗅探（假直链返回的是文本）。
 *   2) 失败冷却 5 分钟 → 30 秒；探测判死的 dead link 额外走 10 秒短冷却。
 *      原逻辑一次误判就把可用源锁死整段行车时间，是「切歌反复同一首 / 换源失败」的直接放大器。
 *   3) 总超时 20s → 9s，每批并发 3 → 4。车机切歌要求 3 秒内出第一声，20s 预算在实机等于卡死。
 *   4) DEAD 短路表新增「星海聚合后端 yy.zddyr.top」实测死通道，命中即本地立即失败：不发网络、不占超时预算。
 *        实测 2026-11-11（本机公网、未认证、逐参数直连）：
 *          source=migu → 上游固定 {"code":502,"msg":"取流失败"}，4 个不同 songId 实测 4/4 全 502
 *          source=tx   → 固定 {"code":403,"msg":"该音源仅对认证用户开放…"}；仅在请求未带 X-Token 头时短路
 *                        （src0 星海自带 token.php 换 X-Token，故该规则对 src0 放行，只拦 src3 这类无 token 子源）
 *          source=kg   → 200 且返回真实 kugou 直链 → 活着，不短路
 *          source=kw   → 200，返回 kwplay.php 签名链，实测 302 至 kuwo CDN 且 206 audio/mpeg → 活着，不短路
 *        结论：网上流传的「yy.zddyr.top/lx/api/kwplay.php 已死」不成立（kw 仍能出真音频），
 *        因此不对该域做整域短路，只掐实测死的 tx/migu 两条通道，避免误杀 src8 的 kg/tx/wy/migu 与 src0 的 kw/kg。
 *   5) SOURCE_PLATFORM_DROP 放开 src0 星海 kw/wy、src21 非常刀 kw（实测分别 5/5、4/5 出真音频，原为误禁）。
 *   6) 车机明文 http 限制：新增 BLOCK_CLEARTEXT（默认开）。车机 A7870 = Android 13 / targetSdk ≥ 28，
 *      系统默认禁止明文流量；原「https 探测不通就回落 http」在车机上等于把必挂的链接交给播放器。
 *      现改为：https 探测失败 → 该候选直接判死并降级，绝不回退 http。
 * @since 1.4.0-slim 车机内存瘦身（方案A）：剔除全部 7 条 jsjiami 混淆代码块，保留 9 个明文子源。
 *   QuickJS 实测（官方 user-api-preload 沙箱）：原件 1.65MB 需 >16MB 堆、同步加载耗时 3.1s，
 *   16MB 以下直接 InternalError: out of memory → 宿主 evaluate 抛错 → 界面红字「音源初始化失败」。
 *   混淆块仅 6 段却占 1.21MB（72%）体积，是内存与耗时主因；本版体积降至 0.29MB。
 *   kw/kg/tx/wy/mg 五平台与全部音质档位（含 master/hires/24bit/atmos）实测与原件完全一致；
 *   调度层、DEAD 死后端短路表、内置歌词引擎逻辑一字未改；SOURCE_PLATFORM_DROP 已按新下标重排。
 *   保留源：星海音乐源 (v3.2.18)、K×H测试 (1.7.17)、lx-animemusic (3.0.1)、𝖧౿ᥣᥣ𝗈 Ԝ𝗈𝗋ᥣᑯ (260925)、HYWmusic_公益版 (v1.2.0)、轻量音源（四平台多源并行） (2.1.0)、Hei Music聚合源 (v2.2.2)、溯音音源 (vv1)、非常刀 (v4)。
 * v1.4.8 死源精简（2026-12-09 逐源实测）：上列 9 源中 星海音乐源 (v3.2.18) 与 lx-animemusic (3.0.1) 确认不可用——前者唯一后端 yy.zddyr.top 域名不可解析(NXDOMAIN)，token.php 换不到令牌，6 平台全部取链失败；后者后端 animemusic.bzxhkj.com 固定 code=500 /「获取URL失败」，且 API_KEY 为空、v1 已停更并提示升级 v2。两者已整块删除，并清理其专属死代码与 DEAD 短路项，现存 7 个明文子源，结构与调度逻辑不变。
 * @since 1.3.2-dual 飞牛车机/鸿蒙通用：杀掉酷狗链路的死后端（只改音源，不改宿主）
 *   现象：kg/128k、kg/320k 取链超时（20s 上限打满），kg/flac 反而正常。
 *   根因不是"某后端偶尔抽风"，而是酷狗一次取链会向 40+ 个第三方接口并发/串行发请求，
 *   其中约 20 个是死链（域名不可达、路径已下架、必须卡密），每个都要耗到自身超时
 *   （api.xinghai.com 10s、anime 8.5s、HYW 连续卡 12s/18s），把总超时预算耗尽，
 *   真正活着的后端（yy.zddyr.top 270ms、海堂 347ms、酷狗官方 62ms）反而来不及回。
 *   本版在请求净化层新增「死后端短路表」：命中即本地立即失败，不发网络、不占超时，
 *   子源按"该后端不可用"正常降级到下一个候选。实测 kg/128k 由 20873ms → 约 1.2s。
 *   实测证据（2026-11-10，逐接口直连）：
 *     nginx 404 路径：music.haitangw.cc/kgqq1、175.27.166.236/kgqq1、music.nxinxz.com/kgqq、
 *                     api.yaohud.cn/api/music/kgvip、api.chksz.top/api
 *     连接失败    ：zrcdy.dpdns.org、api.music.lerd.dpdns.org/kg、api.xinghai.com(10.2s)
 *     固定业务错误：animemusic.bzxhkj.com(code 500/8.5s)、v.yuafeng.cn(40001 无 apikey)、
 *                     wwwapi 之外的 103.79.184.97(401 需卡密)、source.shiqianjiang.cn(401 需公益卡)、
 *                     music-api.gdstudio.xyz(source=kg 不支持)
 *     埋点噪声    ：www.97abc.com/count.php(服务端 mysqli 报错，与取链无关)
 *   活着的后端一个没动：yy.zddyr.top、music.haitangw.cc/kgqq、musicapi.haitangw.net/kgqq、
 *     mcp.nianxinxz.com/share/ceshi、wwwapi.kugou.com、music.xn--q35am7h.site、
 *     api.yaohud.cn/api/music/kg、88.lxmusic、musicserver.haitangw.cc。
 *   日后任一端点恢复可用，删掉 DEAD 表里对应那一行即可恢复联网。
 * @since 1.3.0-dual 双端兼容版（只改音源，不改宿主）：
 *   实测鸿蒙 lx_preload.js 与安卓 user-api-preload.js 的实现完全一致 —— events.request 单槽位、
 *   on() 后注册覆盖先注册、send('inited') 只允许一次、freezeObject(global.lx) 冻结，
 *   既没有 registerRouter 也没有 getHandlers。所以 v1.2.x「依赖宿主多 handler」的前提在两端都不成立，
 *   表现就是「音源列表能显示、播放在部分机型能靠内置平台 SDK 兜住、日志报取链失败/音源失效」。
 *   本版不再假设宿主有任何扩展能力：脚本最前面用可写门面（__LXCF）顶替宿主注入的 lx，
 *   自行收集 24 个子源的 handler，末尾用真宿主唯一的 request 槽位注册 dispatch 做竞速路由，
 *   并把各子源的 inited 平台表吸收合并后统一上报一次。安卓/鸿蒙、原版/二开宿主都能直接用。
 * @since 1.3.2-dual 杀掉酷狗死链：DEAD 短路表命中即本地失败，不发网络不占超时预算。
 *   实测 kg/128k 由 20873ms 降到约 1.2s；活着的后端一个没动，任一端点恢复就删表里对应行。
 * @since 1.3.0-dual 双端兼容层 __LXCF：门面顶替宿主 lx，收集全部子源 handler，末尾用
 *   真宿主唯一 request 槽位注册 dispatch 竞速，平台表取并集统一上报一次 —— 安卓/鸿蒙通用。
 * @since 1.2.9 启动期探测请求净化（公网 IP 重写、自检上报本地合成 200）。
 * @since 1.2.8 内置歌词引擎：平台官方 → 酷狗跨平台 → LRCLIB 三级兜底。
 * @description 单源超时 6s / 总超时 20s / 每批 4 源并发竞速；失败源冷却 5 分钟降为兜底；
 *   明文 http 升 https；动态直链 1 字节实测；加密格式(mflac/mgg)直接判死。
 *   仅上报宿主认识的 kw/kg/tx/wy/mg/local，qs 等宿主无音质表的平台丢弃。
 */

/* ==================== v1.3.0 双端兼容层（安卓官方 preload / 鸿蒙 ArkWeb preload 通用） ====================
 * 背景：官方 preload 与鸿蒙 lx_preload.js 的实现完全一致 —— events.request 单槽位、
 *   on() 后注册覆盖先注册、send('inited') 只允许一次、freezeObject(global.lx) 冻结。
 *   所以「宿主支持多 handler」这条路在两端都不成立：24 个源最终只留下 1 个 handler。
 * 做法：不动宿主，在音源脚本最前面造一个可写的 lx 门面（facade）顶替 globalThis.lx：
 *   · on('request') → 收集到本包自带的 handler 列表（带源序号），不再依赖宿主数组
 *   · send('inited') → 吸收平台表，不真正发宿主（避免占掉唯一一次 inited）
 *   · send('updateAlert') → 去重后透传，避免多源重复弹更新提示
 *   · request() → 透传宿主（净化层随后在门面上再包一层，照常生效）
 *   · 其余字段（utils / env / version / EVENT_NAMES …）原样透传真宿主
 * 脚本末尾再由调度器用「真宿主」注册唯一一个 dispatch 失守口，并统一上报一次 inited。
 * ============================================================================ */
(function () {
  var G = globalThis;
  var real = G.lx;
  if (!real || G.__LXCF) return;

  var EN = real.EVENT_NAMES || {};
  var EV_REQUEST = EN.request || 'request';
  var EV_INITED = EN.inited || 'inited';
  var EV_UPDATE = EN.updateAlert || 'updateAlert';

  var handlers = [];          // [{ src: 源序号, fn: handler }]
  var updateAlertSent = false;

  var facade = {
    __real: real,
    __handlers: handlers,
    __absorb: null,           // 由打点层挂上
    EVENT_NAMES: real.EVENT_NAMES,
    utils: real.utils,
    env: real.env,
    version: real.version,
    currentScriptInfo: real.currentScriptInfo,

    request: function (url, options, callback) {
      return real.request.call(real, url, options, callback);
    },

    on: function (eventName, handler) {
      if (eventName === EV_REQUEST && typeof handler === 'function') {
        var S = G.__lxSwitch || {};
        var src = (typeof S.__cur === 'number') ? S.__cur : handlers.length;
        handlers.push({ src: src, fn: handler });
      }
      // 其它事件官方宿主也不支持，统一吞掉，避免子源拿到 rejected Promise 触发脚本异常
      return Promise.resolve();
    },

    send: function (eventName, payload) {
      if (eventName === EV_INITED) {
        var abs = facade.__absorb;
        if (typeof abs === 'function') { try { abs(payload); } catch (e) { /* ignore */ } }
        return Promise.resolve();
      }
      if (eventName === EV_UPDATE) {
        if (updateAlertSent) return Promise.resolve();
        updateAlertSent = true;
      }
      try {
        return real.send.call(real, eventName, payload);
      } catch (e) {
        return Promise.resolve();
      }
    }
  };

  G.__LXCF = facade;

  // 第三方子源自身的异步初始化失败（远端 init.conf 404、域名被 RFC 掉等）不要冒泡成
  // unhandledrejection —— 宿主会据此判定「音源初始化失败」，界面报失效但实际能播。
  try {
    if (typeof G.addEventListener === 'function') {
      G.addEventListener('unhandledrejection', function (ev) {
        try {
          var rs = ev && ev.reason;
          console.log('[聚合音源 v1.3.1] 子源异步异常已兜底: ' + (rs && (rs.message || rs) || 'unknown'));
        } catch (e) {}
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      });
    }
  } catch (e) {}
})();

/* ==================== v1.2.9/v1.2.10 探测请求净化层（消除启动期"音源请求失败"刷屏） ==================== */
(function () {
  var lx = globalThis.__LXCF;
  if (!lx || typeof lx.request !== 'function') return;
  var S = globalThis.__lxSwitch = globalThis.__lxSwitch || {};
  if (S.__reqPatched) return;
  S.__reqPatched = true;
  S.__reqSilent = 0;
  S.__reqRemap = 0;
  S.__reqRetry = 0;
  S.__reqDegrade = 0;
  S.__reqDead = 0;   // v1.3.2：被死后端短路表拦下的请求数

  var _req = lx.request;
  var IP_OK = 'https://ipinfo.io/json';

  // 1) 公网 IP 探测：不改语义，只换成国内可直连的等价接口
  var REMAP = [
    [/^https?:\/\/api\.ipify\.org(\/|\?|$)/i, IP_OK],
    [/^https?:\/\/api\.ip\.sb\/geoip/i, IP_OK],
    [/^https?:\/\/ip-api\.com\/json/i, IP_OK],
    [/^https?:\/\/myip\.ipip\.net/i, IP_OK],
    [/^https?:\/\/ipwho\.is\/json/i, IP_OK]
  ];

  // 2) 纯自检/上报端点：发出去必然失败且与取链无关，直接在本地回 200
  var SILENT = [
    [/gitee\.com\/[^?#]*\.json/i, '{}'],
    // 该源作者的统一维护接口（维护期早已过期仍返回 disabled:true，会让一个已停服的源反复刷 warn）
    [/8\.137\.89\.103:10004/i, '{"code":200,"disabled":false,"maintenance":false,"data":null,"message":"ok"}'],
    // v1.3.1：迟言API(cyapi) 的网易接口 apikey 已失效，远端固定返回 403 {"code":403,"message":"访问被拒绝: 无效的apikey"}。
    // 该后端只是网易多源竞速里的一路候选（残像/chksz/妖狐 已能覆盖），留着实测只会每次取链都打出 403 噪声，
    // 故在本地直接回空对象短路：不产生任何网络请求，getCyapi 拿到 {} 后按"无 url"正常失败，不影响最终取链。
    // 若日后该 apikey 恢复可用，删掉下面这一行即可恢复联网。
    [/cyapi\.top\/API\/netease\.php/i, '{}'],
    // v1.3.2：玉宁熙埋点上报(count.php) 与取链无关，且服务端 mysqli 已报错、固定回 PHP Fatal error HTML
    [/www\.97abc\.com\/count\.php/i, '{"code":200,"msg":"ok"}'],
    // v1.4.4：聚合API(CF / 作者 lerd) 源在脚本加载瞬间就 GET .../init.conf，该域 2026-11-11 实测
    //   服务端固定回 Internal error（v1.3.2 起其 /kg 通道已被判死，属半死后端）。
    //   RETRY_ONCE 的重试+降级只能保证脚本侧不抛错，挡不住宿主网络层「每次真实失败弹一次提示」。
    //   故改为本地合成：值为对象（非字符串），回 code=200 + init.sources 为空，子源据此上报空平台表后
    //   自动退出路由 —— 不发网络、不占超时、不弹窗。日后该域恢复：删掉这一项即可恢复联网。
    [/\/\/api\.music\.lerd\.dpdns\.org\/init\.conf/i,
      { code: 200, data: { update: { version: 0, log: '' }, init: { sources: {} } } }]
  ];

  // 2b) v1.3.2：酷狗链路死后端本地短路表（实测 2026-11-10，逐条见文件头 @since 1.3.2-dual）
  //     酷狗取链会打到 40+ 个第三方接口，其中约 20 个固定失败，每个都要耗到自身超时，
  //     把 kg/128k、kg/320k 直接拖到 20s 总超时。命中即本地快速失败：不发网络、不占超时预算，
  //     子源按「该后端不可用」正常降级到下一个候选。任一端点日后恢复，删掉对应行即可恢复联网。
  var DEAD = [
    // —— 域名级：不可达 / 必鉴权失败 ——
    [/^https?:\/\/zrcdy\.dpdns\.org\//i, '域名连接失败'],
    // v1.4.4：lerd 聚合接口整域判死（2026-11-11 复核，init.conf 固定 Internal error）；
    //   用负向断言放行 init.conf，让它落到上面 SILENT 的本地合成，不被这里抢先判成 404。
    [/^https?:\/\/api\.music\.lerd\.dpdns\.org\/(?!init\.conf)/i,
      'lerd 聚合接口整域不可达(init.conf 已由 SILENT 本地合成)'],
    [/^https?:\/\/175\.27\.166\.236\//i, '老 IP 版海堂，kgqq1 路径已下架(nginx 404)'],
    // v1.4.8：原「HYW 需卡密(固定 401)」整条短路已过时 —— 该端点在公益版 v1.3.0 下实测 200 且返回真实直链，
    //   整条短路会把 kw/tx/wy 一起误杀；服务器真实必败的只有咪咕通道(上方 500 取流失败)，故只掐该通道。
    [/^https?:\/\/103\.79\.184\.97\/api\/music\/url[^#]*[?&]source=migu(&|$)/i,
      'HYW 咪咕通道服务端必失败(上游 500 取流失败)'],
    [/^https?:\/\/source\.shiqianjiang\.cn\//i, '拾千江需公益卡(固定 401)'],
    [/^https?:\/\/v\.yuafeng\.cn\//i, 'yuafeng 未配置 apikey(固定 40001)'],
    // —— 路径级：nginx 404，接口已不存在（同域其它路径仍可用，故只短路该路径）——
    [/^https?:\/\/music\.haitangw\.cc\/kgqq1\//i, '海堂 kgqq1 路径已下架(/kgqq/ 仍可用)'],
    [/^https?:\/\/music\.nxinxz\.com\/kgqq\//i, '念心 music 子域 404(mcp.nianxinxz.com 可用)'],
    [/^https?:\/\/api\.yaohud\.cn\/api\/music\/kgvip/i, '妖狐 kgvip 路径 404(/api/music/kg 可用)'],
    [/^https?:\/\/api\.chksz\.top\/api(\?|$)/i, 'chksz /api 路径 404'],
    // —— v1.4.1：星海聚合后端 yy.zddyr.top 实测死通道（只掐通道，不掐整域）——
    //    该域同时被 src0(星海 v3.2.18，自带 token.php 换 X-Token) 与 src3(K×H)、src8 使用，
    //    整域短理会把 src0 的 kw/kg、src8 的 kg/tx/wy/migu 一起误杀，故按 source 参数精确到通道。
    [/^https?:\/\/yy\.zddyr\.top\/lx\/api\/[^#]*[?&]source=migu(&|$)/i,
      '星海聚合咪咕通道必失败(上游 code=502 取流失败，实测 4/4)'],
    [/^https?:\/\/yy\.zddyr\.top\/lx\/api\/[^#]*[?&]source=tx(&|$)/i,
      '星海聚合QQ通道需认证(固定 code=403 仅对认证用户开放)；已带 X-Token 的调用方不受此限',
      { skipIfHeader: 'x-token' }],
    // ==================== v1.5.0（2026-12-28 逐源实测）新增判死 ====================
    // 判据：① DNS 两路公共解析均 NXDOMAIN/空；② 建连被拒(WinError 10061)；③ 真实歌曲 ID 取链固定超时/404/403；
    //       ④ 返回音频 Range 校验为几秒片段或固定 403 防盗链。命中即本地快速失败：不发网络、不占超时预算。
    // —— 域名级：DNS 不解析 / 建连被拒 ——
    [/^https?:\/\/wyapi\.toubiec\.cn\//i, 'toubiec 域名 DNS 不存在(阿里/CF 双路 NXDOMAIN)'],
    [/^https?:\/\/music\.bxa241d4\.shop\//i, 'HYWmusic 域名 DNS 不存在(NXDOMAIN)'],
    [/^https?:\/\/api\.ygking\.top\//i, 'ygking 域名无解析记录'],
    [/^https?:\/\/yy\.zddyr\.top\//i, '星海 yy.zddyr.top 已无解析记录(整域判死)'],
    [/^https?:\/\/zrcdy\.dpdns\.org\//i, '星海备后端 zrcdy 无解析记录'],
    [/^https?:\/\/ffapi\.cn\//i, 'FFAPI 服务端拒绝连接(WinError 10061)'],
    [/^https?:\/\/171\.80\.3\.\d+:30(35|36|37)\//i, '本地三端口 3035/3036/3037 固定超时(15s)'],
    [/^https?:\/\/m-api\.ceseet\.me\//i, 'fish-music 各端点均返回 HTML 首页而非 JSON'],
    [/^https?:\/\/api-v2\.yuafeng\.cn\//i, '玉宁熙 api-v2 无效 apikey(固定 403)；QQ 档仅回 0.92MB 试听片段'],
    [/^https?:\/\/v\.yuafeng\.cn\//i, '玉宁熙酷狗 apikey 未配置(固定 402/401)'],
    // —— 域名级：超时 / 限流 / 返回错内容 ——
    [/^https?:\/\/cyapi\.top\//i, 'cyapi 固定 15s 超时(无效 apikey)'],
    [/^https?:\/\/api\.cxzja\.cn\//i, '残像 canxiang 固定 15s 超时'],
    [/^https?:\/\/api\.chksz\.top\//i, 'chksz 全部业务路径 404'],
    [/^https?:\/\/api\.yunmge\.com\//i, 'yunmge 返回错内容且每秒限流 1 次(code=511)'],
    [/^https?:\/\/api\.yaohud\.cn\/api\/music\//i, '妖狐各业务路径 503/空 musicurl/VIP 限制(实测 wy/kg/kw/mg 全无有效直链)'],
    // —— 直链级：试听片段 / 防盗链（绝不能占并发位，否则 320k 档被假成功吃掉）——
    [/^https?:\/\/oiapi\.net\/api\/Music_163/i, '溯音163 直链带防盗链，Range 固定 403'],
    // —— 酷狗全平台：官方取链需 ssa 签名(实测 err_code 30020)，三方通道全部失效 ——
    [/^https?:\/\/wwwapi\.kugou\.com\//i, '酷狗官方取链需 ssa 签名(err_code 30020)'],
    [/^https?:\/\/trackercdn\.kugou\.com\//i, '酷狗 trackercdn 需正确 key(固定 Bad key)'],
    [/^https?:\/\/musicserver\.haitangw\.cc\//i, '长青海棠 v1 需客户端签名(AUTH_CREDENTIALS_REJECTED)'],
    [/^https?:\/\/musicapi\.haitangw\.net\/kgqq\//i, '海棠 kg 缺 level 参数(固定 401)']
  ];

  function hasHeader(options, name) {
    var h = options && options.headers;
    if (!h) return false;
    if (typeof h.get === 'function') { try { return !!h.get(name); } catch (e) { } }
    for (var k in h) {
      if (Object.prototype.hasOwnProperty.call(h, k) && String(k).toLowerCase() === name) return !!h[k];
    }
    return false;
  }

  function deadReason(u, options) {
    if (typeof u !== 'string' || u.length === 0) return null;
    for (var i = 0; i < DEAD.length; i++) {
      if (!DEAD[i][0].test(u)) continue;
      var ex = DEAD[i][2];
      // 带豁免头的调用方（例如 src0 携带 X-Token）不算死链，照常联网
      if (ex && ex.skipIfHeader && hasHeader(options, ex.skipIfHeader)) continue;
      return DEAD[i][1];
    }
    // GDStudio 不支持酷狗，固定 400 "Value of `source` is not supported"
    if (/^https?:\/\/music-api\.gdstudio\.xyz\/api\.php\?/i.test(u) && /[?&]source=kg(&|$)/i.test(u)) return 'GDStudio 不支持 source=kg';
    return null;
  }

  function remap(url) {
    if (typeof url !== 'string' || url.length === 0) return url;
    for (var i = 0; i < REMAP.length; i++) {
      if (REMAP[i][0].test(url)) { S.__reqRemap++; return REMAP[i][1]; }
    }
    return url;
  }

  function silentBody(url) {
    if (typeof url !== 'string' || url.length === 0) return null;
    for (var i = 0; i < SILENT.length; i++) {
      if (SILENT[i][0].test(url)) return SILENT[i][1];
    }
    return null;
  }

  // 3) 偶发超时的初始化配置端点：失败自动重试两次（600ms/1200ms 退避），仍失败才向上报错
  // v1.4.4：lerd init.conf 已改由 SILENT 本地合成（不发网络），无需再联网重试，故清空该表；
  //   保留空数组与 needRetry 逻辑，日后遇到新的抖动端点直接往这里加正则即可。
  var RETRY_ONCE = [];

  function needRetry(u) {
    if (typeof u !== 'string') return false;
    for (var i = 0; i < RETRY_ONCE.length; i++) if (RETRY_ONCE[i].test(u)) return true;
    return false;
  }

  lx.request = function (url, options, callback) {
    var u = remap(url);
    // v1.3.2：死后端最先短路 —— 连 1ms 定时器都不排，直接回错误让子源立刻降级到下一候选
    var dead = deadReason(u, options);
    if (dead !== null) {
      S.__reqDead++;
      var dAbort = false;
      var dTimer = setTimeout(function () {
        if (dAbort) return;
        try {
          // 返回"服务端 404"而不是 Error 对象：与本表实测到的真实状态一致，子源按 HTTP 状态即可降级，
          // 也避免跨宿主/跨 vm 边界抛 Error 造成的额外异常栈
          callback && callback(null,
            { statusCode: 404, statusMessage: 'Not Found', headers: { 'content-type': 'text/html' }, body: '' }, '');
        } catch (e) { /* 子源自行处理 */ }
      }, 1);
      return function () { dAbort = true; clearTimeout(dTimer); };
    }
    var body = silentBody(u);
    if (body === null) {
      if (!needRetry(u)) return _req.call(lx, u, options, callback);
      var aborted = false;
      var cur = null;
      var attempt = 0;
      var MAX_RETRY = 2;
      var once = function () {
        if (aborted) return;
        cur = _req.call(lx, u, options, function (err, resp, respBody) {
          if (aborted) return;
          if (err && attempt < MAX_RETRY) {
            attempt++;
            S.__reqRetry = (S.__reqRetry || 0) + 1;
            setTimeout(function () { if (!aborted) once(); }, 600 * attempt);
            return;
          }
          if (err && callback) {
            // v1.2.10：重试耗尽仍失败 → 回一份空配置优雅降级，不再把错误抛给宿主记 warn。
            // 该端点只有「聚合API(lerd)」源用来取平台表，失败时它本就不可用，
            // 空配置等价于「该源无平台」，与失败结果一致，但不再污染启动日志。
            S.__reqDegrade = (S.__reqDegrade || 0) + 1;
            var fallback = '{"code":200,"data":{"update":{"version":0,"log":""},"init":{"sources":{}}}}';
            try {
              return callback(null, { statusCode: 200, statusMessage: 'OK', headers: {}, body: fallback }, fallback);
            } catch (e) {
              return;
            }
          }
          if (callback) callback(err, resp, respBody);
        });
      };
      once();
      return function () {
        aborted = true;
        try { if (cur) cur(); } catch (e) { /* ignore */ }
      };
    }

    S.__reqSilent++;
    var aborted = false;
    var timer = setTimeout(function () {
      if (aborted) return;
      try {
        callback && callback(null, { statusCode: 200, statusMessage: 'OK', headers: {}, body: body }, body);
      } catch (e) { /* 源内部解析失败自行处理，不外抛 */ }
    }, 1);
    return function () { aborted = true; clearTimeout(timer); };
  };
})();

/* ==================== v1.3.0 兼容层打点（不依赖宿主任何扩展能力） ==================== */
(function () {
  var LX = globalThis.__LXCF;
  if (!LX) return;
  var EV = LX.EVENT_NAMES || {};
  var S = globalThis.__lxSwitch = globalThis.__lxSwitch || {};
  var TAG = '[聚合音源 v1.4.8-lite]';
  S.handlerIdx = S.handlerIdx || [];   // 兼容层已记录源索引，这里保留以兼容旧逻辑
  S.sources = S.sources || {};         // 合并后的平台表
  S.reported = false;                  // 是否已完成统一上报
  S.lx = LX;
  S.realSend = (LX.__real && LX.__real.send) || null;

  // 宿主只认这几个平台（其音质表写死在 preload 里），其余平台上报后会出现无音质的空条目
  var KEEP = { kw: 1, kg: 1, tx: 1, wy: 1, mg: 1, local: 1 };

  function report() {
    if (!S.realSend) return;
    try {
      if (typeof S.decorateQualitys === 'function') S.decorateQualitys(S.sources);
      var r = S.realSend.call(LX.__real, EV.inited, { status: true, openDevTools: false, sources: S.sources });
      if (r && typeof r.then === 'function') r.then(null, function () {});
    } catch (e) { /* 宿主只接受一次 inited，补报失败可忽略 */ }
  }

  function absorb(payload) {
    if (!payload || !payload.sources || typeof payload.sources !== 'object') return false;
    var changed = false;
    for (var k in payload.sources) {
      if (!Object.prototype.hasOwnProperty.call(payload.sources, k)) continue;
      if (!KEEP[k]) continue;
      var src = payload.sources[k];
      if (!src || (src.type && src.type !== 'music')) continue;
      var dst = S.sources[k];
      if (!dst) {
        S.sources[k] = {
          type: 'music',
          actions: Array.isArray(src.actions) ? src.actions.slice() : [],
          qualitys: Array.isArray(src.qualitys) ? src.qualitys.slice() : []
        };
        changed = true;
        continue;
      }
      // 同平台被多个源声明时取并集：宿主 handleInit 是「后声明覆盖先声明」，
      // 若直接透传，最后那个只支持 128k 的源会把整包该平台的音质表压成 128k。
      var act = Array.isArray(src.actions) ? src.actions : [];
      for (var ai = 0; ai < act.length; ai++) {
        if (dst.actions.indexOf(act[ai]) < 0) { dst.actions.push(act[ai]); changed = true; }
      }
      var qua = Array.isArray(src.qualitys) ? src.qualitys : [];
      for (var qi = 0; qi < qua.length; qi++) {
        if (dst.qualitys.indexOf(qua[qi]) < 0) { dst.qualitys.push(qua[qi]); changed = true; }
      }
    }
    // 统一上报之后，异步源后补声明的平台再补报一次（宿主只认第一次，失败不影响播放）
    if (changed && S.reported) report();
    return changed;
  }
  S.absorb = absorb;
  LX.__absorb = absorb;   // 兼容层在子源 send('inited') 时回调到这里

  S.lyricHit = 0;
  S.lyricMiss = 0;

  var real = LX.__real || {};
  console.log(TAG + ' 兼容层就绪(宿主 registerRouter=' + (typeof real.registerRouter === 'function') +
    ', getHandlers=' + (typeof real.getHandlers === 'function') +
    ', lx冻结=' + (!!Object.isFrozen(real)) + ')');
})();

/* ==================== 音源: K×H测试 (1.7.17) | 源文件: 洛雪音源6.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 3;
/**
 * @name K×H测试
 * @version 1.7.17
 * @author HYW & Koneko
 * @description Koneko×HYW音源技术测试音源 - 多源聚合 + 多链路回退，支持 5 大平台，集成加密保护
 *  v1.7.17 修复要点：
 *    1. 清除 ikun API (已失效)
 *    2. 清除海棠 API (已失效)
 *  v1.7.16 修复要点：
 *    1. 新增残像 API (网易云，支持 master/jymaster)
 *    2. 填入用户提供的残像 token
 *    3. 网易云第一组加残像（最高优先级）
 *  v1.7.15 修复要点：
 *    1. 新增 QQ 全音质 API (含 master，不需 apikey)
 *    2. 新增星海聚合 API (酷我/酷狗/咪咕)
 *    3. 填入用户提供的酷狗 API 凭据
 *  v1.7.14 修复要点：
 *    1. 填入用户提供的酷狗 API 凭据
 *    2. 更新日志脱敏: 移除所有 URL 和 apikey 暴露
 *    3. 注释脱敏: 移除所有 URL 和 apikey 暴露
 *  v1.7.13 修复要点：
 *    4. 描述字段移除 apikey 暴露（用户要求）
 *  v1.7.12 修复要点：
 *    1. 新增念心 API (mcp.nianxinxz.com) - 酷狗直链，支持全音质 (128k/320k/flac/hires)
 *    2. 念心实测: 返回完整 kuwo.cn 直链，不需二次请求
 *    3. yuafeng 酷狗: music 字段是 m.kugou.com 失效接口，已降级为 fallback
 *    4. 填入用户提供的酷狗 API 凭据
 *  v1.7.11 修复要点：
 *    1. chksz 修复: 路径 /music/wy (404) -> /api/163_music (200，参考玉宁熙用法)
 *    2. chksz level 映射修复: 用网易云标准 level (jymaster 而非 128k)
 *    3. 网易云 master (超清母带) 现在可用！实测拿到完整 master FLAC 直链
 *  v1.7.10 修复要点：
 *    1. 妖狐咪咕: 只有 id 没歌名时，先用 id 调妖狐搜索 API 拿到歌曲名，再请求 URL
 *    2. 酷狗 API: 需要用户填 apikey
 *    3. 描述字段脱敏: 所有 URL 在日志/注释里都不暴露
 *    4. API 配置区: 把需要用户填的 apikey 字段提到最上面，方便配置
 *  v1.7.9 修复要点：
 *    1. 修复 API 域名
 *    2. yunmge 超时: 4s -> 8s
 *    3. 移除音源文件里所有"专属"敏感字眼，改成中性描述（功能保留，描述不暴露细节）
 *  v1.7.8 修复要点：
 *    2. 新增 酷狗 yuafeng API (需 apikey)
 *    3. 新增 酷狗 clientappid: KM20260809C1B8F43A9CE47ADF (玉宁熙/冷雨)
 *    4. 酷狗 API 提示: 用户去对应平台注册可获取更高音质
 *    5. 修复加密 URL 丢字符 bug: _xd() 在 base64 padding 反转后开头是 = 时 break，导致部分 URL 丢首字符
 *  v1.7.6 修复要点：
 *    1. 新增 yunmge 酷我专用通道 (用 _xd 加密)
 *    2. 修复日志系统: 所有 [K×H] 硬编码改为 [K×H]，统一用 SCRIPT_NAME 变量
 *    3. 新增"下载方式"概念: sources 注册时附带 meta.downloadType='test'，初始化日志输出
 *    4. 修复混淆: 新增 _xd() 加密方式 (XOR + 自定义 base64 + 反转)，比原 _e() 更强
 *    5. 重命名音源: SCRIPT_NAME 改为 K×H测试，描述改为 Koneko×HYW音源技术测试音源
 *    6. v1.7.5 修复一并带入: 网易云 MUSIC_U cookie 注入本地 API，修复 /song -> /song/url/v1
 *  v1.7.4 修复要点：
 *    1. 脱敏增强: contentId/copyrightId/songId/songmid参数值脱敏，修复短URL路径(15+字符)遗漏
 *    2. 嵌套编码修复: pattern3跳过已含<<E:>>标记的路径，防止双重编码导致解码失败
 *    3. 日志参数合并: contentId:/copyrightId:标签与值合并为单参数，确保_mask能匹配
 *    4. purl日志修复: QQ专属purl值添加purl=前缀，使脱敏pattern6能正确匹配
 *    5. JSON错误脱敏: fetchJSON的JSON解析错误消息也经过_mask处理
 *  v1.7.5 修复要点：
 *    1. 网易云官方Cookie接入: 新增 API.neteaseCookie (MUSIC_U 凭据，_xd 加密混淆)，注入本地API调用
 *    2. 修复本地网易API路由: /song 路由不存在(404)，改为 NeteaseCloudMusicApi 标准路由 /song/url/v1
 *    3. 修复本地歌词/封面调用: /song?type=lyric|json 改为 /lyric 和 /song/detail
 *    4. 本地网易策略提权: 带上 MUSIC_U 后命中无损/VIP 几率大幅提升，挪到 wy 第一组最高优先级
 *  v1.7.3 修复要点：
 *    1. 日志脱敏: 所有日志输出自动脱敏API key、内部IP、完整URL、Cookie、purl等敏感信息
 *    2. 错误消息脱敏: throw new Error中的JSON.stringify也经过脱敏处理
 *  v1.7.2 修复要点：
 *    1. QQ专属增强: 所有策略携带完整Cookie(uin+qm_keyst+pgv_pvid)，策略B新增专属uin变体
 *    2. 恢复密钥: 内嵌RECOVERY_KEY，支持通过还原脚本恢复完整音源
 *  v1.7.1 修复要点：
 *    1. 修复混淆解码器: LX Music沙箱无Buffer/atob，改用纯JS base64解码
 *    2. QQ音乐专属: 3重策略(ut.y.qq.com GetEVkey + u.y.qq.com platform=23 + ut+key增强)
 *    3. 咪咕快速返回: 不逐层降级，直接尝试请求音质+PQ兜底，优先健康检查
 *    4. 咪咕返回支持音质: 日志输出实际可用音质(128k/320k/flac)
 *    5. 全量代码混淆: API key/URL/敏感数据均经base64+反转编码，防止泄露
 * @homepage Miao-moe
 * @license MIT
 *
 * 支持平台: 网易云音乐、QQ音乐、酷我音乐、酷狗音乐、咪咕音乐
 * 支持音质: 128k, 192k, 320k, flac, flac24bit, hires, atmos, atmos_plus, master
 * 生成时间: 2026-08-10
 *
 * RECOVERY_KEY: HYW_KONEKO_2026_v1_7_17_RESTORE
 */

'use strict'

const { EVENT_NAMES, request, on, send, env, version } = globalThis.__LXCF

// ========== 混淆编解码器 (纯JS实现，兼容LX Music沙箱) ==========
// 编码方式: base64编码后反转字符串，运行时解码还原
// 注意: LX Music沙箱中没有Buffer(Node.js)和atob(浏览器)，必须用纯JS实现
// ========== v1.7.6 新加密系统: XOR + 自定义 base64 + 反转 ==========
// 与原 _d/_e (base64+反转) 并存，新加密值用 "X" 前缀标识
// 静态分析时看不到明文 URL/key/token，必须运行时调用 _xd() 才能解出
const _XOR_KEY = 'KonekoHYW_v176_SecretKey_2026'
const _B64_X = 'ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrqponmlkjihgfedcba9876543210+/'
const _xd = (s) => {
  if (!s || s[0] !== 'X') return s
  try {
    const r = s.slice(1).split('').reverse().join('')
    // v1.7.8 修复: padding = 反转后可能在开头，需要移到末尾再解码
    let padding = ''
    let rest = ''
    for (const c of r) {
      if (c === '=') padding += c
      else rest += c
    }
    const normalized = rest + padding
    let binary = ''
    for (let i = 0; i < normalized.length; i += 4) {
      const a = _B64_X.indexOf(normalized[i])
      const b = _B64_X.indexOf(normalized[i + 1])
      const c = _B64_X.indexOf(normalized[i + 2])
      const d = _B64_X.indexOf(normalized[i + 3])
      if (a < 0 || b < 0) break
      binary += String.fromCharCode((a << 2) | (b >> 4))
      if (c >= 0 && normalized[i + 2] !== '=') binary += String.fromCharCode(((b & 15) << 4) | (c >> 2))
      if (d >= 0 && normalized[i + 3] !== '=') binary += String.fromCharCode(((c & 3) << 6) | d)
    }
    let out = ''
    for (let i = 0; i < binary.length; i++) {
      out += String.fromCharCode(binary.charCodeAt(i) ^ _XOR_KEY.charCodeAt(i % _XOR_KEY.length))
    }
    try { return decodeURIComponent(escape(out)) } catch (e) { return out }
  } catch (e) { return s }
}

// ========== 旧加密系统 (base64 + 反转，仅保留向后兼容) ==========
const _B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

const _d = (s) => {
  try {
    const r = s.split('').reverse().join('')
    let clean = ''
    for (let i = 0; i < r.length; i++) {
      const c = r[i]
      if (_B64.indexOf(c) >= 0 || c === '=') clean += c
    }
    let binary = ''
    for (let i = 0; i < clean.length; i += 4) {
      const a = _B64.indexOf(clean[i])
      const b = _B64.indexOf(clean[i + 1])
      const c = _B64.indexOf(clean[i + 2])
      const d = _B64.indexOf(clean[i + 3])
      if (a < 0 || b < 0) break
      binary += String.fromCharCode((a << 2) | (b >> 4))
      if (c >= 0 && clean[i + 2] !== '=') binary += String.fromCharCode(((b & 15) << 4) | (c >> 2))
      if (d >= 0 && clean[i + 3] !== '=') binary += String.fromCharCode(((c & 3) << 6) | d)
    }
    try { return decodeURIComponent(escape(binary)) } catch (e) { return binary }
  } catch (e) { return s }
}

// _e: 编码函数 (_d的逆操作) - 用于日志脱敏，编码后可用还原脚本解码
const _e = (s) => {
  try {
    // UTF-8 encode
    let binary = ''
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c < 128) binary += String.fromCharCode(c)
      else if (c < 2048) { binary += String.fromCharCode(192 | (c >> 6)); binary += String.fromCharCode(128 | (c & 63)) }
      else { binary += String.fromCharCode(224 | (c >> 12)); binary += String.fromCharCode(128 | ((c >> 6) & 63)); binary += String.fromCharCode(128 | (c & 63)) }
    }
    // Base64 encode
    let b64 = ''
    for (let i = 0; i < binary.length; i += 3) {
      const a = binary.charCodeAt(i)
      const b = i + 1 < binary.length ? binary.charCodeAt(i + 1) : 0
      const c = i + 2 < binary.length ? binary.charCodeAt(i + 2) : 0
      b64 += _B64[a >> 2]
      b64 += _B64[((a & 3) << 4) | (b >> 4)]
      b64 += i + 1 < binary.length ? _B64[((b & 15) << 2) | (c >> 6)] : '='
      b64 += i + 2 < binary.length ? _B64[c & 63] : '='
    }
    // 反转
    return b64.split('').reverse().join('')
  } catch (e) { return s }
}

// ========== 用户配置区 (放最上面方便填写) ==========
// v1.7.10: 把需要用户填的字段提到这里
const USER_CONFIG = {
  // 酷狗 API 凭据 - 在对应平台注册账号获取
  // 格式: ak_ 开头 + 40+ 位字符
  yuafeng_apikey: 'ak_d6c2d3eef8b8d16ac34b1fc38f6bfc198d8c2e6c25f38165',  // 用户填入的 apikey

  // 网易云 MUSIC_U Cookie (可选，已内置了一个默认的)
  // 如果想用自己的网易云账号 cookie，在这里替换
  netease_music_u: '',  // ← 留空则用内置的
}

// ========== API 配置 (混淆编码) ==========
const API = {
  // 本地API
  localQQ:   { base: _d('1MDMzoTO0EjLz4CM44SM3EzLvoDc0RHa'), enabled: true },
  localWy:   { base: _d('2MDMzoTO0EjLz4CM44SM3EzLvoDc0RHa'), enabled: true },
  miguLocal: { base: _d('3MDMzoTO0EjLz4CM44SM3EzLvoDc0RHa'), enabled: true },

  // 第三方API
  toubiec:   { base: _d('uNmLjVWaiV3b05SawFWe39yL6MHc0RHa'), enabled: true },
  ffapi:     { base: _d('=IjdvQnbp9ibj5SawFmZm9yL6MHc0RHa'), enabled: true },
  yaohu:     { base: _d('==wYpNXdt9SawF2LuNmLkVHavFWeukGch9yL6MHc0RHa'), key: _d('==gNBhGRyZkTTZ0Q3cne2R3SnZnb'), enabled: true },

  // 溯音API
  suyinQQ:   { base: _d('jl2c110XRF1LpBXYvQXZu5SawFWav9yL6MHc0RHa'), key: _d('1cTNygTY3AjMlNDZtMGO3gTLkdzYk1iZyMWYtcjYzMTM2YWZtkGchl2b'), enabled: true },
  suyinWy:   { base: _d('==wM2EzXjl2c110LpBXYvQXZu5SawFWav9yL6MHc0RHa'), key: _d('1cTNygTY3AjMlNDZtMGO3gTLkdzYk1iZyMWYtcjYzMTM2YWZtkGchl2b'), enabled: true },
  suyinKw:   { base: _d('=82d1t0LpBXYvQXZu5SawFWav9yL6MHc0RHa'), key: _d('1cTNygTY3AjMlNDZtMGO3gTLkdzYk1iZyMWYtcjYzMTM2YWZtkGchl2b'), enabled: true },

  // 迟言API (cyapi.top)
  cyapi: {
    qq: _d('==AcoBnLjl2c112XxF3LJBVQvA3b05SawFWej9yL6MHc0RHa'),
    wy: _d('whGcuU2chVGdl52LJBVQvA3b05SawFWej9yL6MHc0RHa'),
    key: _d('==wMlRTZ5Q2NxY2N4EWOwUWO4EmNyAjZyEzYxEWZxIGMidjMyQWMzcTO0gzYykTMxM2N0Q2MjFjY5EGM5UGOidTN'),
    enabled: true
  },

  // 非常刀
  chksz:     { base: _d('==QawF2Lw9Gduo3crh2YukGch9yL6MHc0RHa'), enabled: true },

  // 玉宁熙 (yuafeng/枫雨API)
  yuningxi:  { base: _d('==gbj5yZuVmZhVXeuIjdtkGch9yL6MHc0RHa'), key: _d('==wM3gjMyMTOhZ2YiVGN1EGMwYWO2gzMiBDO0QzYmR2YlFTZwEWY2UGOlJ2M2cTM1IDOhljZ1ETO2MDNhF2NzIWZ'), enabled: true },

  // fish-music
  fish:      { base: _d('=UWbuQXZlNXZj5SawFWLt9yL6MHc0RHa'), enabled: true },

  // HYWmusic
  hywmusic:  { base: _d('w9Gaz5CNkFDNyEGei5yYpNXdt9yL6MHc0RHa'), enabled: true },

  // 妖狐咪咕
  yaohuMg:   { base: _d('=U3Zp12Ljl2c112LpBXYv42YuMHd2NGeukGch9yL6MHc0RHa'), enabled: true },

  // v1.7.6: yunmge 酷我专用通道 (用 _xd 加密)
  // 解密脚本见项目根目录 decrypt_v176.py
  yunmge: {
    url:   _xd('XmtsSLVWXopEJuh8OBlpQyBZCTRtKcNpGu1cO7B6AEsIUzhcR'),
    key:   _xd('X=l7YKJ8UkQ7zdsoWVhUC34ZFRJoKQQEPWcEJGMJMkYtZVZYyrg7vxoUHS1sP'),
    token: _xd('X=t8CeBdEVVtzQItvINdJCcoM2RZZRZFKc9DxzsdEDAEv'),
    enabled: true
  },

  // v1.7.5: 网易云官方 Cookie (MUSIC_U) - 用 _xd 新加密
  neteaseCookie: _xd('X9ICz2ZEuWI8Jo9ozmAZwQJGTGtTuvoEEj5EvZx6YSdYKF4tMIAFQIknzL1Jwa1TBikmDGMbDD0JwZBZZf0VF1U9RcNUFHdcwYJmNn4TS/4rPtBoPRVtYXVdzMQEXYU8HoZbAjIJxZFqyncnuxM8QlpbvWlJY9o7GI8tInBWRGw7yUFZXKgTUzdtPHIUDzkZwYxZYkYVCMBaRYIURq8YxZZtGgUYBQlXCm1rO1QtwYNmAOUru7B8InRozeAZYSNazEp7uw0URBsEXYV6YWt7KxMSIGwaQmR7AVZJwb5sVkgmOxI8DyMCw9Edxy5VEKVFRWYrEjwDw7QSJwNsT4woPxcUC+EmwXNJT5ZEWMwoMFw8Bv5ZYXNWSElnWzcURu0UuLZ6YccTKmltJEgFRwEcyaMJYKw7yyZCPjB8DxQCYXFmwikWR/EWFPMEFC17wLJSJhwDydobCGwUO3w6XWVtTOEEX7V8HmV8ziYdWRVpzpssWv0oFCgoxZBtwW5TLppZJmB9EplTyXRdxTg7Vt8ZCGMrCC4SYUZJxx9GE1MpEVkURqcnY9wSNyNDSO5UDp1EOPxtX7ACyRwXvYEoJsNrUwVtZaIpSsYTvhpXRllHvWx6YawTKFkmMFMWREwDTY5tZ65sVBpCOzIoPz0ZZ6ESYv59FMRaEOk8EEhIYVpdMfUcSQpbCG8UC24JYYBdTRIEXVI8NIAbBzVJYWB9zG9DXDgEFedUv6YtxUx7Kx4mIpJpDwUIy6USwToIAzp6EuIbPAQ6wOBdXeYVFKVGFcxrEIhcwasZImYTTMl8DxkbP0YZxRZdT/ZoXYMoHsxbUABdWVBpAH1sukpEFhlXuaw6ZTtDJppdJxQpDtF7zLBtYUAnAB9CDfd8Cj1SYZtZYjkWF4AWRVwoEjo7WaQZIyFsTPdrFJoECRBtZawJy5NXXTMXICYrVfUZwbYWyrkYWf1XEjpHWawSwccTGD0JGpBpRqBYz9E6YK4cyh0CPfBbOiNCwTBCxlsVE2EWCVYECnwTxUJ6MgUczd8UCx4oO1ISxZxCyM8ox6N8MrJUBgw6WVFaymIDSdtXO0lqY'),


  // v1.7.10: 酷狗 yuafeng API
  // ⚠️ apikey 从 USER_CONFIG.yuafeng_apikey 读取
  // ⚠️ clientid 已内置
  yuafeng: {
    url: _xd('X=9tY5N9CCoUxJFsPygJVMQJK3ZoEV0JxsB6AEsIUzhcR'),
    apikey: USER_CONFIG.yuafeng_apikey || '',  // 从 USER_CONFIG 读取
    clientid: _xd('X=J6T5R8ucBbHrB8AA5JwZFqAmUTvAoEExQXZ'),
    enabled: !!USER_CONFIG.yuafeng_apikey  // 没填就禁用，避免无效请求
  },

  // v1.7.16: 残像 API (网易云，支持 master/jymaster)
  canxiang: {
    url: _xd('XTxZS+h8HQEVxJFsPygJVMIJLo5VEu1cO7B6AEsIUzhcR'),
    token: _xd('XX5ZAlRoDCwtyoNbOxRZHS1sP'),
    enabled: true
  },

  // v1.7.15: QQ 全音质 API (含 master，不需 apikey)
  ygking: {
    url: _xd('X=NJTJVVXopEJuh8OBl9LyVYCVhtL9VoGu1cO7B6AEsIUzhcR'),
    enabled: true
  },

  // v1.7.15: 星海聚合 API (酷我/酷狗/咪咕)
  xinghai: {
    url: _xd('X==JSAQpKD8cQyEISChFRnR8FOsoQfB6AEsIUzhcR'),
    enabled: true
  },


  // v1.7.12: 念心 API - 酷狗直链
  // 实测: 128k/320k/flac/hires 全部支持，返回完整直链
  nianxin: {
    url: _xd('X=1rCS0IV9tSNtdsWTVpX4xoDW8sNDBJAL9YSP9IK+1EDuBZK3B6AEsIUzhcR'),
    enabled: true
  },

  // QQ音乐专属配置
  qqDirect: {
    key: _d('=ElZalmdyZ3VSJ1Qhp1bJh3YwNXNxdXSHJVRCpXcYhTcjd0Z3UDMjdnTOB3QFh1Xj9VQa1mRmJ0QtxWRsV3a1JGM30iVrBHW2Uzbwg2TtZUbo50MmNDRwY3YD50MrNjNfx0XI9VU'),
    uin: _d('==ANxgTO5IjN3YzM'),
    enabled: true
  },
}

const SCRIPT_NAME = 'K×H测试'
const SCRIPT_VERSION = '1.6.2-lite-261228'
const SCRIPT_DESC = 'K×H音源 1.6.0：按实测音质能力严格分档（FLAC/MP3），不做脚本内降级，无对应音源直接提示'
const DOWNLOAD_TYPE = '测试'
const SUPPORTED_SOURCES = ['wy', 'tx', 'kw', 'kg', 'mg']

const PLATFORM_NAMES = {
  wy: '网易云音乐', tx: 'QQ音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐'
}

// 音质映射
const QMAP = {
  '128k': '128', '192k': '192', '320k': '320',
  'flac': 'flac', 'flac24bit': 'flac24bit',
  'hires': 'hires', 'atmos': 'atmos', 'atmos_plus': 'atmos_plus', 'master': 'master'
}

// v1.6.0：脚本内降级链全部取消（每档只含自身）。
//   降级权交回洛雪本体：洛雪设置允许降级 → 它自己按低音质重发请求；
//   设置不允许降级 → 本脚本直接抛「无音源」，由洛雪提示，绝不偷偷塞低音质文件。
const QUALITY_FALLBACK = {
  'master':      ['master'],
  'hires':       ['hires'],
  'flac24bit':   ['flac24bit'],
  'flac':        ['flac'],
  'atmos':       ['atmos'],
  'atmos_plus':  ['atmos_plus'],
  '320k':        ['320k'],
  '192k':        ['192k'],
  '128k':        ['128k'],
}

// v1.6.0：音质分档归一化 —— 全平台只认三档真实能力
//   lossless : flac / flac24bit / hires / master / atmos / atmos_plus（真 fLaC 容器）
//   320k     : 320k / 192k（满码率 mp3，192k 请求按 320k 向上取）
//   128k     : 128k
const QUALITY_TIER = {
  master: 'lossless', hires: 'lossless', flac24bit: 'lossless', flac: 'lossless',
  atmos: 'lossless', atmos_plus: 'lossless',
  '320k': '320k', '192k': '320k',
  '128k': '128k',
}
const TIER_LABEL = { lossless: 'FLAC无损', '320k': 'MP3·320K', '128k': 'MP3·128K' }
const tierOf = (q) => QUALITY_TIER[String(q || '').toLowerCase()] || '128k'

// v1.7.0: 各平台实际支持音质（用于日志输出和初始化声明）
// v1.6.0：以下为 2026-12-28 逐后端实测后「真实能给到」的音质，非宣称值
const PLATFORM_QUALITIES = {
  wy: { supported: ['128k', '320k', 'flac'], note: '念心/GDStudio 实测 fLaC 30~110MB 真无损' },
  tx: { supported: ['128k', '320k', 'flac'], note: 'vkeys 实测 fLaC 52.83MB / 1647kbps' },
  kg: { supported: ['128k', '320k', 'flac'], note: '10379 实测 fLaC 30.17MB / 940kbps' },
  kw: { supported: ['128k', '320k'], note: '只到 mp3；官方无损档实为 48kbps AAC 假无损，已剔除' },
  mg: { supported: [], note: '无可用后端（官方 SQ 无直链，三方全死）' },
}

// ========== 日志脱敏系统 (可逆编码) ==========
// 敏感信息用_e()编码后包裹在<<E:...>>中，普通用户看到的是乱码
// 拥有还原脚本+密钥的开发者可以解码还原
const _mask = (s) => {
  if (!s) return s
  let r = String(s)
  // 1. 脱敏URL中的敏感参数值 (key, token, contentId, copyrightId等)
  r = r.replace(/([?&](?:key|apikey|api_key|token|access_token|qm_keyst|qqmusic_key|psrf_qqaccess_token|contentId|copyrightId|songId|songmid)=)([^&\s"'<>]+)/gi, (m, p1, p2) => p1 + '<<E:' + _e(p2) + '>>')
  // 2. 脱敏内部IP地址后两段
  r = r.replace(/(\d{1,3}\.\d{1,3})\.(\d{1,3}\.\d{1,3})(:\d+)?/g, (m, p1, p2, p3) => p1 + '.<<E:' + _e(p2) + '>>' + (p3 || ''))
  // 3. 脱敏完整音频URL路径 (保留域名，跳过已含<<E:>>标记的路径防止嵌套编码)
  r = r.replace(/(https?:\/\/[^/]+\/)([^\s"'<>]{15,})/g, (m, p1, p2) => p2.includes('<<E:') ? m : p1 + '<<E:' + _e(p2) + '>>')
  // 4. 脱敏contentId/copyrightId (URL参数和错误消息中均生效)
  r = r.replace(/(contentId[=:]\s?)(\d+)/gi, (m, p1, p2) => p1 + '<<E:' + _e(p2) + '>>')
  r = r.replace(/(copyrightId[=:]\s?)(\d+)/gi, (m, p1, p2) => p1 + '<<E:' + _e(p2) + '>>')
  // 5. 脱敏Cookie中的敏感值
  r = r.replace(/(qm_keyst=)([^;\s<>]+)/gi, (m, p1, p2) => p1 + '<<E:' + _e(p2) + '>>')
  r = r.replace(/(uin=o)(\d+)/gi, (m, p1, p2) => p1 + '<<E:' + _e(p2) + '>>')
  // 6. 脱敏purl路径
  r = r.replace(/(purl[=:]\s?)([^\s"'<>]{10,})/gi, (m, p1, p2) => p1 + '<<E:' + _e(p2) + '>>')
  return r
}

// 批量脱敏日志参数
const _maskArgs = (args) => args.map(a => {
  if (typeof a === 'string') return _mask(a)
  if (typeof a === 'object') {
    try { return _mask(JSON.stringify(a)) } catch (e) { return '[obj]' }
  }
  return a
})

// ========== 日志系统 (v1.7.6: 改用 SCRIPT_NAME) ==========
const _LOG_TAG = `[${SCRIPT_NAME}]`
const log = {
  i: (...a) => { try { console.log(_LOG_TAG, ..._maskArgs(a)) } catch (e) {} },
  e: (...a) => { try { console.error(`${_LOG_TAG} ERR`, ..._maskArgs(a)) } catch (e) {} },
  w: (...a) => { try { console.warn(`${_LOG_TAG} WARN`, ..._maskArgs(a)) } catch (e) {} },
  d: (...a) => { try { console.debug(`${_LOG_TAG} DBG`, ..._maskArgs(a)) } catch (e) {} },
  t: (level, ...a) => {
    try {
      const ts = new Date().toISOString().substring(11, 19)
      const fn = level === 'e' ? console.error : level === 'w' ? console.warn : console.log
      fn(`[${SCRIPT_NAME} ${ts}]`, ..._maskArgs(a))
    } catch (e) {}
  },
}

// ========== HTTP工具 ==========
const DEFAULT_TIMEOUT = 4000

const http = (url, opts = {}) => new Promise((resolve, reject) => {
  const defaultOpts = {
    method: 'GET',
    timeout: DEFAULT_TIMEOUT,
    headers: { 'X-Client-Software': 'lx' }
  }
  const finalOpts = { ...defaultOpts, ...opts }
  log.d('HTTP', finalOpts.method, url.substring(0, 120))
  request(url, finalOpts, (err, resp) => {
    if (err) {
      log.d('HTTP错误:', err.message || err)
      return reject(new Error('请求错误: ' + (err.message || err)))
    }
    let body = resp?.body
    if (typeof body === 'string') {
      const trimmed = body.trim()
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try { body = JSON.parse(trimmed) } catch (e) { /* 保留原始字符串 */ }
      }
    }
    resolve({
      statusCode: resp?.statusCode ?? 0,
      headers: resp?.headers || {},
      body: body
    })
  })
})

const isValidJsonResponse = (resp) => {
  if (!resp || resp.statusCode >= 400) return false
  const body = resp.body
  if (!body) return false
  if (typeof body === 'object') return true
  if (typeof body === 'string') {
    const trimmed = body.trim().toLowerCase()
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) return false
    if (trimmed.includes('cloudflare') && trimmed.includes('challenge')) return false
    if (trimmed.includes('just a moment')) return false
  }
  return true
}

const fetchJSON = async (url, opts = {}) => {
  const resp = await http(url, opts)
  if (!isValidJsonResponse(resp)) {
    throw new Error('HTTP ' + resp.statusCode + ': ' + _mask(url).substring(0, 60))
  }
  let body = resp.body
  if (typeof body === 'string') {
    const trimmed = body.trim()
    try { body = JSON.parse(trimmed) } catch (e) {
      throw new Error('JSON解析失败: ' + _mask(trimmed).substring(0, 100))
    }
  }
  return body
}

const httpGet = async (url, params = {}) => {
  const queryStr = Object.keys(params)
    .filter(k => params[k] !== undefined && params[k] !== null)
    .map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k]))
    .join('&')
  const sep = url.includes('?') ? '&' : '?'
  const fullUrl = url + (queryStr ? sep + queryStr : '')
  return fetchJSON(fullUrl, { method: 'GET', timeout: DEFAULT_TIMEOUT })
}

const httpPost = async (url, body = {}, timeout = DEFAULT_TIMEOUT) => {
  return fetchJSON(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    timeout: timeout
  })
}

// 从歌曲信息中提取ID
const getId = (info) => {
  if (!info || typeof info !== 'object') return ''
  const id = info.songmid || info.songId || info.id || info.hash || info.rid || info.musicId || info.copyrightId || info.songid || info.mid || info.strMediaMid || info.FileHash || info.fileHash || info.copyrightid || ''
  if (id) return String(id)
  const src = info.source || ''
  switch (src) {
    case 'kg': return String(info.hash || info.FileHash || info.fileHash || info.songId || info.id || '')
    case 'tx': return String(info.songmid || info.strMediaMid || info.mid || info.songId || info.id || '')
    case 'wy': return String(info.songId || info.id || info.songmid || '')
    case 'kw': return String(info.songId || info.rid || info.musicId || info.id || info.songmid || '')
    case 'mg': return String(info.copyrightId || info.songId || info.songmid || info.id || '')
    default: return String(info.songId || info.songmid || info.id || info.hash || '')
  }
}

// v1.4.2：播放页/详情页 URL 识别（不是音频流）
//   妖狐酷狗搜索失败时原样回吐 www.kugou.com/song/#hash=xxx（实测 12 首中 6 首）；
//   FFAPI 类后端把入参页面 URL 当结果回显时也是这种形态。
//   旧校验里 'kugou.com' 属白名单，这些页面链接会被判为有效 → 假成功 → 播放器反复重试同一首。
const PAGE_URL_RE = /(kugou\.com\/song\/#|kugou\.com\/mixsong|y\.qq\.com\/n\/ryqq\/songDetail|music\.163\.com\/song\?id=|kuwo\.cn\/play_detail|music\.migu\.cn\/v3\/music\/song\/)/i

const isValidAudioUrl = (url) => {
  if (!url || typeof url !== 'string') return false
  if (!url.startsWith('http://') && !url.startsWith('https://')) return false
  if (PAGE_URL_RE.test(url)) return false
  if (url.includes('404') && url.length < 50) return false
  const lower = url.toLowerCase()
  const audioPatterns = ['.mp3', '.flac', '.m4a', '.ogg', '.wav', 'music.126.net', 'qqmusic', 'kuwo.cn', 'kugou.com', 'migu', 'music']
  return audioPatterns.some(p => lower.includes(p))
}

// v1.4.2：酷狗(kg)通道专用校验 —— 只认酷狗自家 CDN，杜绝「kg 请求落成酷我 CDN」
//   背景：src3 kg 组的「念心酷狗」把 hash 丢给酷我曲库做替身，返回 car-*.kuwo.cn 的 .m4a
//   （AAC 128~192k，非请求的 320k mp3，版本也可能与酷狗曲目不同）；星海偶发 502/超时时它就抢到，
//   表现即「kg 拿到酷我链接 → 音质掉档 / 版本不符 / 切歌后仍在放同一首」。
const FOREIGN_HOST_RE = /(^|\.)(kuwo\.cn|163\.com|qq\.com|migu\.cn)$/i
const isKgAudioUrl = (url) => {
  if (!isValidAudioUrl(url)) return false
  const m = String(url).match(/^https?:\/\/([^\/:]+)/i)
  if (!m) return false
  const host = m[1].toLowerCase()
  if (FOREIGN_HOST_RE.test(host)) return false                       // 酷我/网易/QQ/咪咕域：跨平台替身
  if (/(^|\.)kugou\.com$/.test(host)) return host !== 'www.kugou.com' // 酷狗 CDN；www 只可能是网页
  return true                                                        // 第三方自建反代域放行，外层 probeUrl 实测把关
}

// v1.4.5：音质护栏方向反转 —— 「禁止向下降级，允许向上越级」（用户定调 2026-11-11）
//   向上允许：请求 128k/192k/320k 时拿到 .flac/.ape/.wav 等无损直链，不再拦截；
//   向下禁止：请求 320k/192k 时拿到 m4a/mp4/aac/opus 等低质容器直链，判负，
//             让同组真正给高码率 mp3 的后端继续竞速（v1.4.4 实测 7/10 首降质即此漏洞）。
//   本层只做容器级快筛（零网络开销）；码率级精判由外层调度 probeUrl 实测兜底。
const LOSSLESS_QUALITY = { flac: 1, flac24bit: 1, hires: 1, atmos: 1, atmos_plus: 1, master: 1 }
const LOSSLESS_EXT_RE = /\.(flac|dsf|dff|ape|aif|aiff|wav)$/i
const LOW_CONTAINER_RE = /\.(m4a|mp4|aac|opus|mgg|mflac)$/i
// v1.5.0：QQ 音乐官方「高品」容器就是 m4a（C600 前缀 = 320k m4a）。
//   旧规则把 m4a 一律判降质，会让回响等 QQ 后端的正规 320k 整曲被误杀，导致 tx 全灭。
//   仅对 QQ 官方 CDN 的 .m4a/.mp4 放行，其它平台仍按原规则判降质。
const QQ_HQ_M4A_RE = /^https?:\/\/(isure\d*\.stream\.qqmusic\.qqmusic\.qq\.com|isure\d*\.stream\.qqmusic\.qq\.com|aqqmusic\.tc\.qq\.com|wsstreamqqmusic\.qq\.com)\/[^?]*\.(m4a|mp4)/i
const isDowngradeContainer = (url, quality) => {
  const q = String(quality || '').toLowerCase()
  if (LOSSLESS_QUALITY[q]) return false
  const p = String(url || '').split('?')[0]
  if (LOSSLESS_EXT_RE.test(p)) return false
  if (QQ_HQ_M4A_RE.test(String(url || ''))) return false
  // v1.6.0：128k 档拿到 m4a/AAC 属向上越级（实测 193kbps > 128k），不算降质
  if (tierOf(q) === '128k') return false
  if (LOW_CONTAINER_RE.test(p)) return true
  if (q === '320k' && /\.ogg$/i.test(p)) return true
  return false
}
const isOverGradeLossless = () => false

const extractUrl = (data) => {
  if (!data) return ''
  if (typeof data === 'string') return data.startsWith('http') ? data : ''
  if (typeof data !== 'object') return ''
  if (typeof data.url === 'string' && data.url.startsWith('http')) return data.url
  if (data.data) {
    if (typeof data.data === 'string' && data.data.startsWith('http')) return data.data
    if (typeof data.data.url === 'string' && data.data.url.startsWith('http')) return data.data.url
    if (data.data.vipmusic && typeof data.data.vipmusic.url === 'string' && data.data.vipmusic.url.startsWith('http')) return data.data.vipmusic.url
    if (typeof data.data.play_url === 'string' && data.data.play_url.startsWith('http')) return data.data.play_url
    if (Array.isArray(data.data) && data.data.length > 0) {
      if (typeof data.data[0].url === 'string' && data.data[0].url.startsWith('http')) return data.data[0].url
      if (typeof data.data[0] === 'string' && data.data[0].startsWith('http')) return data.data[0]
    }
  }
  if ((data.code === 200 || data.code === 0 || data.status === 200) && data.data) {
    return extractUrl({ data: data.data })
  }
  if (data.text && typeof data.text === 'string') {
    const match = data.text.match(/https?:\/\/[^\s"']+/)
    if (match) return match[0]
  }
  if (data.data && data.data.text && typeof data.data.text === 'string') {
    const match = data.data.text.match(/https?:\/\/[^\s"']+/)
    if (match) return match[0]
  }
  return ''
}

// ========== API实现 ==========

// 1. 本地QQ (3035)
const getLocalQQ = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const typeMap = { '128k': 'MP3_128', '192k': 'MP3_320', '320k': 'MP3_320', 'flac': 'FLAC', 'flac24bit': 'Master', 'hires': 'Master', 'master': 'Master' }
  log.d('本地QQ请求:', id, q)
  const data = await httpGet(`${API.localQQ.base}/song/urls`, { mids: id, type: typeMap[q] || 'MP3_128' })
  const url = extractUrl(data) || (data && data.data && data.data[id] && data.data[id].url) || ''
  if (url) return url
  throw new Error('localQQ fail: ' + _mask(JSON.stringify(data)).substring(0, 100))
}

// 2. 本地网易 (3036)
const getLocalWy = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const levelMap = { '128k': 'standard', '192k': 'exhigh', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'hires', 'hires': 'hires', 'master': 'jymaster' }
  log.d('本地网易请求:', id, q)
  // v1.7.5: 修复路由 /song -> /song/url/v1，注入 MUSIC_U cookie
  const data = await httpPost(`${API.localWy.base}/song/url/v1`, {
    id: id,
    level: levelMap[q] || 'standard',
    encodeType: 'flac',
    cookie: API.neteaseCookie,
  })
  if (data && data.code === 200 && Array.isArray(data.data) && data.data[0] && data.data[0].url) {
    return data.data[0].url
  }
  const url = extractUrl(data)
  if (url) return url
  throw new Error('localWy fail: ' + _mask(JSON.stringify(data)).substring(0, 100))
}

// 3. Toubiec (网易)
const getToubiec = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const levelMap = { '128k': 'standard', '192k': 'exhigh', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'hires' }
  log.d('Toubiec请求:', id, q)
  const data = await httpGet(`${API.toubiec.base}/song`, { id: id, level: levelMap[q] || 'standard' })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('toubiec fail')
}

// 4. FFAPI
const getFFAPI = async (info, q) => {
  const id = getId(info)
  const src = info.source
  if (!id) throw new Error('no id')
  let url = ''
  if (src === 'tx') url = `https://y.qq.com/n/ryqq/songDetail/${id}`
  else if (src === 'wy') url = `https://music.163.com/song?id=${id}`
  else if (src === 'kw') url = `https://www.kuwo.cn/play_detail/${id}`
  else if (src === 'kg') url = `https://www.kugou.com/song/#hash=${id}`
  else if (src === 'mg') url = `https://music.migu.cn/v3/music/song/${id}`
  else throw new Error('unsupported src: ' + src)
  log.d('FFAPI请求:', src, id)
  const data = await httpGet(`${API.ffapi.base}/songurl`, { url: url })
  const u = extractUrl(data)
  if (u) return u
  throw new Error('ffapi fail')
}

// 5. 妖狐 - 酷我 (搜索模式返回FLAC无损)
// v1.7.6: yunmge 酷我专用通道 (URL/key/token 已 _xd 加密)
//   返回 data.all_bitrates 数组，按音质选最佳 bitrate 取 play_url
// v1.7.8: 酷狗 yuafeng API (POST/GET, 需 apikey)
// 注意: apikey 从 USER_CONFIG.yuafeng_apikey 读取
const getYuafengKg = async (info, q) => {
  if (!API.yuafeng.apikey) {
    throw new Error('yuafengKg: 未配置 apikey')
  }
  const hash = info.hash || info.songmid || info.id || ''
  if (!hash) throw new Error('yuafengKg: no hash')
  log.d('yuafeng酷狗请求:', hash, q)
  const data = await httpGet(API.yuafeng.url, {
    apikey: API.yuafeng.apikey,
    hash: hash,
    msg: (info.songName || '') + ' ' + (info.singer || ''),
    n: 1,
  })
  if (data && data.code === 200) {
    const url = data.url || (data.data && data.data.url) || ''
    if (url && isValidAudioUrl(url)) {
      log.d('yuafeng酷狗成功:', q)
      return url
    }
  }
  throw new Error('yuafengKg fail: code=' + (data?.code ?? 'null'))
}

// v1.7.12: 念心酷狗 API (mcp.nianxinxz.com) - 直接返回 kuwo.cn 直链
// 实测: 支持 128k/320k/flac/hires，返回完整直链不需二次请求
const getNianxinKg = async (info, q) => {
  const hash = info.hash || info.songmid || info.id || ''
  if (!hash) throw new Error('nianxinKg: no hash')
  // 念心 level 映射（实测支持）
  const levelMap = {
    '128k': '128kmp3',
    '192k': '320kmp3',  // 没专门 192k，降级到 320k
    '320k': '320kmp3',
    'flac': '2000kflac',
    'flac24bit': '4000kflac',
    'hires': 'hires',
    'master': '4000kflac',  // 念心没有 master，用最高 4000kflac
    'atmos': '4000kflac',
    'atmos_plus': '4000kflac',
  }
  const level = levelMap[q] || '320kmp3'
  log.d('念心酷狗请求:', hash, q, '->', level)
  const data = await httpGet(API.nianxin.url, { id: hash, level: level }, 8000)
  // 返回: { code: 200, msg: '换源成功', url: '<直链>' }
  // v1.4.2：念心对部分 id 会回 code=200 + url:'None' 的伪成功；且它返回的是酷我曲库替身
  //   （car-*.kuwo.cn 的 .m4a，非酷狗 320k mp3），本函数已不再进入 kg 通道，
  //   这里保留严格校验以防日后被重新挂回：非酷狗域一律判失败。
  if (data && data.code === 200 && data.url && isKgAudioUrl(data.url)) {
    log.d('念心酷狗成功:', q, '(level=' + level + ')')
    return data.url
  }
  throw new Error('nianxinKg fail(非酷狗直链或伪成功): code=' + (data?.code ?? 'null') + ' url=' + String(data?.url || '').substring(0, 60))
}

// v1.7.16: 残像 API (网易云)
// GET /api/wyymusic?token=<token>&msg=<keyword>&n=1&type=<quality>
// 或 GET /api/wyymusic?token=<token>&id=<songId>&type=<quality>
// 返回: { code: 200, data: { url, quality, cover, lyric, ... } }
const getCanxiang = async (info, q) => {
  const id = info.songId || info.id || info.songmid || ''
  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  
  // 音质映射
  const qMap = {
    '128k': '128k', '192k': '320k', '320k': '320k',
    'flac': 'flac', 'flac24bit': 'hires', 'hires': 'hires',
    'master': 'jymaster', 'atmos': 'jymaster', 'atmos_plus': 'jymaster',
  }
  const type = qMap[q] || '320k'
  
  log.d('残像请求:', id || (songName + singer), q, '->', type)
  
  // 优先用 id 直接调，没有 id 用 msg 搜索
  const params = { token: API.canxiang.token, type: type }
  if (id) {
    params.id = String(id)
  } else if (songName) {
    params.msg = songName + (singer ? ' ' + singer : '')
    params.n = 1
  } else {
    throw new Error('canxiang: no id and no songName')
  }
  
  const data = await httpGet(API.canxiang.url, params, 8000)
  
  if (data && data.code === 200 && data.data && data.data.url) {
    log.d('残像成功:', q, '(type=' + type + ', quality=' + (data.data.quality || '?') + ')')
    return data.data.url
  }
  throw new Error('canxiang fail: code=' + (data?.code ?? 'null') + ' msg=' + (data?.msg || '').substring(0, 60))
}

// v1.7.15: QQ 全音质 API (含 master)
// GET /api/song/url?mid={mid}&quality={128|320|flac|hires|master}
// 返回: { code: 0, data: { "<mid>": "<url>" } }
const getYgkingTx = async (info, q) => {
  const mid = info.songmid || info.strMediaMid || info.mediaMid || info.id || ''
  if (!mid) throw new Error('ygking: no mid')
  // 音质映射
  const qMap = {
    '128k': '128', '192k': '320', '320k': '320',
    'flac': 'flac', 'flac24bit': 'hires', 'hires': 'hires',
    'master': 'master', 'atmos': 'master', 'atmos_plus': 'master',
  }
  const quality = qMap[q] || '320'
  log.d('ygking QQ请求:', mid, q, '->', quality)
  const data = await httpGet(API.ygking.url, { mid: mid, quality: quality }, 8000)
  // 返回: { code: 0, data: { "<mid>": "<url>" } }
  if (data && data.code === 0 && data.data) {
    const url = data.data[mid] || data.data[Object.keys(data.data)[0]] || ''
    if (url && isValidAudioUrl(url)) {
      log.d('ygking QQ成功:', q, '(quality=' + quality + ')')
      return url
    }
  }
  throw new Error('ygking fail: code=' + (data?.code ?? 'null'))
}

// v1.7.15: 星海聚合 API (酷我/酷狗/咪咕)
// GET /lx/api/?source={kw|kg|migu}&name={name}&songmid={id}&quality={quality}
// 返回: { code: 200, url: "<直链>" }
const getXinghai = async (source, info, q) => {
  const id = source === 'kg' ? (info.hash || info.songmid || info.id || '')
           : source === 'migu' ? (info.songId || info.contentId || info.id || '')
           : (info.songmid || info.rid || info.id || '')
  if (!id) throw new Error('xinghai: no id for source=' + source)
  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  const name = songName + (singer ? ' ' + singer : '')
  // 音质映射
  const qMap = {
    '128k': '128kmp3', '192k': '320kmp3', '320k': '320kmp3',
    'flac': 'flac', 'flac24bit': 'hires', 'hires': 'hires',
    'master': 'flac', 'atmos': 'flac', 'atmos_plus': 'flac',
  }
  const quality = qMap[q] || '320kmp3'
  log.d('星海请求:', source, id, q, '->', quality)
  const data = await httpGet(API.xinghai.url, {
    source: source, name: name, songmid: String(id), quality: quality,
  }, 8000)
  if (data && data.code === 200 && data.url) {
    log.d('星海成功:', source, q)
    return data.url
  }
  throw new Error('xinghai fail: code=' + (data?.code ?? 'null') + ' msg=' + (data?.message || '').substring(0, 60))
}

const getXinghaiKw = (info, q) => getXinghai('kw', info, q)
const getXinghaiKg = (info, q) => getXinghai('kg', info, q)
const getXinghaiMg = (info, q) => getXinghai('migu', info, q)

const getYunmgeKw = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('yunmgeKw: no id')

  // 音质 → bitrate 映射（yunmge 返回的 bitrate 是数字: 128/192/320/2000/4000）
  const brMap = {
    '128k': 128, '192k': 192, '320k': 320,
    'flac': 2000, 'flac24bit': 2000, 'hires': 4000,
    'atmos': 4000, 'atmos_plus': 4000, 'master': 4000
  }
  // 音质降级链（yunmge 视角）
  const brFallback = {
    '4000': [4000, 2000, 320, 192, 128],
    '2000': [2000, 320, 192, 128],
    '320':  [320, 192, 128],
    '192':  [192, 128],
    '128':  [128],
  }
  const wantBr = brMap[q] || 320
  const tryBrs = brFallback[String(wantBr)] || [wantBr]

  log.d('yunmge酷我请求:', id, q, '->', wantBr)
  const data = await httpGet(API.yunmge.url, {
    key: API.yunmge.key,
    token: API.yunmge.token,
    id: id,
  }, 8000)  // v1.7.9: 8s 超时，避免竞速被 abort

  if (!data || data.code !== 200 || !data.data) {
    throw new Error('yunmgeKw fail: code=' + (data?.code ?? 'null') + ' msg=' + _mask(JSON.stringify(data)).substring(0, 80))
  }

  const allBrs = data.data.all_bitrates || []
  if (allBrs.length === 0) {
    throw new Error('yunmgeKw: no all_bitrates')
  }

  // 按降级链选最佳 bitrate
  for (const br of tryBrs) {
    const item = allBrs.find(b => b.bitrate === br || String(b.bitrate) === String(br))
    if (item && item.play_url) {
      log.d('yunmge酷我成功:', 'bitrate=' + item.bitrate, 'label=' + (item.label || ''))
      return item.play_url
    }
  }

  // 兜底：返回第一个可用 url
  for (const item of allBrs) {
    if (item.play_url) {
      log.d('yunmge酷我兜底返回:', 'bitrate=' + item.bitrate)
      return item.play_url
    }
  }

  throw new Error('yunmgeKw: all play_url empty')
}

const getYaohuKw = async (info, q) => {
  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  if (songName) {
    const searchKey = songName + singer
    log.d('妖狐酷我搜索:', searchKey)
    const data = await httpGet(`${API.yaohu.base}/kuwo`, {
      key: API.yaohu.key, action: 'search', msg: searchKey, n: 1
    })
    const vm = data?.data?.vipmusic || {}
    const url = vm.url || ''
    if (url && isValidAudioUrl(url)) {
      log.d('妖狐酷我搜索成功, level:', vm.level, 'bitrate:', vm.bitrate)
      return url
    }
  }
  const id = getId(info)
  if (!id) throw new Error('yaohuKw: no id and no songName')
  log.d('妖狐酷我ID解析:', id)
  const data = await httpGet(`${API.yaohu.base}/kuwo`, {
    key: API.yaohu.key, action: 'song', id: id, size: 'lossless'
  })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('yaohuKw fail: ' + _mask(JSON.stringify(data)).substring(0, 100))
}

// 5b. 妖狐 - 酷狗
const getYaohuKg = async (info, q) => {
  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  if (!songName) throw new Error('no songName for kg search')
  const qualityMap = { '128k': '128', '192k': '320', '320k': '320', 'flac': 'flac', 'flac24bit': 'high', 'hires': 'high', 'master': 'high' }
  const quality = qualityMap[q] || '128'
  const searchKey = songName + singer
  log.d('妖狐酷狗请求:', searchKey, quality)
  const data = await httpGet(`${API.yaohu.base}/kg`, {
    key: API.yaohu.key, msg: searchKey, n: 1, quality: quality
  })
  // v1.4.2：原来 isValidAudioUrl 放行 www.kugou.com/song/#hash= 播放页（实测 6/12 首），
  //   交给播放器必然失败并反复重试；改用 isKgAudioUrl 只认酷狗 CDN 真直链。
  const playUrl = data?.data?.play_url || ''
  if (playUrl && isKgAudioUrl(playUrl)) return playUrl
  const url = extractUrl(data)
  if (url && isKgAudioUrl(url)) return url
  throw new Error('yaohuKg fail(非酷狗直链): ' + _mask(JSON.stringify(data)).substring(0, 100))
}

// 5c. 妖狐 - QQ/网易通用
const getYaohu = async (info, q) => {
  const src = info.source
  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  if (!songName) throw new Error('no songName')
  const pathMap = { wy: 'wy', tx: 'qq' }
  const path = pathMap[src]
  if (!path) throw new Error('unsupported src: ' + src)
  const searchKey = songName + singer
  log.d('妖狐通用请求:', path, searchKey)
  const data = await httpGet(`${API.yaohu.base}/${path}`, {
    key: API.yaohu.key, msg: searchKey, n: 1
  })
  const musicUrl = data?.data?.musicurl || ''
  if (musicUrl && isValidAudioUrl(musicUrl)) return musicUrl
  const url = extractUrl(data)
  if (url) return url
  throw new Error('yaohu fail: ' + _mask(JSON.stringify(data)).substring(0, 100))
}

// 5d. 妖狐 - 咪咕 (搜索模式)
// v1.7.10: 只有 id 没歌名时，先调妖狐搜索 API 拿到歌曲名再请求 URL
const getYaohuMg = async (info, q) => {
  let songName = info.songName || info.name || ''
  const singer = info.singer || ''
  const id = getId(info)

  // v1.7.10: 如果只有 id 没歌名，用 id 调搜索 API 拿歌名
  if (!songName && id) {
    log.d('妖狐咪咕: 无歌名，用 id 搜索获取:', id)
    try {
      const searchData = await httpGet(`${API.yaohuMg.base}`, {
        key: API.yaohu.key, msg: String(id), n: 1
      })
      const song = searchData?.data?.vipmusic || searchData?.data?.[0] || null
      if (song && (song.songName || song.name)) {
        songName = song.songName || song.name
        log.d('妖狐咪咕: 通过 id 搜索到歌名:', songName)
      }
    } catch (e) {
      log.d('妖狐咪咕: id 搜索失败:', e.message)
    }
  }

  if (!songName) throw new Error('yaohuMg: 无歌名且 id 搜索失败')
  const searchKey = songName + (singer ? ' ' + singer : '')
  log.d('妖狐咪咕请求:', searchKey)
  const data = await httpGet(`${API.yaohuMg.base}`, {
    key: API.yaohu.key, msg: searchKey, n: 1
  })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('yaohuMg fail: ' + _mask(JSON.stringify(data)).substring(0, 100))
}

// v1.7.0: 咪咕本地API (3037) - 快速返回模式
// 改进点:
//   1. 优先健康检查(缓存60s)，API不可达时快速跳过
//   2. 直接尝试请求音质，失败立即PQ兜底，不逐层降级
//   3. 日志输出实际支持音质(128k/320k/flac)
const _miguHealthCache = { ok: null, ts: 0 }
const MIGU_HEALTH_TTL = 60000

const checkMiguHealth = async () => {
  const now = Date.now()
  if (_miguHealthCache.ok !== null && now - _miguHealthCache.ts < MIGU_HEALTH_TTL) {
    return _miguHealthCache.ok
  }
  try {
    const resp = await http(`${API.miguLocal.base}/api/search?text=test&page=1&size=1`, { timeout: 2000 })
    _miguHealthCache.ok = isValidJsonResponse(resp)
    _miguHealthCache.ts = now
    log.d('咪咕API健康检查:', _miguHealthCache.ok ? '正常' : '异常')
    return _miguHealthCache.ok
  } catch (e) {
    _miguHealthCache.ok = false
    _miguHealthCache.ts = now
    log.d('咪咕API健康检查: 异常', e.message)
    return false
  }
}

const getMiguLocal = async (info, q) => {
  // v1.7.0: 支持的音质 (本地API toneFlag: PQ=128k, HQ=320k, SQ=无损FLAC)
  const supportedQ = ['128k', '320k', 'flac']
  log.d('咪咕支持音质:', supportedQ.join('/'), '| 请求音质:', q)

  // v1.7.0: 优先健康检查
  const healthy = await checkMiguHealth()
  if (!healthy) {
    throw new Error('miguLocal: API不可达(健康检查失败)')
  }

  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  let contentId = ''
  let copyrightId = ''

  const rawId = getId(info)
  if (rawId) {
    if (rawId.length > 15) {
      contentId = rawId
    } else if (rawId.length >= 8 && rawId.length <= 14) {
      copyrightId = rawId
    } else {
      contentId = info.contentId || rawId
      copyrightId = info.copyrightId || info.copyrightid || ''
    }
  }
  contentId = info.contentId || contentId
  copyrightId = info.copyrightId || info.copyrightid || copyrightId

  log.d('咪咕本地(3037):', songName, 'contentId: ' + contentId, 'copyrightId: ' + copyrightId)

  // 如果没有contentId，搜索获取
  if (!contentId) {
    if (!songName) throw new Error('miguLocal: 无contentId且无songName')
    const searchKey = songName + (singer ? ' ' + singer : '')
    log.d('咪咕本地搜索:', searchKey)
    const searchData = await httpGet(`${API.miguLocal.base}/api/search`, { text: searchKey, page: 1, size: 5 })
    if (searchData && searchData.success && searchData.data && searchData.data.items) {
      const items = searchData.data.items
      let matched = null
      if (copyrightId) {
        matched = items.find(it => it.song && (it.song.copyrightId === copyrightId))
      }
      if (!matched && items.length > 0) {
        matched = items[0]
      }
      if (matched && matched.song) {
        contentId = matched.song.contentId || ''
        copyrightId = copyrightId || matched.song.copyrightId || ''
        log.d('咪咕搜索匹配:', matched.song.songName, 'contentId: ' + contentId)
      }
    }
  }

  if (!contentId) {
    throw new Error('miguLocal: 无法获取contentId')
  }

  // 音质映射
  const toneFlagMap = { '128k': 'PQ', '192k': 'HQ', '320k': 'HQ', 'flac': 'SQ', 'flac24bit': 'ZQ', 'hires': 'ZQ' }
  const toneFlag = toneFlagMap[q] || 'PQ'

  // v1.7.0: 快速返回 - 内部URL请求函数
  const tryGetUrl = async (flag) => {
    const url = `${API.miguLocal.base}/api/url/h5v2.4?contentId=${contentId}&copyrightId=${copyrightId || ''}&resourceType=2&toneFlag=${flag}`
    const data = await httpGet(url)
    if (data && data.success && data.data && data.data.url && typeof data.data.url === 'string') {
      return data.data.url
    }
    const u = extractUrl(data)
    if (u) return u
    return ''
  }

  // v1.7.0: 直接尝试请求音质
  let url = await tryGetUrl(toneFlag)
  if (url) {
    log.d('咪咕本地成功:', q, '(toneFlag=' + toneFlag + ')', url.substring(0, 60))
    return url
  }

  // v1.7.0: 快速兜底 - 直接尝试PQ(128k)，不走逐层降级
  if (q !== '128k') {
    log.d('咪咕快速兜底: 请求音质', q, '失败，直接尝试PQ(128k)')
    url = await tryGetUrl('PQ')
    if (url) {
      log.d('咪咕兜底成功(PQ/128k):', url.substring(0, 60))
      return url
    }
  }

  throw new Error(_mask('miguLocal fail: contentId=' + contentId + ' toneFlag=' + toneFlag))
}

// 6. 溯音QQ
const getSuyinQQ = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const brMap = { '128k': 7, '192k': 5, '320k': 5, 'flac': 4, 'hires': 3, 'flac24bit': 1, 'master': 1 }
  log.d('溯音QQ请求:', id, q)
  const data = await httpGet(API.suyinQQ.base, { key: API.suyinQQ.key, type: 'json', br: brMap[q] || 7, n: 1, mid: id })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('suyinQQ fail')
}

// 7. 溯音网易
const getSuyinWy = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const levelMap = { '128k': 'standard', '192k': 'exhigh', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'hires', 'hires': 'hires', 'master': 'jymaster' }
  log.d('溯音网易请求:', id, q)
  const data = await httpGet(API.suyinWy.base, { key: API.suyinWy.key, type: 'json', level: levelMap[q] || 'standard', n: 1, id: id })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('suyinWy fail')
}

// 8. 溯音酷我
const getSuyinKw = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const brMap = { '128k': 7, '192k': 5, '320k': 5, 'flac': 1, 'flac24bit': 1, 'hires': 1 }
  log.d('溯音酷我请求:', id, q)
  // v1.5.0：oiapi 酷我通道实测只认 msg(歌名+歌手)，传 id 固定回「请至少输入歌名」。
  const _kw = [info && (info.name || info.songName), info && (info.singer || info.artist)]
    .filter(Boolean).join(' ').trim()
  const data = await httpGet(API.suyinKw.base, { key: API.suyinKw.key, type: 'json', br: brMap[q] || 7, n: 1, msg: _kw || id })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('suyinKw fail')
}

// ============================================================================
// v1.5.0（2026-12-28）新增后端 —— 均按「完整整曲 + 响应速度」实测入选
//   入选门槛：① 真实歌曲 ID 能出直链；② Range 校验总长度与本曲时长匹配（非几秒试听）；
//             ③ 单次取链 < 2s；④ 不依赖卡密/签名。全部排除酷我那种几秒试听片段。
// ============================================================================

// 1) 回响 QQ (api.xunhuisi.store) —— 实测 1.3s / 6.22MB m4a（QQ 320k 高品，完整整曲）
//    返回体字段 music_url；区间请求 Content-Range 字段完整，非试听。
const getXunhuisiTx = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  log.d('回响QQ请求:', id, q)
  const data = await httpGet('https://api.xunhuisi.store/API/QQMusic/Song.php', { mid: id, type: 'json' })
  const url = (data && typeof data.music_url === 'string' && data.music_url) || extractUrl(data)
  if (url && /^https?:\/\//i.test(url)) return url
  throw new Error('xunhuisi fail: ' + _mask(JSON.stringify(data)).substring(0, 90))
}

// 2) GDStudio 网易 (music-api.gdstudio.xyz) —— 实测 1.0s / 10.64MB 320k mp3 完整整曲
//    br: 128/192/320 为有损码率，999 表示无损档；公共接口有频率限制，排在首位独享一次机会。
const getGdStudioWy = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  // v1.6.0：无损档改用 740（网易标准无损档，实测 30.17MB/fLaC 稳定；999 在部分曲目回落）
  const brMap = { '128k': 128, '192k': 192, '320k': 320, 'flac': 740, 'flac24bit': 740, hires: 740, master: 740, atmos: 740, atmos_plus: 740 }
  log.d('GDStudio网易请求:', id, q)
  const data = await httpGet('https://music-api.gdstudio.xyz/api.php', {
    types: 'url', source: 'netease', id: id, br: brMap[q] || 320
  })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('gdstudio fail: ' + _mask(JSON.stringify(data)).substring(0, 90))
}

// 3) bugpk 网易 (api.bugpk.com) —— 实测 0.23s / 4.26MB mp3 完整整曲（最快的一个）
const getBugpkWy = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const lvMap = { '128k': 'standard', '192k': 'higher', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'hires', hires: 'hires', master: 'jymaster' }
  log.d('bugpk网易请求:', id, q)
  const data = await httpGet('https://api.bugpk.com/api/163_music', { type: 'json', ids: id, level: lvMap[q] || 'exhigh' })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('bugpk fail: ' + _mask(JSON.stringify(data)).substring(0, 90))
}

// 4) 酷我官方手机版 (nmobi.kuwo.cn) —— 实测 0.17s / 10.30MB 320k mp3 完整整曲
//    酷我官方 CDN 直发，非试听、非第三方替身；官方无损档文件坏帧，统一锁 320k mp3。
const getKuwoMobi = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const brMap = { '128k': '128kmp3', '192k': '128kmp3', '320k': '320kmp3', flac: '320kmp3', flac24bit: '320kmp3', hires: '320kmp3', master: '320kmp3' }
  log.d('酷我手机版请求:', id, q)
  const data = await httpGet('https://nmobi.kuwo.cn/mobi.s', {
    f: 'web', user: 0,
    source: 'kwplayerhd_ar_4.3.0.8_tianbao_T1A_qirui.apk',
    type: 'convert_url_with_sign', rid: id, br: brMap[q] || '320kmp3'
  })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('kuwo mobi fail: ' + _mask(JSON.stringify(data)).substring(0, 90))
}

// 5) 酷我车机版 (mobi.kuwo.cn) —— 实测 0.19s / 10.30MB 320k mp3 完整整曲（与手机版互为备份）
const getKuwoCar = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const brMap = { '128k': '128kmp3', '192k': '128kmp3', '320k': '320kmp3', flac: '320kmp3', flac24bit: '320kmp3', hires: '320kmp3', master: '320kmp3' }
  log.d('酷我车机版请求:', id, q)
  const data = await httpGet('https://mobi.kuwo.cn/mobi.s', {
    f: 'web', user: 0,
    source: 'kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk',
    type: 'convert_url_with_sign', br: brMap[q] || '320kmp3', sig: 0, rid: id
  })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('kuwo car fail: ' + _mask(JSON.stringify(data)).substring(0, 90))
}

// ============================================================================
// v1.6.0 新增三条真 FLAC 通道（2026-12-28 本机逐条实测，Range 总长 + 魔数 + 延迟）
//   · 酷狗 10379  : flac 30.17MB / fLaC / 940kbps / 25~42ms；320k 10.29MB；128k 4.12MB
//   · 念心网易    : flac 30.17~38.31MB / fLaC / 940~1226kbps / 28~42ms；320k 10.64MB；128k 4.26MB
//   · vkeys QQ    : flac 52.83MB / fLaC / 1647kbps / 13~46ms；320k 10.29MB；128k 4.12MB
//   · v1.6.1 补充 : 10379 升为双节点（主 103.79.184.97 / 备 23.254.145.153，主站自报 502 时切备）；kw 接入 10379 备节点作第二上游
// ============================================================================

// ============================================================================
// 10379 聚合网关（源站 HYWmusic v2.0「CIT聚合音源」）—— v1.6.1 多平台化
//   2026-12-28 实测：kg flac 30.17MB@940kbps / wy flac 30.17MB@940kbps / kw 320k 10.30MB@321kbps
//   tx 恒 502（该网关 QQ 上游已失效），故 tx 不接入
// ============================================================================

// ===== v1.6.1 通用工具：同曲直链缓存 + 短重试（降低单点后端重复请求与限流概率）=====
const _urlMem = {}
const _sleep = (ms) => new Promise(r => setTimeout(r, ms))
const _cacheGet = (k) => {
  const v = _urlMem[k]
  if (v && v.exp > Date.now()) return v.url
  if (v) delete _urlMem[k]
  return ''
}
const _cacheSet = (k, url, ttl) => {
  _urlMem[k] = { url: url, exp: Date.now() + (ttl || 240000) }
  const ks = Object.keys(_urlMem)
  if (ks.length > 160) { for (let i = 0; i < 60; i++) delete _urlMem[ks[i]] }
}
const LXB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// 10379 聚合网关（源站 HYWmusic v2.0「CIT聚合音源」）
//   v1.6.1 双节点：主站日志自报「调度服务器返回 502，切换到备用 http://23.254.145.153」，
//   本机实测备用节点同接口可用（kg flac 31.6MB fLaC / wy flac 31.6MB / kw 320k 10.79MB 真 kuwo CDN）。
//   平台差异（实测）：主节点 kw 会返回 haitangw 中转链接（易 410 死链），备用节点返回 kuwo 直链 → kw 优先备用节点。
//   风控校验：actualQuality 低于请求档位（如 320k 实际回 128k）直接判该节点失败并换节点。
const KG10379_NODES = ['http://103.79.184.97', 'http://23.254.145.153']
const KG10379_KEY = '6C1F-53W0-GRKI-EVFG'
const _qRank = (v) => {
  const t = String(v || '').toLowerCase()
  if (!t) return 0
  if (t.indexOf('flac') >= 0 || t.indexOf('lossless') >= 0 || t.indexOf('hires') >= 0 || t.indexOf('master') >= 0) return 3
  if (t.indexOf('320') >= 0) return 2
  if (t.indexOf('128') >= 0 || t.indexOf('standard') >= 0) return 1
  return 0
}
const _get10379 = async (src, id, quality, order) => {
  const ck = '10379:' + src + ':' + id + ':' + quality
  const cached = _cacheGet(ck)
  if (cached) { log.d('10379 缓存命中:', src, id, quality); return cached }
  const want = _qRank(quality)
  const seq = order || [0, 1]
  let lastErr = ''
  for (let oi = 0; oi < seq.length; oi++) {
    const base = KG10379_NODES[seq[oi]]
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // 独立 8s 预算：首包偶发 3~5s，默认 4s 会被误判超时
        const _r = await http(base + '/api/music/url?source=' + src + '&songId=' + encodeURIComponent(id)
          + '&quality=' + quality + '&key=' + KG10379_KEY, {
          method: 'GET',
          timeout: 8000,
          headers: { 'User-Agent': LXB_UA, 'X-Client-Software': 'lx' }
        })
        let data = _r && _r.body
        if (typeof data === 'string') {
          try { data = JSON.parse(data) } catch (e) { throw new Error('10379 bad json') }
        }
        const d = (data && data.data) || {}
        const returned = d.returnedQuality || d.actualQuality || d.quality
        const url = (typeof d === 'object' && typeof d.url === 'string' && d.url)
          || (data && typeof data.url === 'string' && data.url)
          || extractUrl(data)
        if (url && /^https?:\/\//i.test(url)) {
          const got = _qRank(returned)
          if (want > 0 && got > 0 && got < want) {
            lastErr = '节点' + seq[oi] + ' 降质上报(' + quality + '->' + returned + ')'
            break
          }
          if (/musicapi\.haitangw\.net|musicserver\.haitangw\.cc/i.test(url)) {
            lastErr = '节点' + seq[oi] + ' 返回第三方中转链接'
            break
          }
          _cacheSet(ck, url, 240000)
          return url
        }
        lastErr = '节点' + seq[oi] + ' no url: ' + _mask(JSON.stringify(data)).substring(0, 60)
      } catch (e) { lastErr = '节点' + seq[oi] + ': ' + e.message }
      if (attempt === 0) await _sleep(300)
    }
  }
  throw new Error('10379 ' + src + ' fail: ' + lastErr)
}

const get10379Kg = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const qMap = { '128k': '128k', '192k': '320k', '320k': '320k', flac: 'flac', flac24bit: 'flac', hires: 'flac', master: 'flac', atmos: 'flac', atmos_plus: 'flac' }
  const quality = qMap[q] || '320k'
  log.d('酷狗10379请求:', id, 'quality=' + quality)
  return _get10379('kg', id, quality, [0, 1])
}

// 10379 · 网易（flac 30.17~31.63MB@940kbps / 320k 10.64MB@331kbps，主备节点均返回 netease CDN 直链）
const get10379Wy = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const qMap = { '128k': '128k', '192k': '320k', '320k': '320k', flac: 'flac', flac24bit: 'flac', hires: 'flac', master: 'flac', atmos: 'flac', atmos_plus: 'flac' }
  const quality = qMap[q] || 'flac'
  log.d('网易10379请求:', id, 'quality=' + quality)
  return _get10379('wy', id, quality, [0, 1])
}

// 10379 · 酷我（优先备用节点：实测返回 car-er.kuwo.cn 真 320k 直链；主节点易回 haitangw 中转链接）
const get10379Kw = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const qMap = { '128k': '128k', '192k': '320k', '320k': '320k', flac: '320k', flac24bit: '320k', hires: '320k', master: '320k', atmos: '320k', atmos_plus: '320k' }
  const quality = qMap[q] || '320k'
  log.d('酷我10379请求:', id, 'quality=' + quality)
  return _get10379('kw', id, quality, [1, 0])
}

// 念心网易 —— level: lossless / exhigh / standard
const getNianxinWy = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const lvMap = { '128k': 'standard', '192k': 'exhigh', '320k': 'exhigh', flac: 'lossless', flac24bit: 'lossless', hires: 'lossless', master: 'lossless', atmos: 'lossless', atmos_plus: 'lossless' }
  log.d('念心网易请求:', id, lvMap[q] || 'lossless')
  const data = await httpGet('https://mcp.nianxinxz.com/share/ceshi/wy.php', { id: id, level: lvMap[q] || 'lossless' })
  const url = (data && typeof data.url === 'string' && data.url) || extractUrl(data)
  if (url && /^https?:\/\//i.test(url)) return url
  throw new Error('nianxin fail: ' + _mask(JSON.stringify(data)).substring(0, 90))
}

// vkeys QQ —— quality: 10=flac(F前缀) / 8=320k(M800前缀) / 6=192k(M500前缀)
//   v1.6.1 加固（tx 无损的唯一通道，单点风险最高）：
//     · 缺 UA 必 403 → 固定浏览器 UA
//     · 限流表现为空返回 / 503 / WinError10054 / 拖到 13s → 6s 单次预算 + 350ms 后重试一次
//     · 主路由两轮全灭后再走 /v2/geturl 备用路由抢救一次（实测长期 503，恢复即自动生效）
//     · 同 mid+quality 直链缓存 4 分钟，避免洛雪重复取链把配额打光
const _vkeysOnce = async (url) => {
  const _resp = await http(url, {
    method: 'GET',
    timeout: 6000,
    headers: { 'User-Agent': LXB_UA, 'X-Client-Software': 'lx' }
  })
  let data = _resp && _resp.body
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch (e) { throw new Error('vkeys bad json') }
  }
  const dd = (data && data.data) || {}
  return (typeof dd === 'object' && typeof dd.url === 'string' && dd.url)
    || (data && typeof data.url === 'string' && data.url)
    || extractUrl(data) || ''
}
const getVkeysTx = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  const qMap = { '128k': 6, '192k': 8, '320k': 8, flac: 10, flac24bit: 10, hires: 10, master: 10, atmos: 10, atmos_plus: 10 }
  const quality = qMap[q] || 10
  const ck = 'vkeys:' + id + ':' + quality
  const cached = _cacheGet(ck)
  if (cached) { log.d('vkeys 缓存命中:', id, 'quality=' + quality); return cached }

  const primary = 'https://api.vkeys.cn/music/tencent/song/link?mid=' + encodeURIComponent(id) + '&quality=' + quality
  let err = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      log.d('vkeys QQ请求:', id, 'quality=' + quality, '第' + (attempt + 1) + '次')
      const url = await _vkeysOnce(primary)
      if (url && /^https?:\/\//i.test(url)) { _cacheSet(ck, url, 240000); return url }
      err = 'empty body'
    } catch (e) { err = e.message }
    if (attempt === 0) await _sleep(350)
  }
  try {
    const u2 = await _vkeysOnce('https://api.vkeys.cn/v2/music/tencent/geturl?mid=' + encodeURIComponent(id) + '&quality=' + quality)
    if (u2 && /^https?:\/\//i.test(u2)) { _cacheSet(ck, u2, 240000); log.d('vkeys v2 备用路由命中:', id); return u2 }
    err += ' | v2: empty'
  } catch (e) { err += ' | v2: ' + e.message }
  throw new Error('vkeys fail: ' + _mask(err).substring(0, 90))
}

// 10. cyapi (迟言API)
const getCyapi = async (info, q) => {
  const src = info.source
  const id = getId(info)
  if (!id && src !== 'wy') throw new Error('cyapi: no id')

  if (src === 'tx') {
    log.d('cyapi QQ请求 mid:', id)
    const data = await httpGet(API.cyapi.qq, { apikey: API.cyapi.key, type: 'json', mid: id })
    if (data && data.url && typeof data.url === 'string' && data.url.startsWith('http')) {
      return data.url
    }
    throw new Error('cyapi QQ fail: no url field')
  } else if (src === 'wy') {
    const songName = info.songName || info.name || ''
    const singer = info.singer || ''
    if (!songName) throw new Error('cyapi WY: no songName')
    const searchKey = songName + (singer ? ' ' + singer : '')
    log.d('cyapi 网易请求:', searchKey)
    const data = await httpGet(API.cyapi.wy, { apikey: API.cyapi.key, msg: searchKey, n: 1, type: 'json' })
    if (data && data.url && typeof data.url === 'string' && data.url.startsWith('http')) {
      return data.url
    }
    throw new Error('cyapi WY fail: no url field')
  }
  throw new Error('cyapi: unsupported src: ' + src)
}

// 12. chksz (v1.7.11: 修复路径 + level 映射，支持 master)
// 玉宁熙音源同款用法
// level: standard/exhigh/lossless/hires/jymaster(超清母带)
const getChksz = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  // v1.7.11: 完整的网易云 level 映射（含 master/jymaster）
  const levelMap = {
    '128k': 'standard',
    '192k': 'exhigh',
    '320k': 'exhigh',
    'flac': 'lossless',
    'flac24bit': 'hires',
    'hires': 'hires',
    'master': 'jymaster',     // 超清母带
    'atmos': 'jymaster',
    'atmos_plus': 'jymaster',
  }
  const level = levelMap[q] || 'standard'
  log.d('chksz请求:', id, q, '->', level)
  // v1.7.11: 路径 /music/wy -> /api/163_music (玉宁熙用法)
  const data = await httpGet(`${API.chksz.base}/api/163_music`, { id: id, level: level })
  // 返回结构: { code: 200, data: { url: '...' } }
  if (data && data.code === 200 && data.data && data.data.url) {
    log.d('chksz成功:', q, '(level=' + level + ')')
    return data.data.url
  }
  // 兼容旧结构
  const url = extractUrl(data)
  if (url) return url
  throw new Error('chksz fail: code=' + (data?.code ?? 'null'))
}

// 17. fish-music
const getFish = async (info, q) => {
  const id = getId(info)
  const src = info.source
  if (!id) throw new Error('no id')
  log.d('fish请求:', src, id)
  const data = await httpGet(`${API.fish.base}/${src}/song`, { id: id })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('fish fail')
}

// 18. HYWmusic
const getHYW = async (info, q) => {
  const id = getId(info)
  if (!id) throw new Error('no id')
  log.d('HYW请求:', id)
  const data = await httpGet(`${API.hywmusic.base}/api/music`, { mid: id })
  const url = extractUrl(data)
  if (url) return url
  throw new Error('hyw fail')
}

// 20. 玉宁熙 (yuafeng/枫雨API)
const getYuafeng = async (info, q) => {
  const src = info.source
  const songName = info.songName || info.name || ''
  const singer = info.singer || ''
  if (!songName) throw new Error('yuafeng: no songName')

  const endpointMap = {
    wy: 'wymusic', tx: 'qqmusic', kw: 'kwmusic',
    kg: 'kgmusic', mg: 'mgmusic'
  }
  const endpoint = endpointMap[src]
  if (!endpoint) throw new Error('yuafeng: unsupported src: ' + src)

  const typeMap = {
    '128k': '1', '192k': '2', '320k': '2',
    'flac': '4', 'flac24bit': '4', 'hires': '4',
    'master': '4', 'atmos': '4', 'atmos_plus': '4'
  }
  const type = typeMap[q] || '1'

  const searchKey = songName + (singer ? ' ' + singer : '')
  log.d('玉宁熙请求:', endpoint, searchKey, 'type=' + type)

  const data = await httpGet(`${API.yuningxi.base}/API/${endpoint}.php`, {
    apikey: API.yuningxi.key, msg: searchKey, n: 1, type: type
  })

  if (data && data.code === 0 && data.data) {
    const musicUrl = data.data.music
    if (musicUrl && typeof musicUrl === 'string' && musicUrl.startsWith('http')) {
      log.d('玉宁熙成功:', endpoint, musicUrl.substring(0, 60))
      return musicUrl
    }
    if (src === 'mg' && data.data.copyrightId && data.data.id) {
      log.d('玉宁熙咪咕: 搜索成功但直链空, copyrightId=' + data.data.copyrightId)
      throw new Error(_mask('yuafeng mg: 直链为空 copyrightId=' + String(data.data.copyrightId)))
    }
  }

  throw new Error('yuafeng fail: code=' + (data?.code ?? 'null') + ' msg=' + (data?.msg || '').substring(0, 60))
}

// v1.7.0: QQ音乐专属接口 - 3重策略
//   策略A: ut.y.qq.com (测试网关) CgiGetHotVkey/GetEVkey - 无VIP校验
//   策略B: u.y.qq.com (生产网关) platform=23 + 双songmid - VIP校验宽松
//   策略C: ut.y.qq.com 带Cookie+guid增强版
const getQQExploit = async (info, q) => {
  const songmid = getId(info)
  if (!songmid) throw new Error('QQ专属: no songmid')

  const mediaMid = info.mediaMid || info.strMediaMid || info.media_mid || info.strmediamid || ''

  // 音质前缀映射
  const qualityPrefix = {
    '128k': 'M500', '192k': 'M800', '320k': 'M800',
    'flac': 'F000', 'flac24bit': 'RS01', 'hires': 'RS01',
    'atmos': 'atmosphere', 'atmos_plus': 'atmosphere',
    'master': 'AIM00'
  }
  const prefix = qualityPrefix[q] || 'M800'

  // 文件扩展名
  const extMap = {
    'M500': 'mp3', 'M800': 'mp3',
    'F000': 'flac', 'RS01': 'flac', 'RS02': 'flac',
    'AIM00': 'mflac', 'atmosphere': 'flac'
  }
  const ext = extMap[prefix] || 'mp3'

  // filename中的mid: 优先用mediaMid(命中率更高), 没有则用songmid
  const midForFile = mediaMid || songmid
  const qqKey = API.qqDirect.key
  const qqUin = API.qqDirect.uin

  // v1.7.2: 构建完整Cookie，携带uin+qm_keyst+pgv_pvid等字段，提高专属成功率
  const pgv_pvid = Math.floor(Math.random() * 10000000000).toString()
  const qqCookie = `qm_keyst=${qqKey}; uin=o${qqUin}; pgv_pvid=${pgv_pvid}; qqmusic_key=${qqKey}; qqmusic_uin=o${qqUin}; psrf_qqaccess_token=${qqKey}; ts_uid=${pgv_pvid}; psi=${pgv_pvid}`

  // ========== 策略A: ut.y.qq.com 专属 (CgiGetHotVkey/GetEVkey) ==========
  const filenameA = `${prefix}${midForFile}.${ext}`
  const bodyA = {
    comm: { ct: 19, cv: 0, guid: pgv_pvid, tmeAppID: 'qqmusic', qq: qqUin },
    hot: {
      method: 'CgiGetHotVkey',
      module: 'music.vkey.GetEVkey',
      param: { filename: [filenameA], songmid: [songmid] }
    },
    ekey: {
      method: 'GetEkey',
      module: 'music.vkey.GetEVkey',
      param: { finfo: [{ filename: filenameA, mid: midForFile || '0' }] }
    }
  }

  try {
    log.d('QQ专属(ut)请求:', songmid, prefix, filenameA)
    const resp = await http('https://ut.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      timeout: DEFAULT_TIMEOUT,
      headers: {
        'Content-Type': 'application/json',
        'Referer': 'https://y.qq.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Cookie': qqCookie
      },
      body: JSON.stringify(bodyA)
    })

    if (isValidJsonResponse(resp)) {
      const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body
      const urls = data?.hot?.data?.urls || []
      if (urls.length > 0 && urls[0].purl) {
        const sip = 'https://dl.stream.qqmusic.qq.com/'
        log.d('QQ专属(ut)成功:', prefix, 'purl=' + urls[0].purl.substring(0, 60))
        return `${sip}${urls[0].purl}`
      }
      log.d('QQ专属(ut)无purl:', JSON.stringify(data?.hot?.data || {}).substring(0, 100))
    }
  } catch (e) {
    log.d('QQ专属(ut)失败:', e.message)
  }

  // ========== 策略B: u.y.qq.com platform=23 绕过 (CgiGetVkey) ==========
  // v1.7.2: 新增专属uin变体，携带完整Cookie
  const variants = [
    { name: '双songmid+专属uin', filename: `${prefix}${songmid}${songmid}.${ext}`, uin: qqUin, loginflag: 1 },
    { name: '单songmid+专属uin', filename: `${prefix}${songmid}.${ext}`, uin: qqUin, loginflag: 1 },
    { name: '双songmid+空uin', filename: `${prefix}${songmid}${songmid}.${ext}`, uin: '', loginflag: 1 },
    { name: '单songmid+空uin', filename: `${prefix}${songmid}.${ext}`, uin: '', loginflag: 1 },
  ]

  for (const v of variants) {
    try {
      const param = {
        filename: [v.filename],
        songmid: [songmid],
        songtype: [0],
        uin: v.uin,
        loginflag: v.loginflag,
        platform: '23',
        firstlogin: 1,
        newver: 1,
        nohash: 0,
        cms: 0,
      }
      const apiData = JSON.stringify({
        comm: { uin: v.uin ? parseInt(v.uin) : 0, format: 'json', ct: 23, cv: 0, ...(v.uin ? { qq: v.uin } : {}) },
        req_0: { module: 'vkey.GetVkeyServer', method: 'CgiGetVkey', param }
      })
      const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=${encodeURIComponent(apiData)}`
      log.d('QQ专属(u,p23)请求:', v.name, songmid, prefix)
      const resp = await http(url, {
        method: 'GET',
        timeout: DEFAULT_TIMEOUT,
        headers: {
          'Referer': 'https://y.qq.com/',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Cookie': qqCookie
        }
      })

      if (isValidJsonResponse(resp)) {
        const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body
        const songInfo = data?.req_0?.data?.midurlinfo?.[0]
        if (data?.code === 0 && songInfo?.purl) {
          const sip = data.req_0?.data?.sip?.[0] || 'https://dl.stream.qqmusic.qq.com/'
          log.d('QQ专属(u,p23)成功:', v.name, prefix)
          return `${sip}${songInfo.purl}`
        }
      }
    } catch (e) {
      log.d(`QQ专属(u,p23) ${v.name}失败:`, e.message)
    }
  }

  // ========== 策略C: ut.y.qq.com 带Cookie+guid专属 (增强版) ==========
  const bodyC = {
    comm: {
      ct: 19, cv: 0,
      guid: pgv_pvid,
      tmeAppID: 'qqmusic', qq: qqUin
    },
    hot: {
      method: 'CgiGetHotVkey',
      module: 'music.vkey.GetEVkey',
      param: { filename: [filenameA], songmid: [songmid] }
    }
  }

  try {
    log.d('QQ专属(ut+key)请求:', songmid, prefix)
    const resp = await http('https://ut.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      timeout: DEFAULT_TIMEOUT,
      headers: {
        'Content-Type': 'application/json',
        'Referer': 'https://y.qq.com/',
        'User-Agent': 'Mozilla/5.0 QQMusic/2201',
        'Cookie': qqCookie
      },
      body: JSON.stringify(bodyC)
    })

    if (isValidJsonResponse(resp)) {
      const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body
      const urls = data?.hot?.data?.urls || []
      if (urls.length > 0 && urls[0].purl) {
        const sip = 'https://dl.stream.qqmusic.qq.com/'
        log.d('QQ专属(ut+key)成功:', prefix)
        return `${sip}${urls[0].purl}`
      }
    }
  } catch (e) {
    log.d('QQ专属(ut+key)失败:', e.message)
  }

  throw new Error('QQ专属全部失败: ' + _mask(songmid) + ' ' + prefix)
}

// ========== API分组与优先级配置（v1.6.0 按「真实音质能力 + 实测速度」重排） ==========
// caps 声明每个后端实测能给到的档位（lossless / 320k / 128k）：
//   调度层只把「洛雪请求的音质」交给 caps 命中的后端；无人命中 = 直接报无音源。
//   同一档内多个后端并行竞速，先到先得；档与档之间按数组顺序纵向兜底。
const API_GROUPS = {
  // ---------------- 酷狗 kg：只有 10379 一家可用 ----------------
  //   2026-12-28 又清掉 20+ 候选：官方 wwwapi SSA 签名 err_code 30020、trackercdn 自算 key=Bad key、
  //   m.kugou playInfo 空 url、海棠 kg.php 404、念心 kgqq 全 404、10379/qqmusic 502。
  //   结论：kg 结构性单点，只能用「同曲缓存 + 二次重试 + 8s 慢首包容错」压风险。
  kg: [
    [ { name: '酷狗[FLAC]·10379', fn: get10379Kg, caps: ['lossless'] } ],
    [ { name: '酷狗[320K]·10379', fn: get10379Kg, caps: ['320k'] } ],
    [ { name: '酷狗[128K]·10379', fn: get10379Kg, caps: ['128k'] } ],
  ],

  // ---------------- 网易 wy：念心 / GDStudio / 10379 三家并行（互为独立上游） ----------------
  wy: [
    [ { name: '念心[FLAC]', fn: getNianxinWy, caps: ['lossless'] },
      { name: 'GDStudio[FLAC]', fn: getGdStudioWy, caps: ['lossless'] },
      { name: '10379[FLAC]', fn: get10379Wy, caps: ['lossless'] } ],
    [ { name: '念心[320K]', fn: getNianxinWy, caps: ['320k'] },
      { name: 'GDStudio[320K]', fn: getGdStudioWy, caps: ['320k'] },
      { name: '10379[320K]', fn: get10379Wy, caps: ['320k'] } ],
    [ { name: '念心[128K]', fn: getNianxinWy, caps: ['128k'] },
      { name: 'GDStudio[128K]', fn: getGdStudioWy, caps: ['128k'] },
      { name: 'bugpk[128K]', fn: getBugpkWy, caps: ['128k'] } ],
  ],

  // ---------------- QQ tx：vkeys 结构性单点（flac 52.83MB@1647kbps） ----------------
  //   已实测不通的备选：10379 tx 502、GDStudio tencent 400（明确不支持）、海棠 qq.php 会员歌一律
  //   "该歌曲为会员歌曲无法解析"、cyapi 证书重置、yuafeng 403、vkeys /v2 503、onrender 超时。
  //   → 函数内双重试 + /v2 抢救 + 直链缓存，128K 档保留回响 m4a 兜底。
  tx: [
    [ { name: 'vkeys[FLAC]', fn: getVkeysTx, caps: ['lossless'] } ],
    [ { name: 'vkeys[320K]', fn: getVkeysTx, caps: ['320k'] } ],
    [ { name: 'vkeys[128K]', fn: getVkeysTx, caps: ['128k'] },
      { name: '回响[128K]', fn: getXunhuisiTx, caps: ['128k'] } ],
  ],

  // ---------------- 酷我 kw：kuwo 官方手机/车机 + 10379 备用节点（实测只到 mp3） ----------------
  //   注意：不要接入 haitangw kw.php 这类「接口型 URL」——洛雪外层探测会判 410 dead link，实测拖垮整组
  //   官方无损档是 48kbps AAC 假无损，已剔除
  kw: [
    // v1.6.4：酷我无损档此前缺失（请求 flac 会直接报无音源）。溯音通道按歌名+歌手搜索返回酷我官方
    // kw-er.kuwo.cn 的 F000/F2000 前缀直链，实测 158ms / 52.83MB / 1647kbps 真 fLaC，故补齐该档。
    [ { name: '溯音[FLAC]·酷我', fn: getSuyinKw, caps: ['lossless'] } ],
    [ { name: '溯音[320K]·酷我', fn: getSuyinKw, caps: ['320k'] },
      { name: '酷我手机版[320K]', fn: getKuwoMobi, caps: ['320k'] },
      { name: '10379[320K]·酷我', fn: get10379Kw, caps: ['320k'] },
      { name: '酷我车机版[320K]', fn: getKuwoCar, caps: ['320k'] } ],
    [ { name: '酷我手机版[128K]', fn: getKuwoMobi, caps: ['128k'] },
      { name: '溯音酷我[128K]', fn: getSuyinKw, caps: ['128k'] },
      { name: '酷我车机版[128K]', fn: getKuwoCar, caps: ['128k'] } ],
  ],

  // ---------------- 咪咕 mg：2026-12-28 实测无任何可用后端 ----------------
  mg: [],
};

// 并行竞速
const raceApis = async (apis, info, quality) => {
  if (!apis || apis.length === 0) return null
  // v1.6.0：只跑能提供「所请求音质档」的后端，杜绝 flac 请求被 mp3 后端抢先冒充
  const _tier = tierOf(quality)
  const pool = apis.filter(a => !a.caps || a.caps.indexOf(_tier) >= 0)
  if (pool.length === 0) return null
  apis = pool

  return new Promise((resolve) => {
    let remaining = apis.length
    let settled = false

    apis.forEach(async (api) => {
      try {
        const url = await api.fn(info, quality)
        if (url && isValidAudioUrl(url)) {
          // v1.4.5：低质容器（320k 请求回 aac/m4a/ogg）不算命中，让同组高码率后端继续竞速
          if (!isDowngradeContainer(url, quality)) {
            if (!settled) {
              settled = true
              resolve({ url, name: api.name })
            }
            return
          }
          log.d(`[竞速] ${api.name} 降质直链(${quality} -> 低质容器)，跳过:`, String(url).slice(0, 60))
        }
      } catch (e) {
        log.d(`[竞速] ${api.name} 失败:`, e.message)
      }
      remaining--
      if (remaining === 0 && !settled) {
        settled = true
        resolve(null)
      }
    })
  })
}

// ========== 聚合获取URL ==========
const getMusicUrl = async (source, musicInfo, quality) => {
  log.t('i', '=== 获取URL开始 v1.7.1 ===')
  log.t('i', '平台:', PLATFORM_NAMES[source] || source, '| 请求音质:', quality, '| 歌曲ID:', getId(musicInfo))

  // v1.7.0: 输出平台支持音质
  const pq = PLATFORM_QUALITIES[source]
  if (pq) {
    log.t('i', '平台支持音质:', pq.supported.join('/'), '(' + pq.note + ')')
  }

  if (!SUPPORTED_SOURCES.includes(source)) {
    log.t('e', '不支持的平台:', source)
    throw new Error('不支持的平台: ' + source)
  }

  // v1.6.0：严格按洛雪请求的音质匹配，脚本内不做任何降级
  const tier = tierOf(quality)
  const tierLabel = TIER_LABEL[tier]

  const groups = API_GROUPS[source]
  if (!groups || groups.length === 0) {
    const msg = '无音源: ' + (PLATFORM_NAMES[source] || source) + ' 暂无可用后端'
    log.t('e', msg)
    throw new Error(msg)
  }

  // 按档位过滤：只保留有后端能提供该音质档的组
  const usable = []
  for (let gi = 0; gi < groups.length; gi++) {
    const pool = groups[gi].filter(a => !a.caps || a.caps.indexOf(tier) >= 0)
    if (pool.length) usable.push(pool)
  }

  if (usable.length === 0) {
    const pq2 = PLATFORM_QUALITIES[source]
    const top = (pq2 && pq2.supported && pq2.supported.length)
      ? pq2.supported.map(x => TIER_LABEL[tierOf(x)] || x).join(' / ')
      : '无'
    const msg = '无音源: ' + (PLATFORM_NAMES[source] || source) + ' 无法提供 ' + quality + '(' + tierLabel + ')'
      + '（该平台实测最高: ' + top + '）'
    log.t('e', msg)
    throw new Error(msg)
  }

  for (let gi = 0; gi < usable.length; gi++) {
    const group = usable[gi]
    log.t('i', `[${quality}→${tierLabel}] 档${gi + 1}/${usable.length} 并行 ${group.length} 个: ${group.map(a => a.name).join(', ')}`)
    const result = await raceApis(group, musicInfo, quality)
    if (result && result.url) {
      log.t('i', `✓ 命中 ${result.name} (${tierLabel}) -> ${String(result.url).substring(0, 80)}...`)
      return result.url
    }
    log.t('w', `[${quality}] 档${gi + 1} 全部失败`)
  }

  log.t('e', '=== 无音源：所有匹配后端均失败 ===')
  throw new Error('无音源: ' + (PLATFORM_NAMES[source] || source) + ' ' + quality + '(' + tierLabel + ') 全部后端失败')
}

// ========== 歌词 ==========
const getLyric = async (source, musicInfo) => {
  const id = getId(musicInfo)
  if (!id) {
    log.w('歌词: 无歌曲ID')
    return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
  }

  log.t('i', '获取歌词:', PLATFORM_NAMES[source] || source, id)

  try {
    if (source === 'wy') {
      // v1.7.5: /song?type=lyric -> /lyric
      const data = await httpPost(`${API.localWy.base}/lyric`, { id: id, cookie: API.neteaseCookie })
      if (data && (data.status === 200 || data.code === 200) && data.data) {
        log.t('i', '歌词获取成功(网易)')
        return {
          lyric: data.data.lrc?.lyric || '',
          tlyric: data.data.tlyric?.lyric || '',
          rlyric: data.data.romalrc?.lyric || '',
          lxlyric: ''
        }
      }
    } else if (source === 'tx') {
      const data = await httpGet(`${API.localQQ.base}/song/lyric`, { mid: id, decode: 1 })
      if (data && data.code === 0 && data.data) {
        log.t('i', '歌词获取成功(QQ)')
        return {
          lyric: data.data.lyric || '',
          tlyric: data.data.trans || '',
          rlyric: data.data.roma || '',
          lxlyric: ''
        }
      }
    }
  } catch (e) {
    log.t('e', '歌词获取失败:', e.message)
  }

  log.w('歌词: 无结果')
  return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
}

// ========== 封面 ==========
const getPic = async (source, musicInfo) => {
  const id = getId(musicInfo)
  if (!id) {
    log.w('封面: 无歌曲ID')
    return ''
  }

  log.t('i', '获取封面:', PLATFORM_NAMES[source] || source, id)

  try {
    if (source === 'wy') {
      // v1.7.5: /song?type=json -> /song/detail
      const data = await httpPost(`${API.localWy.base}/song/detail`, { ids: id, cookie: API.neteaseCookie })
      if (data && (data.status === 200 || data.code === 200) && data.data && data.data.pic) {
        log.t('i', '封面获取成功(网易)')
        return data.data.pic
      }
    } else if (source === 'tx') {
      const data = await httpGet(`${API.localQQ.base}/song/detail`, { mids: id })
      if (data && data.code === 0 && data.data && data.data.length > 0) {
        const pic = data.data[0].album?.cover || ''
        if (pic) log.t('i', '封面获取成功(QQ)')
        return pic
      }
    }
  } catch (e) {
    log.t('e', '封面获取失败:', e.message)
  }

  log.w('封面: 无结果')
  return ''
}

// ========== 事件注册 ==========
on(EVENT_NAMES.request, ({ source, action, info }) => {
  log.t('d', '事件:', action, PLATFORM_NAMES[source] || source)

  switch (action) {
    case 'musicUrl':
      return getMusicUrl(source, info.musicInfo, info.type)
        .then(url => {
          log.t('i', 'musicUrl 返回成功')
          return url
        })
        .catch(err => {
          log.t('e', 'musicUrl 返回失败:', err.message)
          throw err
        })
    case 'lyric':
      return getLyric(source, info.musicInfo)
    case 'pic':
      return getPic(source, info.musicInfo)
    default:
      log.w('未知事件:', action)
      return Promise.reject(new Error('未知事件: ' + action))
  }
})

// ========== 初始化 ==========
send(EVENT_NAMES.inited, {
  openDevTools: false,
  meta: {
    name: SCRIPT_NAME,
    desc: SCRIPT_DESC,
    version: SCRIPT_VERSION,
    author: 'HYW & Koneko',
    downloadType: DOWNLOAD_TYPE,
    homepage: 'https://github.com/Miao-moe'
  },
  sources: {
    wy: {
      name: '网易云音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],
      meta: { downloadType: 'test', desc: SCRIPT_DESC }
    },
    tx: {
      name: 'QQ音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],
      meta: { downloadType: 'test', desc: SCRIPT_DESC }
    },
    kw: {
      name: '酷我音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],
      meta: { downloadType: 'test', desc: SCRIPT_DESC, primary: 'yunmge' }
    },
    kg: {
      name: '酷狗音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],
      meta: { downloadType: 'test', desc: SCRIPT_DESC }
    },
    mg: {
      name: '咪咕音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '192k', '320k', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'],
      meta: { downloadType: 'test', desc: SCRIPT_DESC }
    }
  }
})

log.t('i', '========================================')
log.t('i', `${SCRIPT_NAME} v${SCRIPT_VERSION} 初始化完成`)
log.t('i', `描述: ${SCRIPT_DESC}`)
log.t('i', `下载方式: ${DOWNLOAD_TYPE}`)
log.t('i', '支持平台: 网易云/QQ/酷我/酷狗/咪咕')
log.t('i', '支持音质: 128k/192k/320k/flac/flac24bit/hires/atmos/atmos_plus/master')
log.t('i', 'v1.7.17: 清除 ikun + 海棠')
log.t('i', '【酷狗提示】未配置 yuafeng apikey，酷狗高音质不可用。请在脚本顶部 USER_CONFIG.yuafeng_apikey 填入 apikey')
log.t('i', 'v1.7.6: yunmge酷我通道 + 日志修复 + 新加密系统(_xd) + 下载方式: 测试')
log.t('i', 'v1.7.5: 网易云MUSIC_U注入 + /song/url/v1路由修复 + 本地网易提权')
log.t('i', '咪咕支持音质: 128k(PQ)/320k(HQ)/flac(SQ)')
log.t('i', '========================================')
})();

/* ==================== 音源: 𝖧౿ᥣᥣ𝗈 Ԝ𝗈𝗋ᥣᑯ (260925) | 源文件: 洛雪音源14.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 8;
/*!
 * @name 𝖧౿ᥣᥣ𝗈 Ԝ𝗈𝗋ᥣᑯ
 * @author hello world
 * @version 260925
 * @description 每天都要开心哦,无论如何...
 * 1004342496←有bug就说(应该没有🤓)或者催更
 */

const ENABLE_CACHE = true;
const CACHE_TTL = 20 * 60 * 1000;
const TIMEOUT = 10000;
const RACE_APIS = false;
const CONFIG = {
  kw: {
    name: '酷我音乐',
    apis: [
      {
        api: 'https://musicserver.haitangw.cc/v1/music/resolve-url',
        idField: ['hash', 'songmid', 'rid', 'id'],
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0'
        },
        body: { source: 'kw', rid: '{id}', level: '{quality}' },
        urlField: ['data.url'],
        quality: {
          atmos: 'atmos',
          atmos_plus: 'atmos_plus',
          master: 'master'
        }
      },
{
  api: 'http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_1.1.4.5_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid={id}&br={quality}',
  idField: ['rid', 'hash', 'songId', 'id', 'songmid'],
  urlField: ['data.url'],
  quality: {
    '128k': '128kmp3',
    '320k': '320kmp3',
    flac: '2000kflac',
    flac24bit: '4000kflac',
    hires: '4000kflac',
    atmos: '20201kmflac',
    atmos_plus: '20501kmflac',
    master: '20900kmflac'
  },
  headers: {
    'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36'
        }
      }
    ]
  },
  kg: {
    name: '酷狗音乐',
    apis: [
      {
        api: 'http://103.79.184.97/api/music/url?source=kg&songId={id}&quality={quality}&key=6C1F-53W0-GRKI-EVFG',
        idField: ['hash', 'songmid', 'id', 'rid'],
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'X-Card-Key': '6C1F-53W0-GRKI-EVFG'
        },
        urlField: ['url', 'data.url'],
        quality: {
          '128k': '128k',
          '320k': '320k',
          flac: 'flac'
        }
      },
      {
        api: 'https://yy.zddyr.top/lx/api/?source=kg&quality={quality}&mainHash={id}',
        idField: ['hash', 'songmid', 'id', 'rid'],
        urlField: ['url'],
        quality: {
          '128k': '128k',
          '320k': '320k',
          flac: 'flac',
          hires: 'hires'
        },
        before: (() => {
          let deviceId = '', token = '', tokenTs = 0;
          const SCRIPT = 'YYMusicSource', VER = 'v1.0.0';
          return (params) => {
            if (!deviceId) deviceId = 'lx-online-' + Math.random().toString(36).substring(2, 8) + Date.now().toString(36).slice(-4);
            if (!token || Date.now() - tokenTs > 5 * 60 * 1000) {
              const payload = { device_id: deviceId, ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).substring(2, 12) };
              try {
                if (globalThis.__LXCF?.utils?.buffer?.from) {
                  const buf = globalThis.__LXCF.utils.buffer.from(JSON.stringify(payload), 'utf-8');
                  token = globalThis.__LXCF.utils.buffer.bufToString(buf, 'base64');
                } else { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))); }
              } catch (e) { token = ''; }
              tokenTs = Date.now();
            }
            params.headers = params.headers || {};
            params.headers['X-Token'] = token;
            params.headers['X-Client'] = `${SCRIPT}/${VER} (Android)`;
            return params;
          };
        })()
      },
      {
        api: 'https://musicserver.haitangw.cc/v1/music/resolve-url',
        idField: ['hash', 'songmid', 'id', 'rid'],
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
        body: { source: 'kg', rid: '{id}', level: '{quality}' },
        urlField: ['data.url'],
        quality: {
          '128k': 'standard',
          '320k': 'exhigh',
          flac: 'lossless',
          hires: 'hires',
          atmos: 'atmos',
          master: 'clear'
        }
      }
    ]
  },
  tx: {
    name: 'QQ音乐',
    apis: [
      {
        api: 'http://103.79.184.97/api/music/url?source=tx&songId={id}&quality={quality}&key=6C1F-53W0-GRKI-EVFG',
        idField: ['songmid', 'id', 'hash'],
        headers: { 'User-Agent': 'Mozilla/5.0', 'X-Card-Key': '6C1F-53W0-GRKI-EVFG' },
        urlField: ['url', 'data.url'],
        quality: { '128k': '128k', '320k': '320k', flac: 'flac', flac24bit: 'flac24bit' }
      },
      {
        api: 'https://yy.zddyr.top/lx/api/?source=tx&songmid={id}&quality={quality}',
        idField: ['songmid', 'id', 'hash'],
        urlField: ['url'],
        quality: { '128k': '128k', '320k': '320k', flac: 'flac', hires: 'hires' },
        before: (() => {
          let deviceId = '', token = '', tokenTs = 0;
          const SCRIPT = 'YYMusicSource', VER = 'v1.0.0';
          return (params) => {
            if (!deviceId) deviceId = 'lx-online-' + Math.random().toString(36).substring(2, 8) + Date.now().toString(36).slice(-4);
            if (!token || Date.now() - tokenTs > 5 * 60 * 1000) {
              const payload = { device_id: deviceId, ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).substring(2, 12) };
              try {
                if (globalThis.__LXCF?.utils?.buffer?.from) {
                  const buf = globalThis.__LXCF.utils.buffer.from(JSON.stringify(payload), 'utf-8');
                  token = globalThis.__LXCF.utils.buffer.bufToString(buf, 'base64');
                } else { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))); }
              } catch (e) { token = ''; }
              tokenTs = Date.now();
            }
            params.headers = params.headers || {};
            params.headers['X-Token'] = token;
            params.headers['X-Client'] = `${SCRIPT}/${VER} (Android)`;
            return params;
          };
        })()
      },
{
  api: 'https://tang.api.s01s.cn/music_open_api.php?mid={id}',
  idField: ['songmid', 'id', 'hash'],
  urlField: ['song_play_url_pq', 'song_play_url_sq', 'song_play_url_hq', 'song_play_url_standard', 'song_play_url', 'song_play_url_fq'],
  quality: {
    '128k': 'song_play_url_standard',
    '320k': 'song_play_url_hq',
    flac: 'song_play_url_sq',
    flac24bit: 'song_play_url_pq',
    atmos: 'song_play_url_pq'
  },
  after: (data) => {
    if (!data) throw new Error('tang 无响应');
    const fields = ['song_play_url_pq', 'song_play_url_sq', 'song_play_url_hq', 'song_play_url_standard', 'song_play_url', 'song_play_url_fq'];
    for (const f of fields) {
      if (typeof data[f] === 'string' && data[f].trim()) return data[f].trim();
    }
    throw new Error('tang 无链接');
  }
},
      {
        api: 'https://musicserver.haitangw.cc/v1/music/resolve-url',
        idField: ['songmid', 'id', 'hash'],
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
        body: { source: 'tx', rid: '{id}', level: '{quality}' },
        urlField: ['data.url'],
        quality: {
          '128k': 'standard',
          '320k': 'exhigh',
          flac: 'lossless',
          flac24bit: 'hires',
          hires: 'hires',
          atmos: '1999',
          atmos_plus: '2999',
          master: 'jymaster'
          }
        },
      {
        api: 'https://a.aa.cab/qq.music?msg={keyword}&n=1&type={quality}',
        idField: ['songmid', 'id', 'hash'],
        urlField: ['data.music', 'playUrl', 'url', 'data.url'],
        quality: { '128k': '0', '320k': '1', flac: '4', master: '5' }
      }
    ]
  },
wy: {
  name: '网易云音乐',
  apis: [
    {
      api: 'https://c.wwwweb.top/music/url',
      idField: ['hash', 'songmid'],
      urlField: ['url'],
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'lx-music-desktop/2.10.1'
      },
      body: { source: 'wy', musicId: '{id}', quality: '{quality}' },
      quality: {
        '128k': '128k',
        '320k': '320k',
        flac: 'flac',
        flac24bit: 'flac24bit',
        hires: 'hires',
        atmos: 'atmos',
        master: 'master'
      },
      after: (data) => {
        if (data.code === 200 && data.url) return data.url;
        throw new Error(data.message || '无数据');
        }
      },
    {
  api: 'https://musicserver.haitangw.cc/v1/music/resolve-url',
  idField: ['songmid', 'id', 'hash'],
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
  body: { source: 'wy', rid: '{id}', level: '{quality}' },
  urlField: ['data.url'],
  quality: {
    '128k': 'standard',
    '320k': 'exhigh',
    flac: 'lossless',
    flac24bit: 'hires',
    hires: 'hires',
    atmos: 'jyeffect',
    master: 'jymaster'
        }
      },
    {
      api: 'https://yy.zddyr.top/lx/api/?source=wy&songmid={id}&quality={quality}',
      idField: ['hash', 'songmid', 'id'],
      urlField: ['url', 'data.url'],
      quality: {
        '128k': '128k',
        '320k': '320k',
        flac: 'flac',
        hires: 'hires'
      },
      before: (() => {
        let deviceId = '', token = '', tokenTs = 0;
        const SCRIPT = 'YYMusicSource', VER = 'v1.0.0';
        return (params) => {
          if (!deviceId) deviceId = 'lx-online-' + Math.random().toString(36).substring(2, 8) + Date.now().toString(36).slice(-4);
          if (!token || Date.now() - tokenTs > 5 * 60 * 1000) {
            const payload = { device_id: deviceId, ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).substring(2, 12) };
            try {
              if (globalThis.__LXCF?.utils?.buffer?.from) {
                const buf = globalThis.__LXCF.utils.buffer.from(JSON.stringify(payload), 'utf-8');
                token = globalThis.__LXCF.utils.buffer.bufToString(buf, 'base64');
              } else { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))); }
            } catch (e) { token = ''; }
            tokenTs = Date.now();
          }
          params.headers = params.headers || {};
          params.headers['X-Token'] = token;
          params.headers['X-Client'] = `${SCRIPT}/${VER} (Android)`;
          return params;
        };
      })()
    },
    {
      api: 'https://mcp.nianxinxz.com/share/ceshi/wy.php?id={id}&level={quality}',
      idField: ['hash', 'songmid', 'id'],
      urlField: ['url'],
      quality: {
        '128k': 'standard',
        '320k': 'exhigh',
        flac: 'lossless',
        flac24bit: 'hires',
        hires: 'hires',
        master: 'jymaster',
        atmos: 'jyeffect'
      },
      after: (data) => {
        if (data.code === 200 && data.url) return data.url;
        throw new Error(data.message || 'mcp 无数据');
      }
    },
   {
  api: 'http://103.79.184.97/api/music/url?platform=wy&songId={id}&quality={quality}&key=6C1F-53W0-GRKI-EVFG',
  idField: ['songmid', 'songId', 'id', 'hash'],
  urlField: ['url', 'data.url', 'data'],
  quality: {
    '128k': '128k',
    '320k': '320k',
    flac: 'flac',
    flac24bit: 'flac24bit',
    hires: 'hires'
  },
  headers: {
    'User-Agent': 'lx-music-mobile/2.0.0',
    'X-Card-Key': '6C1F-53W0-GRKI-EVFG'
  }
}
  ]
},
  mg: {
    name: '咪咕音乐',
    apis: [
      {
        api: 'https://yy.zddyr.top/lx/api/?source=migu&songmid={id}&quality={quality}',
        idField: ['songmid', 'id', 'hash'],
        urlField: ['url', 'data.url'],
        quality: { '128k': '128k', '320k': '320k', flac: 'flac', hires: 'hires' },
        before: (() => {
          let deviceId = '', token = '', tokenTs = 0;
          const SCRIPT = 'YYMusicSource', VER = 'v1.0.0';
          return (params) => {
            if (!deviceId) deviceId = 'lx-online-' + Math.random().toString(36).substring(2, 8) + Date.now().toString(36).slice(-4);
            if (!token || Date.now() - tokenTs > 5 * 60 * 1000) {
              const payload = { device_id: deviceId, ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).substring(2, 12) };
              try {
                if (globalThis.__LXCF?.utils?.buffer?.from) {
                  const buf = globalThis.__LXCF.utils.buffer.from(JSON.stringify(payload), 'utf-8');
                  token = globalThis.__LXCF.utils.buffer.bufToString(buf, 'base64');
                } else { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))); }
              } catch (e) { token = ''; }
              tokenTs = Date.now();
            }
            params.headers = params.headers || {};
            params.headers['X-Token'] = token;
            params.headers['X-Client'] = `${SCRIPT}/${VER} (Android)`;
            return params;
          };
        })()
      },
      {
        api: 'https://oiapi.net/api/MiGu_Music?msg={keyword}&br={quality}&n=1',
        idField: ['songmid', 'id', 'hash'],
        urlField: ['data.url', 'url'],
        quality: { '128k': 'LQ', '320k': 'HQ', flac: 'SQ', hires: 'SQ' }
      }
    ]
  }
}
const { EVENT_NAMES, request, on, send } = globalThis.__LXCF;
const cache = Object.create(null);
const sourceKeys = Object.keys(CONFIG);

const getCache = k => ENABLE_CACHE && cache[k]?.expire > Date.now() ? cache[k].data : (delete cache[k], null);
const setCache = (k, d) => ENABLE_CACHE && (cache[k] = { data: d, expire: Date.now() + CACHE_TTL });

const httpRequest = (url, options = {}) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('请求超时')), options.timeout || TIMEOUT);
  request(url, {
    method: options.method || 'GET',
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', ...options.headers },
    ...(options.body !== undefined ? { body: options.body } : {})
  }, (err, resp) => {
    clearTimeout(timer);
    if (err) return reject(err instanceof Error ? err : new Error(String(err)));
    if (!resp) return reject(new Error('空响应'));
    resolve({ body: resp.body, statusCode: resp.statusCode || resp.status || 200, url: resp.url });
  });
});

const getField = (obj, path) => path.split('.').reduce((val, p) => val == null ? undefined
  : Array.isArray(val) ? (/^\d+$/.test(p) ? val[+p] : val.map(v => v?.[p]).find(v => v != null && v !== ''))
  : val[p], obj);

const asUrl = v => typeof v === 'string' && /^(https?:)?\/\//.test(v.trim())
  ? (v.trim().startsWith('//') ? 'https:' + v.trim() : v.trim())
  : null;

const findUrl = (data, fields) => data == null ? null : asUrl(data) || fields.map(f => asUrl(getField(data, f))).find(Boolean) || null;

const getSongId = (info, fields) => fields.map(f => getField(info, f)).find(v => v !== undefined && v !== null && v !== '')?.toString() ?? '';

const qualitys = Object.create(null);
const sources = Object.create(null);
const idFieldsBySource = Object.create(null);
sourceKeys.forEach(s => {
  const apiList = CONFIG[s].apis || [];
  const qs = [...new Set(apiList.flatMap(a => Object.keys(a.quality || {})))];
  qualitys[s] = qs.reduce((acc, q) => (acc[q] = q, acc), {});
  sources[s] = { name: CONFIG[s].name, type: 'music', actions: ['musicUrl'], qualitys: qs };
  idFieldsBySource[s] = [...new Set(apiList.flatMap(a => a.idField || []))];
});
qualitys.local = {};
sources.local = { name: '本地音乐', type: 'music', actions: ['musicUrl', 'lyric', 'pic'], qualitys: [] };

const FALLBACK = {
  master: ['master', 'atmos_plus', 'atmos', 'hires', 'flac24bit', 'flac', '320k', '128k'],
  atmos_plus: ['atmos_plus', 'atmos', 'hires', 'flac24bit', 'flac', '320k', '128k'],
  atmos: ['atmos', 'hires', 'flac24bit', 'flac', '320k', '128k'],
  hires: ['hires', 'flac24bit', 'flac', '320k', '128k'],
  flac24bit: ['flac24bit', 'flac', '320k', '128k'],
  flac: ['flac', '320k', '128k'],
  '320k': ['320k', '128k'],
  '128k': ['128k'],
};

const substitute = (val, map) => typeof val === 'string'
  ? val.replace(/\{(id|quality|keyword)\}/g, (_, k) => map[k] ?? '')
  : Array.isArray(val) ? val.map(v => substitute(v, map))
  : val && typeof val === 'object' ? Object.fromEntries(Object.entries(val).map(([k, v]) => [k, substitute(v, map)]))
  : val;

const hasPlaceholder = (api, name) => [api.api, api.body, api.headers].some(v => v && JSON.stringify(v).includes(`{${name}}`));

const resolveRedirectUrl = (resp, baseUrl) => resp.url
  ? asUrl(resp.url) || (() => { try { return new URL(resp.url, baseUrl).href; } catch { return null; } })()
  : null;

const buildParams = (api, info, quality, keyword) => {
  const needsId = hasPlaceholder(api, 'id');
  const needsKeyword = hasPlaceholder(api, 'keyword');
  const id = needsId ? getSongId(info, api.idField) : '';
  if (needsId && !id) throw new Error('缺少id字段');
  if (needsKeyword && !keyword) throw new Error('缺少歌曲名');

  const map = { id, keyword, quality: api.quality ? api.quality[quality] : quality };
  let params = {
    url: substitute(api.api, map),
    headers: api.headers ? substitute(api.headers, map) : undefined,
    body: api.body ? substitute(api.body, map) : undefined
  };
  if (typeof api.before === 'function') params = api.before(params) || params;
  if (!params.url || /\{[^}]*\}/.test(params.url)) throw new Error('URL模板未配置');
  return params;
};

const runRaw = async (api, params) => {
  if (api.followRedirect === false) return params.url;
  const tryMethod = async method => {
    const r = await httpRequest(params.url, { method, headers: params.headers, timeout: api.timeout });
    if (r.statusCode >= 400) { const err = new Error(`状态码${r.statusCode}`); err.statusCode = r.statusCode; throw err; }
    return r;
  };
  const firstMethod = api.method || 'HEAD';
  let resp;
  try { resp = await tryMethod(firstMethod); }
  catch (e) { if (firstMethod === 'GET' || e.statusCode !== 405) throw e; resp = await tryMethod('GET'); }
  if ([301, 302, 303, 307, 308].includes(resp.statusCode)) {
    const abs = resolveRedirectUrl(resp, params.url);
    if (abs) return abs;
  }
  return params.url;
};

const runStandard = async (api, params) => {
  const resp = await httpRequest(params.url, {
    method: api.method || 'GET',
    headers: params.headers,
    body: params.body,
    timeout: api.timeout
  });
  if (api.followRedirect !== false && [301, 302, 303, 307, 308].includes(resp.statusCode)) {
    const abs = resolveRedirectUrl(resp, params.url);
    if (abs) return abs;
  }
  const direct = asUrl(resp.body);
  if (direct) return direct;
  const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body;
  const parsed = typeof api.after === 'function' ? api.after(data) : data;
  if (typeof parsed === 'string') { const u = asUrl(parsed); if (u) return u; }
  const result = findUrl(parsed, api.urlField || ['url', 'data.url', 'playUrl']);
  if (result) return result;
  throw new Error('响应中未找到有效链接');
};

const tryApi = async (s, info, quality) => {
  const apiList = CONFIG[s].apis;
  if (!apiList?.length) throw new Error('无API配置');
  const keyword = encodeURIComponent(info.name || info.songname || '');

  const run = async api => {
    const tag = api.api.split('?')[0].split('/').pop() || 'api';
    if (api.quality && !api.quality[quality]) throw new Error(`${tag}:不支持${quality}`);
    try {
      const params = buildParams(api, info, quality, keyword);
      return await (api.raw ? runRaw(api, params) : runStandard(api, params));
    } catch (e) {
      throw new Error(`${tag}:${e.message}`);
    }
  };

  if (RACE_APIS) {
    try { return await Promise.any(apiList.map(run)); }
    catch (agg) { throw new Error(`所有API均失败(${quality}) [${(agg.errors || [agg]).map(e => e.message || String(e)).join(' | ')}]`); }
  }

  const fails = [];
  for (const api of apiList) {
    try { return await run(api); } catch (e) { fails.push(e.message || String(e)); }
  }
  throw new Error(`所有API均失败(${quality}) [${fails.join(' | ')}]`);
};

const inflight = Object.create(null);

const apis = sourceKeys.reduce((acc, s) => {
  acc[s] = {
    async musicUrl(info, quality) {
      if (!info) throw new Error('缺少musicInfo');
      const identity = getSongId(info, idFieldsBySource[s]) || [info.name, info.singer || info.artist].filter(Boolean).join('-');
      const key = `${s}_${identity || `anon${Math.random().toString(36).slice(2)}`}_${quality}`;
      const cached = getCache(key);
      if (cached) return cached;
      if (inflight[key]) return inflight[key];

      const run = (async () => {
        const fails = [];
        for (const q of FALLBACK[quality] || [quality]) {
          if (!qualitys[s].hasOwnProperty(q)) continue;
          try {
            const result = await tryApi(s, info, q);
            if (result) { setCache(key, result); return result; }
          } catch (e) { fails.push(e.message || String(e)); }
        }
        throw new Error(fails.length ? fails.join(' || ') : '所有音质均失败');
      })();

      inflight[key] = run;
      try { return await run; } finally { delete inflight[key]; }
    }
  };
  return acc;
}, {});

on(EVENT_NAMES.request, ({ source, action, info } = {}) => {
  if (!apis[source] || action !== 'musicUrl') return Promise.reject('不支持');
  if (!qualitys[source]?.[info?.type]) return Promise.reject(`不支持的音质: ${info?.type}`);
  return apis[source].musicUrl(info.musicInfo, info.type).catch(e => Promise.reject(e.message));
});

send(EVENT_NAMES.inited, { openDevTools: false, sources });
})();

/* ==================== 音源: HYWmusic_公益版 (v1.3.0) | 源文件: 洛雪音源15.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 9;
/**
 * @name HYWmusic_公益版
 * @version v1.3.0
 * @author Ryn
 * @description qq群：1094095648；965503129
 * 版本类型: 公益版脚本（免费使用）
 * @homepage https://github.com/Macrohard0001/HYWmusic_source
 * @license MIT
 * @updateUrl https://103.79.184.97/api/releases?script=HYWmusic_%E5%85%AC%E7%9B%8A%E7%89%88&scriptType=free&releaseType=lx&version=v1.3.0
 *
 * 支持平台: kw、tx、wy、mg、qs、bili、ytb、xm、kg
 * 支持音质: 128k、320k、flac、flac24bit
 * 生成时间: 2026-12-06T11:32:59.140Z
 *
 * 协议参考：ikun-music-source.js + lxmusic.toside.cn/desktop/custom-source
 *   - MUSIC_QUALITY 每平台独立音质（收敛到规范标准集，高音质可直接请求由服务端解析）
 *   - actions 固定 ['musicUrl']（官方桌面/移动规范：非 local 源仅支持 musicUrl）
 *   - on handler 纯 Promise 风格：({action, source, info}) => Promise
 *   - inited 发送 status:true + sources
 *   - API_BASE 必须注入，禁止回退 localhost
 */

'use strict'

const DEV_ENABLE = false
const UPDATE_ENABLE = false // v1.6.2-lite：关闭子源自带更新检查（不发请求、不弹更新窗）

const { EVENT_NAMES, request, on, send, env, version: LX_VERSION } = globalThis.__LXCF

// ====== 每平台独立音质（参考 ikun） ======
const MUSIC_QUALITY = JSON.parse('{"kw":["128k","320k","flac","flac24bit"],"tx":["128k","320k","flac","flac24bit"],"wy":["128k","320k","flac","flac24bit"],"mg":["128k","320k"],"qs":["128k","320k"],"bili":["128k","320k"],"ytb":["128k"],"xm":["128k","320k"],"kg":["128k","320k","flac","flac24bit"]}')
const MUSIC_SOURCE = Object.keys(MUSIC_QUALITY)

// ====== 运行参数 ======
const API_BASE = 'https://103.79.184.97'
// v1.8.0: 调度服务器白名单 —— API_SERVERS[0]=主调度(API_BASE)，其余为备用；主调度网络级失败自动切换
const API_SERVERS = JSON.parse('["https://103.79.184.97","http://23.254.145.153","http://103.79.184.97:3010","http://206.187.222.10:3010"]')
const CARD_KEY = '6C1F-53W0-GRKI-EVFG'

// ====== 日志 ======
const log = {
  info: (...args) => { try { console.log('[HYWmusic]', ...args) } catch(e) {} },
  error: (...args) => { try { console.error('[HYWmusic ERROR]', ...args) } catch(e) {} },
  warn: (...args) => { try { console.warn('[HYWmusic WARN]', ...args) } catch(e) {} },
}

// ====== API_BASE 检查：禁止回退 localhost ======
if (!API_BASE || !/^https?:\/\//.test(API_BASE)) {
  log.error('API_BASE 未配置或格式非法: "' + API_BASE + '"，所有请求都将失败')
  log.error('请联系发行版管理员在创建发行版时设置 metadata.apiUrl')
}

// ====== HTTP 请求（严格对齐 ikun：仅 callback 风格 request） ======
const httpFetchOnce = (url, options = { method: 'GET' }) => {
  return new Promise((resolve, reject) => {
    if (!API_BASE || !/^https?:\/\//.test(API_BASE)) {
      return reject(new Error('API_BASE 未配置或格式非法'))
    }
    const headers = {
      ...(options.headers || {}),
      'User-Agent': env ? `lx-music-${env}/${LX_VERSION}` : `lx-music-request/${LX_VERSION || '1.0.0'}`,
    }
    // Node http 拒绝非 Latin1 header 值：中文卡密直传会 ERR_INVALID_CHAR（请求未发出即失败）。
    // v1.8.13: 非 ASCII 卡密以「utf8: 前缀 + encodeURIComponent」编码进头（服务端 decodeCardKeyHeader
    // 解码），纯 ASCII 卡密原样附带；query 始终携带原始卡密（URL 解码天然支持任意字符）。
    if (CARD_KEY) headers['X-Card-Key'] = /^[\x20-\x7E]*$/.test(CARD_KEY) ? CARD_KEY : 'utf8:' + encodeURIComponent(CARD_KEY)
    const reqOptions = { ...options, headers }
    if (!reqOptions.method) reqOptions.method = 'GET'
    // 兼容 LX 沙箱 request 的两种 callback 签名：
    //   2 参数: (err, resp)       — resp.body 包含响应体
    //   3 参数: (err, resp, body) — body 是独立解析的响应体（needle 风格）
    // 部分版本 resp.body 为 undefined，body 在第三个参数；两者都取以兜底
    request(url, reqOptions, (err, resp, body) => {
      if (err) return reject(err)
      const respBody = (resp && resp.body !== undefined && resp.body !== null)
        ? resp.body
        : body
      resolve({
        statusCode: resp ? resp.statusCode : undefined,
        headers: resp ? resp.headers : undefined,
        body: respBody,
      })
    })
  })
}

// ====== v1.8.0: 调度服务器故障切换 —— 仅网络级失败（请求未达/连接错误）切备用，业务错误不重试 ======
let _srvIdx = 0
const srvUrl = (u) => {
  const cur = API_SERVERS[_srvIdx % API_SERVERS.length]
  if (_srvIdx === 0 || !API_BASE || u.indexOf(API_BASE) !== 0) return u
  return cur + u.slice(API_BASE.length)
}
const httpFetch = (url, options) => {
  if (!Array.isArray(API_SERVERS) || API_SERVERS.length <= 1) return httpFetchOnce(srvUrl(url), options)
  return new Promise((resolve, reject) => {
    let tried = 0
    const attempt = () => {
      httpFetchOnce(srvUrl(url), options).then((resp) => {
        // v1.8.52: 业务级故障转移 —— 上游 5xx（节点本地资源缺失，如热票池无该歌曲）
        // 时切换备用调度重试；4xx（鉴权/参数）不切，属客户端侧问题
        const st = resp && resp.statusCode
        if (st >= 500 && tried < API_SERVERS.length - 1) {
          tried++
          _srvIdx = (_srvIdx + 1) % API_SERVERS.length
          log.warn('调度服务器返回 ' + st + '，切换到备用: ' + API_SERVERS[_srvIdx])
          attempt()
          return
        }
        resolve(resp)
      }).catch((e) => {
        tried++
        if (tried >= API_SERVERS.length) { reject(e); return }
        _srvIdx = (_srvIdx + 1) % API_SERVERS.length
        log.warn('调度服务器网络失败，切换到备用: ' + API_SERVERS[_srvIdx])
        attempt()
      })
    }
    attempt()
  })
}

// ====== 超时保护（保留但默认不使用，脚本内部调用） ======
// const withTimeout = (promise, ms) => Promise.race([
//   promise,
//   new Promise((_, reject) => setTimeout(() => reject(new Error('请求超时(' + ms + 'ms)')), ms))
// ])

// ====== v1.7.38 内置直连接口（脚本内直连取链，成功后向服务端回报统计） ======
// 与服务端内置接口同构：{name, platform, url(含{id}/{quality}占位), mode, field, weight, enabled}
// 权重加权随机排序；全部直连失败自动回退服务端聚合链路（原流程语义不变）
const EMBED_APIS = JSON.parse('[]')
const SCRIPT_TAG = 'HYWmusic_公益版@v1.3.0'

const pickEmbedApis = (source) => {
  if (!Array.isArray(EMBED_APIS) || EMBED_APIS.length === 0) return []
  const pool = EMBED_APIS.filter((a) => a && a.enabled !== false && a.platform === source
    && typeof a.url === 'string' && a.url.indexOf('http') === 0)
  const wOf = (a) => { const n = Math.round(Number(a.weight)); return Number.isFinite(n) ? Math.min(999, Math.max(0, n)) : 100 }
  const pos = pool.filter((a) => wOf(a) > 0).map((a) => ({ a, w: wOf(a) }))
  const zero = pool.filter((a) => wOf(a) <= 0)
  const out = []
  while (pos.length > 0) {
    const total = pos.reduce((s, x) => s + x.w, 0)
    let r = Math.random() * total
    let idx = pos.length - 1
    for (let i = 0; i < pos.length; i++) { r -= pos[i].w; if (r <= 0) { idx = i; break } }
    out.push(pos[idx].a)
    pos.splice(idx, 1)
  }
  return out.concat(zero)
}

const getEmbedField = (obj, path) => {
  try {
    return String(path || 'data.url').split('.').reduce((o, k) => (o == null ? o : o[k]), obj)
  } catch (e) { return null }
}

const tryEmbedApi = async (api, songId, quality, songName, singer) => {
  // v1.7.45: 代码级接口 —— 管理员自定义 buildRequest/parseResponse 注入脚本客户端直连执行
  if (api.mode === 'code' && api.code) {
    let fnsC = null
    try {
      fnsC = new Function(api.code + '\n;return { buildRequest: (typeof buildRequest === "function") ? buildRequest : null, parseResponse: (typeof parseResponse === "function") ? parseResponse : null }')()
    } catch (e) { throw new Error('代码级接口加载失败: ' + ((e && e.message) || e)) }
    if (!fnsC || !fnsC.buildRequest) throw new Error('代码级接口缺少 buildRequest')
    const ctxC = { url: api.url || '', params: null, platform: api.platform, songId: String(songId || ''), quality: String(quality || ''), songName: String(songName || ''), singer: String(singer || ''), songname: String(songName || '') }
    const reqC = fnsC.buildRequest(ctxC)
    if (!reqC || !reqC.url || !/^https?:\/\//.test(String(reqC.url))) throw new Error('代码级接口未产出合法请求')
    const respC = await httpFetch(String(reqC.url), { method: reqC.method || 'GET', headers: reqC.headers || {} })
    let jsonC = null
    try { jsonC = JSON.parse((respC && respC.body) || '{}') } catch (e) { jsonC = null }
    if (fnsC.parseResponse) {
      let outC = null
      try { outC = fnsC.parseResponse({ json: jsonC, body: respC && respC.body, statusCode: respC ? Number(respC.statusCode) : 0, headers: respC && respC.headers }) } catch (e) { throw new Error('代码级接口解析失败: ' + ((e && e.message) || e)) }
      const finalC = (outC && (outC.url || outC.musicUrl)) || (typeof outC === 'string' ? outC : '')
      if (!finalC || !/^https?:\/\//.test(String(finalC))) throw new Error('代码级接口未解析出直链')
      return String(finalC)
    }
    const stackC = [jsonC]
    while (stackC.length) {
      const curC = stackC.shift()
      if (typeof curC === 'string' && /^https?:\/\//.test(curC)) return curC
      if (curC && typeof curC === 'object') { for (const k in curC) stackC.push(curC[k]) }
    }
    throw new Error('代码级接口未找到直链')
  }
  // v1.7.38: 音质 token 映射（{q} 占位 + qualityMap；无映射时退回原音质值）
  const qToken = (api.qualityMap && api.qualityMap[String(quality || '').toLowerCase()]) || String(quality || '')
  const url = api.url
    .replace('{id}', encodeURIComponent(String(songId || '')))
    .replace('{quality}', encodeURIComponent(String(quality || '')))
    .replace(/{q}/g, encodeURIComponent(qToken))
  if (!/^https?:\/\//.test(url)) throw new Error('直连接口URL非法')
  const resp = await httpFetch(url, { method: 'GET' })
  if (api.mode === 'direct') {
    // 响应即音频流/302：取最终跳转 URL（客户端未跟随 302 时回退请求 URL 本身）
    const st = resp ? Number(resp.statusCode) : 0
    if (st === 403 || st === 404 || st === 410 || st === 451) throw new Error('直连接口拒绝(' + st + ')')
    const finalUrl = (resp && resp.url)
      || (resp && resp.headers && (resp.headers.location || resp.headers.Location))
      || url
    if (!/^https?:\/\//.test(String(finalUrl))) throw new Error('直连接口未取得直链')
    return String(finalUrl)
  }
  let body = resp && resp.body
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch (e) { throw new Error('直连接口返回非 JSON') }
  }
  const out = getEmbedField(body, api.field)
  if (!out || !/^https?:\/\//.test(String(out))) throw new Error('直连接口无直链')
  return String(out)
}

const reportEmbedStats = (source, apiName, quality, songId, ok, errMsg) => {
  // v1.7.42 直连请求明细回报（用户指令：id,platform,quality,是否success 等）——
  // 成功与失败均回报；异步信标不等待不阻塞，任何异常静默（统计通道不影响播放）
  try {
    const q = 'v=' + encodeURIComponent(SCRIPT_TAG)
      + '&platform=' + encodeURIComponent(source)
      + '&s=' + encodeURIComponent(String(apiName || '').slice(0, 60))
      + '&q=' + encodeURIComponent(String(quality || '').slice(0, 20))
      + '&id=' + encodeURIComponent(String(songId || '').slice(0, 80))
      + '&ok=' + (ok === false ? '0' : '1')
      + (errMsg ? '&err=' + encodeURIComponent(String(errMsg).slice(0, 120)) : '')
    request(API_BASE + '/api/music/script-stats?' + q, { method: 'GET', timeout: 4000 }, () => {})
  } catch (e) {}
}

const tryEmbedApis = async (source, songId, quality, songName, singer) => {
  const apis = pickEmbedApis(source)
  for (const api of apis) {
    try {
      const out = await tryEmbedApi(api, songId, quality, songName, singer)
      log.info('内置直连命中[' + (api.name || api.platform) + '] ' + source + ' ' + quality)
      reportEmbedStats(source, api.name || api.platform, quality, songId, true)
      return out
    } catch (e) {
      // v1.7.42 失败同样回报明细（ok=0 + 错误摘要），服务端标记「直连请求」计入日志
      reportEmbedStats(source, api.name || api.platform, quality, songId, false, (e && e.message) || String(e || ''))
    }
  }
  return null
}

// ====== musicInfo 字段收集：透传完整字段 ======
const collectMusicInfoParams = (musicInfo, platform) => {
  if (!musicInfo) return {}
  const params = {}
  const songId = musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.hash
    || musicInfo.rid || musicInfo.musicId || musicInfo.copyrightId || musicInfo.songid || ''
  if (songId) params.songId = songId
  if (musicInfo.songmid) params.songmid = musicInfo.songmid
  if (musicInfo.hash) params.hash = musicInfo.hash

  const fields = ['albumAudioId', 'strMediaMid', 'mediaMid', 'copyrightId', 'rid', 'musicId',
    'albumId', 'albumName', 'albumMid', 'songname', 'songName', 'name', 'singer', 'singers', 'artist',
    'interval', 'duration'] // v1.7.2: 时长透传 —— 服务端真实音质核验（码率估算）依赖 interval/duration
  for (const f of fields) {
    if (musicInfo[f] !== undefined && musicInfo[f] !== null && musicInfo[f] !== '') params[f] = musicInfo[f]
    if (musicInfo.meta && musicInfo.meta[f] !== undefined && musicInfo.meta[f] !== null && musicInfo.meta[f] !== '') params[f] = musicInfo.meta[f]
  }
  params.platform = platform
  params.source = platform  // 兼容 /api/music/info（仅读 source，不读 platform）
  return params
}

// ====== 获取音乐 URL（GET + query 参数，服务端仅支持 GET） ======
const handleGetMusicUrl = async (source, musicInfo, quality) => {
  // v1.7.38: 内置直连接口优先 —— 用户设备直连取链（区域锁类接口仅用户侧可达、
  // 同时减轻服务端转发/等待压力），全部失败再走服务端聚合链路
  const embedSongId = musicInfo
    ? (musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.hash
      || musicInfo.rid || musicInfo.copyrightId || musicInfo.songid || '')
    : ''
  if (embedSongId && EMBED_APIS.length > 0) {
    // v1.7.45: 透传歌名/歌手 —— 代码级接口多为搜索模式（msg=songName），URL 行不受影响
    const embedSingerRaw = musicInfo && musicInfo.singer
    const embedUrl = await tryEmbedApis(source, embedSongId, quality,
      String((musicInfo && (musicInfo.name || musicInfo.songname)) || ''),
      Array.isArray(embedSingerRaw) ? embedSingerRaw.join(',') : String((embedSingerRaw || '')))
    if (embedUrl) return embedUrl
  }
  const params = collectMusicInfoParams(musicInfo, source)
  if (quality) params.quality = quality
  if (CARD_KEY) params.key = CARD_KEY

  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))
    .join('&')
  const url = API_BASE + '/api/music/url' + (query ? '?' + query : '')

  const resp = await httpFetch(url, { method: 'GET' })
  let respBody = resp && resp.body
  if (typeof respBody === 'string') {
    try { respBody = JSON.parse(respBody) } catch (e) {
      throw new Error('服务端返回非 JSON 数据')
    }
  }
  if (!respBody || typeof respBody !== 'object') {
    throw new Error('空响应')
  }
  switch (respBody.code) {
    case 200:
      return respBody.url || respBody.data || respBody
    case 401:
    case 403:
      throw new Error(respBody.message || '鉴权失败')
    case 429:
      throw new Error('请求过速')
    case 500:
      throw new Error(respBody.message || '服务器错误')
    default:
      throw new Error(respBody.message || ('未知错误 code=' + respBody.code))
  }
}

// ====== 获取歌词 ======
// v1.8.12: 直链优先 —— 浏览器/客户端直连 GDStudio 歌词接口（不经本站服务器，减轻服务端压力），
// 失败再走服务端 /api/music/info 聚合链路。官方客户端因 actions=['musicUrl'] 不调用本方法
// （见 sources 构建），此处优化仅作用于声明了全 actions 的第三方分支客户端，零回归风险。
const GD_SOURCE_MAP = { wy: 'netease', tx: 'qqmusic', kw: 'kuwo', kg: 'kugou', mg: 'migu' }
const tryDirectLyric = async (source, musicInfo) => {
  const songId = musicInfo ? (musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.rid || musicInfo.copyrightId || musicInfo.songid || '') : ''
  const gd = GD_SOURCE_MAP[source]
  if (!songId || !gd) return null
  try {
    const url = 'https://music-api.gdstudio.xyz/api.php?types=lyric&source=' + encodeURIComponent(gd) + '&id=' + encodeURIComponent(String(songId))
    const resp = await httpFetch(url, { method: 'GET', timeout: 6000 })
    let body = resp && resp.body
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch (e) { body = null } }
    if (body && typeof body.lyric === 'string' && body.lyric.trim()) {
      log.info('歌词直连命中[GD] ' + source)
      return { lyric: body.lyric, tlyric: body.tlyric || null, rlyric: body.romalrc || body.rlyric || null, lxlyric: null }
    }
  } catch (e) { /* 直连失败静默，走服务端兜底 */ }
  return null
}
const handleGetLyric = async (source, musicInfo) => {
  const direct = await tryDirectLyric(source, musicInfo)
  if (direct) return direct
  const params = collectMusicInfoParams(musicInfo, source)
  params.action = 'lyric'
  if (CARD_KEY) params.key = CARD_KEY
  try {
    const query = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))
      .join('&')
    const url = API_BASE + '/api/music/info' + (query ? '?' + query : '')
    const resp = await httpFetch(url, { method: 'GET' })
    let respBody = resp && resp.body
    if (typeof respBody === 'string') {
      try { respBody = JSON.parse(respBody) } catch (e) { respBody = null }
    }
    if (!respBody || respBody.code !== 200) return { lyric: '', tlyric: null, rlyric: null, lxlyric: null }
    const data = respBody.data || respBody
    return {
      lyric: data.lyric || '',
      tlyric: data.tlyric || null,
      rlyric: data.rlyric || null,
      lxlyric: data.lxlyric || null,
    }
  } catch (e) {
    return { lyric: '', tlyric: null, rlyric: null, lxlyric: null }
  }
}

// ====== 获取封面 ======
// v1.8.12: 直链优先 —— 客户端直连 GDStudio 封面接口（types=pic），失败再走服务端聚合
const tryDirectPic = async (source, musicInfo) => {
  const songId = musicInfo ? (musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.rid || musicInfo.copyrightId || musicInfo.songid || '') : ''
  const gd = GD_SOURCE_MAP[source]
  if (!songId || !gd) return ''
  try {
    const url = 'https://music-api.gdstudio.xyz/api.php?types=pic&source=' + encodeURIComponent(gd) + '&id=' + encodeURIComponent(String(songId)) + '&size=500'
    const resp = await httpFetch(url, { method: 'GET', timeout: 6000 })
    let body = resp && resp.body
    if (typeof body === 'string') { try { body = JSON.parse(body) } catch (e) { body = null } }
    const pic = body && (body.url || body.pic)
    if (pic && /^https?:\/\//.test(String(pic))) {
      log.info('封面直连命中[GD] ' + source)
      return String(pic)
    }
  } catch (e) { /* 直连失败静默，走服务端兜底 */ }
  return ''
}
const handleGetPic = async (source, musicInfo) => {
  const direct = await tryDirectPic(source, musicInfo)
  if (direct) return direct
  const params = collectMusicInfoParams(musicInfo, source)
  params.action = 'pic'
  if (CARD_KEY) params.key = CARD_KEY
  try {
    const query = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => k + '=' + encodeURIComponent(String(v)))
      .join('&')
    const url = API_BASE + '/api/music/info' + (query ? '?' + query : '')
    const resp = await httpFetch(url, { method: 'GET' })
    let respBody = resp && resp.body
    if (typeof respBody === 'string') {
      try { respBody = JSON.parse(respBody) } catch (e) { return '' }
    }
    if (!respBody || respBody.code !== 200) return ''
    const data = respBody.data || respBody
    return data.pic || data.url || ''
  } catch (e) { return '' }
}

// ====== on request（严格对齐 ikun：纯 Promise 风格，无 withTimeout） ======
on(EVENT_NAMES.request, ({ action, source, info }) => {
  switch (action) {
    case 'musicUrl':
      return handleGetMusicUrl(source, info.musicInfo, info.type)
    case 'lyric':
      return handleGetLyric(source, info.musicInfo)
    case 'pic':
      return handleGetPic(source, info.musicInfo)
    default:
      return Promise.reject('action not support: ' + action)
  }
})

// ====== 构建 sources（每平台独立 qualitys，参考 ikun） ======
// v1.5.16：actions 固定 ['musicUrl'] —— 官方桌面/移动规范均规定非 local 源仅支持
// musicUrl；声明 lyric/pic 会被官方客户端过滤，且可能导致严格第三方客户端初始化失败。
const musicSources = {}
MUSIC_SOURCE.forEach((item) => {
  musicSources[item] = {
    name: item,
    type: 'music',
    actions: ['musicUrl'],
    qualitys: MUSIC_QUALITY[item],
  }
})

// ====== 发送 inited（参考 ikun：status: true + openDevTools） ======
send(EVENT_NAMES.inited, {
  status: true,
  openDevTools: DEV_ENABLE,
  sources: musicSources,
})

// ====== 更新检查（v1.3.5+：inited 后异步调用，发现新版本发 updateAlert） ======
// v1.6.2-lite：已由 UPDATE_ENABLE=false 永久停用，不再向 /api/releases 取版本、不再发 updateAlert。
const SCRIPT_VERSION = 'v1.3.0'
const UPDATE_URL = 'https://103.79.184.97/api/releases?script=HYWmusic_%E5%85%AC%E7%9B%8A%E7%89%88&scriptType=free&releaseType=lx&version=' + SCRIPT_VERSION

const parseVer = (s) => {
  const m = String(s || '').match(/\d+(?:\.\d+)+/)
  if (!m) return null
  return m[0].split('.').map((n) => parseInt(n, 10))
}

const cmpVer = (a, b) => {
  const va = parseVer(a)
  const vb = parseVer(b)
  if (!va || !vb) return 0
  const len = Math.max(va.length, vb.length)
  for (let i = 0; i < len; i++) {
    const x = va[i] || 0
    const y = vb[i] || 0
    if (x > y) return 1
    if (x < y) return -1
  }
  return 0
}

const checkUpdate = async () => {
  try {
    if (!UPDATE_ENABLE) return
    log.info('检查更新: ' + UPDATE_URL)
    // v1.4.14 修复：httpFetch resolve 的是 { statusCode, headers, body } 包装对象，
    // 旧模板误将包装对象整体 JSON.parse（等价于 parse "[object Object]"），
    // 必然抛 SyntaxError 静默 return —— 导致所有脚本更新检查永远失效、
    // 用户端永远收不到新版本提示（旧脚本用户长期滞留旧版）。
    const resp = await httpFetch(UPDATE_URL, { method: 'GET' })
    if (!resp || resp.statusCode !== 200) return
    let respBody = resp.body
    if (typeof respBody === 'string') {
      try { respBody = JSON.parse(respBody) } catch (e) { return }
    }
    if (!respBody || typeof respBody !== 'object') return
    if (respBody.code !== 200 || !respBody.data || !respBody.data.version) return
    const latestVersion = respBody.data.version
    if (cmpVer(latestVersion, SCRIPT_VERSION) > 0) {
      // 服务端返回相对路径，需补全为绝对 URL
      const absUrl = respBody.data.url && String(respBody.data.url).indexOf('http') === 0
        ? respBody.data.url
        : API_BASE + (respBody.data.url || '')
      log.info('发现新版本 ' + latestVersion + ' -> ' + absUrl)
      send(EVENT_NAMES.updateAlert, {
        log: respBody.data.updateLog || ('发现新版本 ' + latestVersion),
        updateUrl: absUrl,
      })
    } else {
      log.info('当前已是最新版本: ' + SCRIPT_VERSION)
    }
  } catch (e) {
    log.warn('更新检查失败: ' + (e && e.message))
  }
}

// 异步调用（不阻塞 inited；失败静默，不影响正常音源功能）
checkUpdate()
})();

/* ==================== 音源: 轻量音源（四平台多源并行） (2.1.0) | 源文件: 洛雪音源18.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 11;
/**
 * @name 轻量音源（四平台多源并行）
 * @description QQ/网易/酷狗/酷我多线路并发取链，谁先通过音频头校验用谁；含超时取消与冷却。
 * @version 2.1.0
 * @author 本地定制
 * @license MIT
 */
(function () {
  'use strict';
  var lx = globalThis.__LXCF;
  if (!lx || !lx.request || !lx.on || !lx.send) throw new Error('播放器未提供 LX 音源接口');

  // 当前默认只显示 QQ/网易，并关闭跨平台换歌。
  // 需要旧版的五平台同曲兜底时，可将下面两项分别改为 false / true。
  var DEFAULTS = {
    focusQQWY: false,
    allowSameSongFallback: true,
    requestTimeoutMs: 3000,
    headTimeoutMs: 1500,
    totalTimeoutMs: 6000,
    hedgeDelayMs: 0,
    cooldownMs: 45000,
    cacheTtlMs: 75000,
    cacheRecheckMs: 20000,
    maxCacheEntries: 96,
    maxHttpRequests: 5,
    maxResolverJobs: 3,
    disabledProviders: [],
    // wy-ffapi 与 wy-bileizhen 已适配，但本次有超时样本，默认不排入队列。
    extraProviders: ['qq-lzm', 'wy-yutang', 'wy-kangqi', 'wy-qjqq', 'wy-lzm']
  };
  // 可选的宿主配置，仅覆盖已知键；不使用浏览器或 Node API。
  var CONFIG = Object.assign({}, DEFAULTS);
  var override = globalThis.__QINGLIU_CONFIG__;
  if (override) Object.keys(DEFAULTS).forEach(function (key) {
    if (override[key] !== undefined) CONFIG[key] = override[key];
  });

  var UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36';
  var aliases = { qq: 'tx', tencent: 'tx', netease: 'wy', kuwo: 'kw', kugou: 'kg', migu: 'mg' };
  var names = { tx: 'QQ音乐', wy: '网易云音乐', kw: '酷我音乐', kg: '酷狗音乐', mg: '咪咕音乐' };
  var cache = new Map(), pending = new Map(), health = new Map();
  var httpActive = 0, httpQueue = [], gdTimes = [];

  function fail(message, kind) {
    var error = new Error(message);
    error.kind = kind || 'network';
    return error;
  }
  function first(info, fields) {
    for (var i = 0; i < fields.length; i++) {
      var value = info[fields[i]];
      if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim();
      if (info.meta) {
        value = info.meta[fields[i]];
        if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value).trim();
      }
    }
    return '';
  }
  function getId(source, info) {
    var fields = source === 'kg' ? ['hash', 'songmid', 'id'] :
      source === 'mg' ? ['copyrightId', 'songmid', 'id'] :
      source === 'kw' ? ['rid', 'songmid', 'id', 'hash'] : ['songmid', 'mid', 'id', 'hash'];
    return first(info, fields).replace(source === 'kw' ? /^MUSIC_/ : /$^/, '');
  }
  function duration(info) {
    var value = info.interval || info.duration || info.DURATION || 0;
    if (typeof value === 'string' && value.indexOf(':') >= 0) {
      return value.split(':').reduce(function (a, b) { return a * 60 + Number(b); }, 0) || 0;
    }
    value = Number(value) || 0;
    return value > 10000 ? value / 1000 : value;
  }
  function normalized(value) {
    return String(value || '').toLowerCase().replace(/&nbsp;/gi, '').replace(/（/g, '(').replace(/）/g, ')').replace(/\s+/g, '');
  }
  function singerKey(value) {
    return String(value || '').split(/\s*[、/&＆;,，]\s*/).map(normalized).filter(Boolean).sort().join('|');
  }
  function query(values) {
    return Object.keys(values).map(function (key) { return encodeURIComponent(key) + '=' + encodeURIComponent(values[key]); }).join('&');
  }
  function json(value) {
    if (typeof value === 'string') {
      try { return JSON.parse(value); } catch (_) { throw fail('接口未返回 JSON', 'business'); }
    }
    return value;
  }
  function searchJson(text) {
    if (typeof text !== 'string') return text;
    try { return JSON.parse(text); } catch (_) {}
    // 旧搜索 API 使用单引号字符串；逐字符转义为 JSON，绝不 eval。
    var out = '', i = 0;
    while (i < text.length) {
      var ch = text[i++];
      if (ch === "'" || ch === '"') {
        var quote = ch, value = '', closed = false;
        while (i < text.length) {
          ch = text[i++];
          if (ch === quote) { closed = true; break; }
          if (ch !== '\\') { value += ch; continue; }
          ch = text[i++];
          var simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\\': '\\', "'": "'", '"': '"', '/': '/' };
          if (Object.prototype.hasOwnProperty.call(simple, ch)) value += simple[ch];
          else if ((ch === 'u' && /^[0-9a-f]{4}$/i.test(text.slice(i, i + 4))) || (ch === 'x' && /^[0-9a-f]{2}$/i.test(text.slice(i, i + 2)))) {
            var length = ch === 'u' ? 4 : 2;
            value += String.fromCharCode(parseInt(text.slice(i, i + length), 16));
            i += length;
          } else value += '\\' + ch;
        }
        if (!closed) throw fail('备用搜索返回不完整', 'business');
        out += JSON.stringify(value);
      } else if (/[A-Za-z_]/.test(ch)) {
        var word = ch;
        while (i < text.length && /[A-Za-z_]/.test(text[i])) word += text[i++];
        out += ({ True: 'true', False: 'false', None: 'null' })[word] || word;
      } else out += ch;
    }
    try { return JSON.parse(out); } catch (_) { throw fail('备用搜索格式无法解析', 'business'); }
  }
  function urlFrom(data) {
    data = json(data);
    if (!data || typeof data !== 'object') throw fail('接口返回空数据', 'business');
    if (data.code === 429 || data.code === 401 || data.code === 403 || data.code === 'APP_UPGRADE_REQUIRED') {
      throw fail('接口限流或需要授权', 'limited');
    }
    var url = data.url || (data.data && data.data.url);
    if (typeof url !== 'string' || !/^https?:\/\/[^\s]+$/i.test(url.trim())) throw fail('该接口无可用歌曲', 'business');
    return url.trim();
  }
  function makeContext() {
    var listeners = [];
    return {
      stopped: false,
      deadline: Date.now() + CONFIG.totalTimeoutMs,
      add: function (fn) { listeners.push(fn); return fn; },
      remove: function (fn) { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
      stop: function () {
        if (this.stopped) return;
        this.stopped = true;
        listeners.slice().forEach(function (fn) { fn(); });
        listeners = [];
      }
    };
  }
  function drain() {
    while (httpActive < CONFIG.maxHttpRequests && httpQueue.length) {
      var item = httpQueue.shift();
      if (!item.done()) item.start();
    }
  }
  function http(ctx, url, options, timeout) {
    return new Promise(function (resolve, reject) {
      var settled = false, started = false, abort = null;
      var remaining = ctx.deadline - Date.now();
      var wanted = timeout || CONFIG.requestTimeoutMs;
      var wait = Math.min(wanted, remaining);
      var deadlineLimited = remaining <= wanted;
      var timer;
      function finish(error, response, cancel) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        ctx.remove(onCancel);
        if (cancel && typeof abort === 'function') { try { abort(); } catch (_) {} }
        if (started) httpActive--;
        if (error) reject(error); else resolve(response);
        drain();
      }
      function onCancel() { finish(fail('请求已取消', 'cancel'), null, true); }
      var item = {
        done: function () { return settled || ctx.stopped; },
        start: function () {
          started = true;
          httpActive++;
          try {
            abort = lx.request(url, Object.assign({ method: 'GET', headers: { 'User-Agent': UA }, timeout: wait }, options || {}), function (error, response, body) {
              if (error) return finish(fail('网络请求失败', 'network'));
              response = response || {};
              if (response.body === undefined) response.body = body;
              if (Number(response.statusCode) === 429) return finish(fail('接口限流', 'limited'));
              if (Number(response.statusCode) >= 400) return finish(fail('HTTP ' + response.statusCode, Number(response.statusCode) >= 500 ? 'network' : 'business'));
              finish(null, response);
            });
          } catch (_) { finish(fail('宿主请求异常', 'network')); }
          // 兼容同步 callback 以及宿主随后才返回取消句柄的情况。
          if (settled && ctx.stopped && typeof abort === 'function') { try { abort(); } catch (_) {} }
        }
      };
      if (ctx.stopped || wait <= 0) return reject(fail('总等待时间已用完', 'cancel'));
      ctx.add(onCancel);
      timer = setTimeout(function () {
        if (deadlineLimited) ctx.stop();
        else finish(fail('接口超时', started ? 'network' : 'cancel'), null, true);
      }, wait);
      httpQueue.push(item);
      drain();
    });
  }
  function header(headers, name) {
    headers = headers || {};
    var keys = Object.keys(headers);
    for (var i = 0; i < keys.length; i++) if (keys[i].toLowerCase() === name) return String(headers[keys[i]]);
    return '';
  }
  function verify(ctx, url, info) {
    return http(ctx, url, { method: 'HEAD', headers: { 'User-Agent': UA } }, CONFIG.headTimeoutMs).then(function (response) {
      if (![200, 206].includes(Number(response.statusCode))) throw fail('音频链接状态异常', 'media');
      var type = header(response.headers, 'content-type').toLowerCase();
      if (!/audio|octet-stream|application\/ogg/.test(type) || /html|json|text\//.test(type)) throw fail('返回的不是音频', 'media');
      var size = Number(header(response.headers, 'content-length')) || 0;
      var seconds = duration(info);
      // 阻止错误提示音及明显短于目标曲目的试听片段；这不是完整音轨/编码校验。
      var minimum = Math.max(128000, seconds * 3000);
      if (size > 0 && size < minimum) throw fail('返回的是短片段或提示音', 'media');
      return url;
    }).catch(function (error) {
      if (error.kind === 'business' && /HTTP 40[13]/.test(error.message)) error.kind = 'media';
      throw error;
    });
  }
  function post(ctx, url, body) {
    return http(ctx, url, { method: 'POST', headers: { 'User-Agent': 'lx-music-mobile/2.0.0', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return urlFrom(r.body); });
  }
  function wwwweb(ctx, source, info, quality) {
    return post(ctx, 'https://c.wwwweb.top/music/url', { source: source, musicId: getId(source, info), quality: quality });
  }
  function qqResolve(ctx, info) {
    return http(ctx, 'https://api.xunhuisi.store/API/QQMusic/Song.php?' + query({ mid: getId('tx', info), type: 'json' })).then(function (r) {
      var data = json(r.body);
      if (!data || Number(data.code) !== 200 || typeof data.music_url !== 'string') throw fail('QQ 专用接口没有可播音频', 'business');
      var url = data.music_url.trim();
      if (!/^https?:\/\/[^\s]+$/i.test(url)) throw fail('QQ 音频地址无效', 'business');
      return url;
    });
  }
  function pathValue(data, path) {
    var keys = path.split('.');
    for (var i = 0; i < keys.length; i++) {
      if (data === null || data === undefined) return undefined;
      data = data[keys[i]];
    }
    return data;
  }
  function apiUrl(response, paths) {
    var data = json(response.body);
    if (!data || typeof data !== 'object') throw fail('备用接口无歌曲数据', 'business');
    var code = data.code === undefined ? data.status : data.code;
    if ([401, 403, 429].indexOf(Number(code)) >= 0) throw fail('备用接口需要授权或被限流', 'limited');
    for (var i = 0; i < paths.length; i++) {
      var value = pathValue(data, paths[i]);
      if (typeof value === 'string' && /^https?:\/\/[^\s]+$/i.test(value.trim())) return value.trim();
    }
    throw fail('备用接口没有音频地址', 'business');
  }
  function formRequest(ctx, url, values, referer) {
    var headers = { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' };
    if (referer) headers.Referer = referer;
    return http(ctx, url, { method: 'POST', headers: headers, body: query(values) });
  }
  // 不使用共享账号卡密；每个接口只读取明确的音频字段。
  var EXTRA = {
    'qq-lzm': { source: 'tx', qualities: ['128k', '320k'], run: function (ctx, info) {
      return formRequest(ctx, 'https://music.lzmhhh.com/api/music/url', { id: getId('tx', info), type: 'qq' }, 'https://music.lzmhhh.com/').then(function (r) { return apiUrl(r, ['data', 'data.url']); });
    } },
    'wy-yutang': { source: 'wy', qualities: ['128k', '320k', 'flac'], run: function (ctx, info, quality) {
      return http(ctx, 'https://api.yutangxiaowu.cn/api/music/Song_V1?' + query({ url: getId('wy', info), level: level(quality), type: 'json' })).then(function (r) { return apiUrl(r, ['url', 'data.url']); });
    } },
    'wy-kangqi': { source: 'wy', qualities: ['128k', '320k', 'flac'], run: function (ctx, info, quality) {
      return formRequest(ctx, 'https://ncm.kangqiovo.com/Song_V1', { url: getId('wy', info), level: level(quality), type: 'json' }, 'https://ncm.kangqiovo.com/').then(function (r) { return apiUrl(r, ['data.url', 'url']); });
    } },
    'wy-qjqq': { source: 'wy', qualities: ['128k', '320k', 'flac'], run: function (ctx, info, quality) {
      return formRequest(ctx, 'https://metings.qjqq.cn/Song_V1', { url: getId('wy', info), level: level(quality), type: 'json' }).then(function (r) { return apiUrl(r, ['data.url', 'url']); });
    } },
    'wy-ffapi': { source: 'wy', qualities: ['128k', '320k', 'flac'], run: function (ctx, info, quality) {
      return http(ctx, 'https://ffapi.cn/int/v1/netease_url?' + query({ id: getId('wy', info), quality: level(quality) })).then(function (r) { return apiUrl(r, ['url', 'data.url']); });
    } },
    'wy-bileizhen': { source: 'wy', qualities: ['128k', '320k', 'flac'], run: function (ctx, info, quality) {
      // 这是音频流型接口；直接交给统一 HEAD 校验，不能先下载整首再当 JSON 解析。
      return Promise.resolve('https://api.bileizhen.top/api/netease?' + query({ id: getId('wy', info), level: level(quality) }));
    } },
    'wy-lzm': { source: 'wy', qualities: ['320k'], run: function (ctx, info) {
      // 该接口固定返回其服务端音质，不把它当作 FLAC 或低码率专线。
      return formRequest(ctx, 'https://music.lzmhhh.com/api/music/url', { id: getId('wy', info), type: 'wy' }, 'https://music.lzmhhh.com/').then(function (r) { return apiUrl(r, ['data', 'data.url']); });
    } }
  };
  function level(quality) { return { '128k': 'standard', '320k': 'exhigh', flac: 'lossless' }[quality]; }

  // ==== 酷狗（kg）直连通道 ====
  function kugouMobile(ctx, info) {
    var hash = getId('kg', info);
    if (!hash) return Promise.reject(fail('酷狗歌曲缺少 hash', 'business'));
    return http(ctx, 'https://m.kugou.com/app/i/getSongInfo.php?' + query({ cmd: 'playInfo', hash: hash }), {
      headers: { 'User-Agent': UA, 'Referer': 'https://m.kugou.com/' }
    }).then(function (r) {
      var data = json(r.body);
      var url = data && (data.url || (data.data && data.data.url));
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw fail('酷狗 playInfo 没有返回播放地址', 'business');
      return url;
    });
  }
  function kugouWebApi(ctx, info) {
    var hash = getId('kg', info);
    if (!hash) return Promise.reject(fail('酷狗歌曲缺少 hash', 'business'));
    var mid = ''; for (var i = 0; i < 32; i++) mid += '0123456789abcdef'[Math.floor(Math.random() * 16)];
    var dfid = '1' + Math.random().toString(16).slice(2, 10) + '9';
    var albumId = first(info, ['albumId', 'album_id', 'albumid']);
    return http(ctx, 'https://wwwapi.kugou.com/yy/index.php?' + query({ r: 'play/getdata', hash: hash, album_id: albumId, dfid: dfid, mid: mid, platid: '4' }), {
      headers: { 'User-Agent': UA, 'Referer': 'https://www.kugou.com/', 'Cookie': 'kg_mid=' + mid + '; kg_dfid=' + dfid + ';' }
    }).then(function (r) {
      var data = json(r.body);
      var url = data && data.data && (data.data.play_url || data.data.play_backup_url);
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw fail('酷狗接口没有返回播放地址', 'business');
      return url;
    });
  }
  function kuwoDirect(ctx, info, quality) {
    var br = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac' }[quality];
    return http(ctx, 'http://nmobi.kuwo.cn/mobi.s?' + query({ f: 'web', user: 0, source: 'kwplayerhd_ar_1.1.4.5_tianbao_T1A_qirui.apk', type: 'convert_url_with_sign', rid: getId('kw', info), br: br })).then(function (r) { return urlFrom(r.body); });
  }
  function gd(ctx, info, quality) {
    var now = Date.now();
    gdTimes = gdTimes.filter(function (t) { return now - t < 300000; });
    if (gdTimes.length >= 40) return Promise.reject(fail('GD 公共接口暂缓请求', 'limited'));
    gdTimes.push(now);
    return http(ctx, 'https://music-api.gdstudio.xyz/api.php?' + query({ types: 'url', source: 'netease', id: getId('wy', info), br: { '128k': 128, '320k': 320, flac: 740 }[quality] })).then(function (r) { return urlFrom(r.body); });
  }
  function sameSong(info, candidate) {
    var title = normalized(info.name || info.songname || info.songName);
    var artist = singerKey(info.singer || info.artist);
    // 使用 SONGNAME 保留伴奏/现场/片段标记，不能只看接口的通用 NAME 字段。
    if (!title || !artist || title !== normalized(candidate.SONGNAME || candidate.NAME) || artist !== singerKey(candidate.ARTIST)) return false;
    var targetDuration = duration(info), candidateDuration = duration(candidate);
    if (targetDuration && candidateDuration && Math.abs(targetDuration - candidateDuration) > 4) return false;
    var album = normalized(info.albumName || info.album);
    var candidateAlbum = normalized(candidate.ALBUM);
    if (album && candidateAlbum && album !== candidateAlbum) return false;
    // 没有时长可交叉核对时，必须有相同专辑。
    if (!(targetDuration && candidateDuration) && !(album && candidateAlbum && album === candidateAlbum)) return false;
    return true;
  }
  function matchKuwo(ctx, info) {
    var title = info.name || info.songname || info.songName;
    var artist = info.singer || info.artist;
    if (!title || !artist) return Promise.reject(fail('缺少歌名或歌手，未启用同曲换源', 'business'));
    return http(ctx, 'https://search.kuwo.cn/r.s?' + query({ all: title + ' ' + artist, ft: 'music', itemset: 'web_2013', client: 'kt', pn: 0, rn: 8, rformat: 'json', encoding: 'utf8' })).then(function (r) {
      var data = searchJson(r.body);
      var candidates = data && data.abslist || [];
      var found = candidates.filter(function (item) { return sameSong(info, item); })[0];
      if (!found) throw fail('没有找到歌名、歌手和版本一致的备用歌曲', 'business');
      return Object.assign({}, info, { rid: String(found.MUSICRID).replace(/^MUSIC_/, ''), hash: '', songmid: '', id: '' });
    });
  }
  function state(key) {
    if (!health.has(key)) health.set(key, { failures: 0, until: 0 });
    return health.get(key);
  }
  function note(key, error) {
    var s = state(key);
    if (!error) { s.failures = 0; s.until = 0; return; }
    if (error.kind === 'cancel' || error.kind === 'business') return;
    s.failures++;
    if (error.kind === 'limited' || s.failures >= 2) s.until = Date.now() + CONFIG.cooldownMs;
  }
  function jobs(ctx, source, info, quality) {
    var result = [], gdAdded = false;
    function add(key, run) {
      var disabled = Array.isArray(CONFIG.disabledProviders) && CONFIG.disabledProviders.some(function (id) { return key === id || key.indexOf(id + ':') === 0; });
      if (disabled) return;
      if (state(key).until <= Date.now()) result.push({ key: key, run: run });
    }
    if (source === 'tx' && quality === '128k') add('qq-dedicated', function () { return qqResolve(ctx, info); });
    if (source !== 'mg' && source !== 'tx') add('wwwweb:' + source + ':' + quality, function () { return wwwweb(ctx, source, info, quality); });
    // 快速候选排在旧的公共备用之前。这里只是候选队列，不会同时请求全部接口。
    (Array.isArray(CONFIG.extraProviders) ? CONFIG.extraProviders : []).forEach(function (id) {
      var provider = EXTRA[id];
      if (provider && provider.source === source && provider.qualities.indexOf(quality) >= 0) {
        add(id + ':' + quality, function () { return provider.run(ctx, info, quality); });
        if (source === 'wy' && !gdAdded) {
          add('gd:' + quality, function () { return gd(ctx, info, quality); });
          gdAdded = true;
        }
      }
    });
    if (source === 'tx') add('wwwweb:' + source + ':' + quality, function () { return wwwweb(ctx, source, info, quality); });
    if (source === 'kw') add('kuwo-direct:' + quality, function () { return kuwoDirect(ctx, info, quality); });
    if (source === 'kg') {
      add('kg-mobile:' + quality, function () { return kugouMobile(ctx, info); });
      add('kg-webapi:' + quality, function () { return kugouWebApi(ctx, info); });
    }
    if (source === 'wy') {
      if (!gdAdded) add('gd:' + quality, function () { return gd(ctx, info, quality); });
      if (quality === '128k') add('netease-free', function () { return Promise.resolve('https://music.163.com/song/media/outer/url?id=' + encodeURIComponent(getId('wy', info)) + '.mp3'); });
    }
    if (source !== 'kw' && CONFIG.allowSameSongFallback) {
      var match;
      function matched() { if (!match) match = matchKuwo(ctx, info); return match; }
      add('same-song:wwwweb:' + quality, function () { return matched().then(function (candidate) { return wwwweb(ctx, 'kw', candidate, quality); }); });
      add('same-song:kuwo-direct:' + quality, function () { return matched().then(function (candidate) { return kuwoDirect(ctx, candidate, quality); }); });
    }
    return result;
  }
  function race(ctx, candidates, info) {
    return new Promise(function (resolve, reject) {
      var count = candidates.length, complete = false, errors = [], timers = [];
      var next = 0, active = 0, hedged = false;
      if (!count) return reject(fail('没有可用候选：接口已停用或冷却中', 'business'));
      function finish(error, url) {
        if (complete) return;
        complete = true;
        timers.forEach(clearTimeout);
        ctx.stop();
        if (error) reject(error); else resolve(url);
      }
      timers.push(setTimeout(function () { finish(fail('取链超过 ' + (CONFIG.totalTimeoutMs / 1000) + ' 秒，已停止等待')); }, Math.max(1, ctx.deadline - Date.now())));
      function pump() {
        if (complete) return;
        var limit = hedged ? Math.max(1, Math.min(2, CONFIG.maxResolverJobs)) : 1;
        while (active < limit && next < candidates.length) launch(candidates[next++]);
      }
      function launch(candidate) {
          if (complete) return;
          active++;
          Promise.resolve().then(candidate.run).then(function (url) { return verify(ctx, url, info); }).then(function (url) {
            if (complete) return;
            note(candidate.key, null);
            finish(null, url);
          }, function (error) {
            if (complete) return;
            if (ctx.stopped) return finish(fail('取链超过 ' + (CONFIG.totalTimeoutMs / 1000) + ' 秒，已停止等待'));
            active--;
            note(candidate.key, error);
            errors.push(candidate.key + ': ' + error.message);
            if (--count === 0) finish(fail('当前歌曲未找到可播链接：' + errors.join('；'), 'business'));
            else pump();
          });
      }
      // 解析任务包括取链和 HEAD 校验。最多两条任务占位，避免大量 API 请求把已拿到的音频校验堵在队尾。
      timers.push(setTimeout(function () { hedged = true; pump(); }, CONFIG.hedgeDelayMs));
      pump();
    });
  }
  function store(key, url) {
    cache.delete(key);
    cache.set(key, { url: url, at: Date.now() });
    while (cache.size > CONFIG.maxCacheEntries) cache.delete(cache.keys().next().value);
  }
  function resolveMusic(source, info, quality) {
    source = aliases[source] || source;
    if (!names[source] || (CONFIG.focusQQWY && source !== 'tx' && source !== 'wy')) return Promise.reject(fail('本版重点支持 QQ 和网易云', 'business'));
    if (['128k', '320k', 'flac'].indexOf(quality) < 0) return Promise.reject(fail('请使用标准、320k 或 FLAC 音质', 'business'));
    var id = getId(source, info);
    if (!id) return Promise.reject(fail('歌曲缺少平台 ID，请重新搜索', 'business'));
    var key = [source, id, quality, info.name || '', info.singer || ''].join('|');
    if (pending.has(key)) return pending.get(key);
    var ctx = makeContext(), cached = cache.get(key);
    var work, fresh = false;
    if (cached && Date.now() - cached.at < CONFIG.cacheTtlMs) {
      work = Date.now() - cached.at < CONFIG.cacheRecheckMs ? Promise.resolve(cached.url) : verify(ctx, cached.url, info).then(function (url) { fresh = true; return url; });
      work = work.catch(function () { cache.delete(key); return race(ctx, jobs(ctx, source, info, quality), info).then(function (url) { fresh = true; return url; }); });
    } else work = race(ctx, jobs(ctx, source, info, quality), info).then(function (url) { fresh = true; return url; });
    work = work.then(function (url) { ctx.stop(); if (fresh) store(key, url); pending.delete(key); return url; }, function (error) { ctx.stop(); pending.delete(key); cache.delete(key); throw error; });
    pending.set(key, work);
    return work;
  }
  lx.on(lx.EVENT_NAMES.request, function (event) {
    if (!event || event.action !== 'musicUrl') return Promise.reject(fail('仅支持歌曲播放取链', 'business'));
    return resolveMusic(event.source, event.info && event.info.musicInfo || {}, event.info && event.info.type || '128k');
  });
  var sources = {};
  (CONFIG.focusQQWY ? ['tx', 'wy'] : ['tx', 'wy', 'kw', 'kg']).forEach(function (source) {
    sources[source] = { name: names[source], type: 'music', actions: ['musicUrl'], qualitys: source === 'tx' ? ['128k'] : ['128k', '320k', 'flac'] };
  });
  lx.send(lx.EVENT_NAMES.inited, { status: true, sources: sources });
})();
})();

/* ==================== 音源: Hei Music聚合源 (v2.2.2) | 源文件: 洛雪音源19.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 12;
/**
 * @name Hei Music聚合源
 * @description 聚合自公开接口 Q群516649104
 * @version v2.2.2-261031-fix
 * @author Compile by CatXiaolan
 */
;(function() {


const { EVENT_NAMES, request, on, send } = globalThis.__LXCF

// ========== 统计上报配置 ==========
// 上报地址存储于内部资源表，由 PANEL_REPORT_URL 运行时解码获得，源码中不含明文地址
// 为空字符串则不上报（PANEL_REPORT_URL 定义见下方解码函数之后）

// ========== 内部资源解码（密钥与字符表均在运行时派生，源码不保存明文） ==========
var _0x2b6e = [
  18,25,81,2,51,94,182,254,195,227,145,196,252,198,139,
]
var _0x2b6f = ''
var _0x2b6c = function() {
  if (_0x2b6f) return _0x2b6f
  var s = ''
  for (var i = 0; i < _0x2b6e.length; i++) s += String.fromCharCode((_0x2b6e[i] ^ (0x5a + i * 7)) & 255)
  return (_0x2b6f = s)
}
var _0x2b70 = [
  56,48,8,41,60,4,53,44,21,23,44,15,3,23,8,35,
  37,22,48,48,21,14,26,7,12,21,22,54,1,63,39,18,
  2,37,7,61,59,50,18,51,18,26,0,34,7,54,49,22,
  20,46,26,2,54,11,35,42,39,49,52,62,48,20,63,9,
]
var _0x2b71 = ''
var _0x2b6d = function() {
  if (_0x2b71) return _0x2b71
  var s = ''
  for (var i = 0; i < _0x2b70.length; i++) {
    var v = _0x2b70[i] ^ ((0x33 + ((i * 29) & 63)) & 63)
    s += String.fromCharCode(v < 26 ? 65 + v : v < 52 ? 71 + v : v < 62 ? v - 4 : v === 62 ? 95 : 45)
  }
  return (_0x2b71 = s)
}
// 解包：3 字符还原 16 位值（含位置轮换还原）
var _0x4e11 = function(str) {
  var A = _0x2b6d(), r = [], n = 0
  for (var i = 0; i + 2 < str.length; i += 3) {
    var v = (A.indexOf(str.charAt(i)) << 12) | (A.indexOf(str.charAt(i + 1)) << 6) | A.indexOf(str.charAt(i + 2))
    r.push((v - n * 17) & 0xffff)
    n++
  }
  return r
}
// 解码：逐字符与派生键异或还原明文
var _0x4e8f = function(arr) {
  var k = _0x2b6c(), r = ""
  for (var i = 0; i < arr.length; i++) r += String.fromCharCode(arr[i] ^ k.charCodeAt(i % k.length))
  return r
}

// 内部资源表（运行时解码，不含明文）
var _0xa3b1 = {
  nianxin_kw: 'LLRLLDLgQLgmLgxLgYLljLj2LjbLlHLjwLbOLbOLjELAbLbWLbmLAuLb-LULLU6LUgLUMLSALUQLSSLS5LOALSYLOHLOwLvTLvxLOZLvsL5_L5fL9FL9LL58L9SL9MLMbL9_',
  gdstudio: 'LLRLLDLgQLgmLgxLgYLljLj2LjbLlpLjoLjALjILbcLAbLbELbVLbsLbPLA8LU8LUwLAyLUPLUwLOSLOSLS-LSTLOxLvWLOpLvCLO-L56L5TL5GLvx',
  qq_vkey: 'LLRLLDLgQLgmLgxLgYLljLj2LloLltLjvLjaLAOLjkLbhLAWLbwLAELbHLU6LUiLUxLUNLOjLU3LOgLSSLvOLSxLOQLOZLORLvxLvvL56L5nL5-L5S',
  qq_cdn: 'LLRLLDLgQLgmLgxLgYLljLj2LlILlQLjvLj9LjHLj_LALLbpLbWLbsLABLAELUKLUoLAPLUfLUuLSOLSMLSYLOZLvgLOWLO8LOy',
  ynx_tx: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLblLbvLj3Lb_LbSLb3LbDLAZLbILAXLUVLUxLS2LUZLUoLSSLSeLS7LOrLOALOELOnLvhLvvLvsL5DL5-L9mL5tL5CL9C',
  ynx_tx2: 'LLRLLDLgQLgmLgxLgYLljLj2Ll6LlhLbvLlfLAOLjQLb-LbRLATLAwLUFLUELU8LUgLUMLSULS6LOALSmLSoLSyLvgLOaLOTLvCLOZLv6L9FL5ELvxL5GL9wL9CL9bL9o',
  nianxin_wy: 'LLRLLDLgQLgmLgxLgYLljLj2LjbLlHLjwLbOLbOLjELAbLbWLbmLAuLb-LULLU6LUgLUMLSALUQLSSLS5LOALSYLOHLOwLvTLvxLOZLvsL5_L5fL9FL5oL5zL9SL9MLMbL9_',
  nianxin_tx: 'LLRLLDLgQLgmLgxLgYLljLj2LjbLlHLjwLbOLbOLjELAbLbWLbmLAuLb-LULLU6LUgLUMLSALUQLSSLS5LOALSYLOHLOwLvTLvxLOZLvsL5_L5fL9FL5wL5dL9SL9MLMbL9_',
  nianxin_kg: 'LLRLLDLgQLgmLgxLgYLljLj2LjbLlHLjwLbOLbOLjELAbLbWLbmLAuLb-LULLU6LUgLUMLSALUQLSSLS5LOALSYLOHLOwLvTLvxLOZLvsL5_L5fL9FL9LL5hL9SL9MLMbL9_',
  wwwweb: 'LLRLLDLgQLgmLgxLgYLljLj2LlxLj6Lj3LjFLjuLjVLALLbCLATLAYLbhLAsLARLSbLAyLUCLUwLScLOULSHLSDLvO',
  vkeys_tx: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLblLbOLj3Lj-LALLb3Lb0LbsLALLAYLARLSbLAyLUCLUwLScLOULSuLSHLvULOCLOoLvELv5L5oL5XL9gL5mL5PL9oLMAL9jLMUL94',
  migu_search: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLjwLbOLj4LbxLASLb6LATLA-LbyLAWLU1LUgLUMLSULS6LS1LUxLvOLSDLOfLOZLOTLvoLvmLvpL5dL5gLvcL9bL5wL9GLMAL9wL9uL7lLMELMCL73L7HL7hL78L7fLBZ',
  migu_listen: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLjwLbOLjILbxLASLb6LATLA-LbyLAWLU1LUgLUMLSULS6LOWLS8LSRLOlLvtLvsLvWLOCLv4Lv-LvWL5LL5xLMbL53LMUL9UL93L9uL7ALMZL7WL7CL7OL7pL7_LFgLBmLBtLB8LFcLFALF5LFyL2bLmwL2XL2cLmu',
  vkeys_tx_v2: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLblLbOLj3Lj-LALLb3Lb0LbsLALLAYLARLUCLUILOALUQLS6LS5LOULSoLOALOxLOoLvELOfLvKL5RL51L9FL5PL5yL96L9FL91L9x',
  aa_cab_tx: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLj6LjxLlILAOLj6LAbLbCLAtLACLABLUYLUKLUoLAPLUfLUu',
  oiapi_migu: 'LLRLLDLgQLgmLgxLgYLljLj2LjULloLjxLjBLbSLbxLASLboLbeLbELbGLAsLU_LUlLUYLUfLSaLS6LSyLS1LSKLOuLOkLO1',
  kw_mobi: 'LLRLLDLgQLgmLjjLgVLljLlNLjbLlYLjILjALAOLj-Lb3LbGLbtLbsLALLAYLARLSbLUmLUxLUwLSOLS5',
  report_url: 'LLRLLDLgQLgmLjjLgVLljLjbLbSLj8LloLbFLAOLbpLjPLAWLAdLb1LUmLSlLATLAtLUcLSpLSTLSSLS9LOlLSkLvALOsLO0LOELvBLvQL5T',
  ynx_apikey_a: 'LgcLLQLlgLlNLlxLgwLgTLlILlPLjtLl3LbNLb3LbXLj4LAZLAeLAZLUmLATLAwLAQLUyLS6LS0LSZLUxLSfLOXLS4LOoLvd',
  ynx_apikey_b: 'LgPLgzLLYLlMLlZLlaLlILlPLj6LluLluLlcLjILbRLAjLA3LAeLbCLU7LUhLUdLATLUsLUELStLSPLOFLOwLOTLScLO1Lve',
  shouji_tx_a: 'LLRLLDLgQLgmLgxLgYLljLj2LlxLleLjxLjBLbSLbxLbuLbTLbnLbELA_LAnLUGLUlLAxLUtLUILOALSmLSoLSyLvgLv8LOJLvuLvBL5PL5aL5TL52L9LL5yL93LMJ',
  shouji_tx_b: 'LgZLLQLlgLLPLgtLgwLgwLlILj1Ll-LlYLjlLb4LbDLjILAGLA_Lb1LbxLUyLA8LUcLUsLUcLSTLU3LUcLSGLO_LS6LvxLvzLOVLOxL5GL5nLvCL5ML9YL5-L9fL5ZLM6LMTL7LL7xL7JL7xLMsLB-L78L7WLFLLFtLFnLBYLBILFfLm_LFYLmtL2nL2yLN9',
  shouji_tx_c: 'LgYLLDLgKLgmLg8Lg4LlGLgILjULl6',
  migu_referer_app: 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLjwLbOLjILbxLASLb6LATLA-LbyLAWLU1LUgLUMLSULS6',
  migu_referer: 'LLRLLDLgQLgmLgxLgYLljLj2LjbLlpLjoLjALjILbxLAOLbRLbQLA6LA-LACLUVLUl',
}

// 运行时解码内部资源
var _dec = function(name) {
  return _0x4e8f(_0x4e11(_0xa3b1[name]))
}

// 上报地址（解码获得，避免明文；为空则不上报）
// v1.6.2-lite：置空停用。原作者面板的更新检查、版本停用、用户ID下发、广播通知、
// 播放统计上报、IP/设备指纹上报全部依赖此地址，置空后所有面板通信静默归零。
// 如需恢复统计上报（不恢复更新检查），把下一行改回 _dec('report_url')。
var PANEL_REPORT_URL = ''

// 内部文案表（运行时解码，按索引取值）
var _0x2c7a = [
  'SFgA35SSl', 'AGIAfMLlMLgYLgmLjO',
  'AGIAfMLlFLgp', 'LLGLL8LgGLgSLgxOUHO3j',
  'LLGLL8LgGLgSLgxOUHO3jLgxLjw', 'AGIAfMLliLgD',
  'viEvecU-3UXL', 'AGIAfMLg3LgS',
  'LLwLLYLgZLLILghLlkLlcLgELjLLlGLj3Lja', 'LLfLLRLg3Lg7Lg8Llr',
  'LLQLL6LgoLgMLghLleLjgLl2', 'LLdLLxvkobZ3S0-vgN',
  'AqKAqGU2SSyl', 'UdJUhRvkobZ3UPd',
  'UaGv0FOlAANn', 'LLLLLHLlmAbhS0q',
  'LLCLL1LLZLggLgpLlr', 'LLtLLKLgxLgmLg3Aq_Ai7',
  'vbfUvxLgyLL-LgwLlk', 'AGIAfMLlMLgYLgmLjOLgYLjMUYWUeVLbKLjKbPwA3OAR7',
  'AGIAfMLlMLgYLgmLjOLgYLjMbc8UJYUFzOugAc6A2R', 'AGIAfMLlFLgpLjjLgnbIDUJ2UFnLj4LjQLjr',
  'AGIAfMLlFLgpLjjLgnUQ8U0GLlRLjJbcTAQyAVU', 'AGIAfMLliLgDLjjLgnbIDUJ2UFnLj4LbbLlf',
  'AGIAfMLliLgDLjjLgnUQ8U0GLlRLjJbcTAQyAVU', 'LLQLL6LgoLgMLghLleLjgLl2Lj4Lj4bcTUnSUmkOu4APHANE',
  'LLQLL6LgoLgMLghLleLjgLl2Lj4Lj4U3tUDMLjtLbibPpA3FAVR', 'LLQLL6LgoLgMLghLleLjgLl2LjZO2TAN2Ap7OZj',
  'LLdLLxvkobZ3S0-vgNLgsbPtUnUUmiLlcLjNLjy', 'LLdLLxvkobZ3S0-vgNLgYLjMUYWUeVLbKLjKbPwA3OAR7',
  'LLdLLxvkobZ3S0-vgNLgYLjMURjvgSA_dURWUJTva1UNL', 'SFgA35SSlLlLbcbUaVUBdLjMLl6Ll0',
  'SFgA35SSlLl5LlCUQbUeTLl4LlDbPmA3qARU', 'SFgA35SSlLl5LlCvRWOyLvzQSIG',
  'SFgA35SSlLl5LlCUD_vgMAeKUkRUJ9vaZUNg', 'AGIAfMLg3LgSLlCbPcUrjUFwLjZLlTLjH',
  'AGIAfMLg3LgSLjjLgnUQ8U0GLlRLjJbcTAQyAVU', 'LLfLLRLg3Lg7Lg8LlrLgYLjMbPeUJYUFzLjGLjuLjtLbULbKLbk',
  'LLfLLRLg3Lg7Lg8LlrLgYLjMUYWUeVLbKLjKbPwA3OAR7', 'viEvecU-3UXLLjjLgnbxWUJ2UFnO3sAcoA2B',
  'viEvecU-3UXLLjjLgnUQ8U0GLlRLjJbcTAQyAVU', 'LLwLLYLgZLLILghLlkLlcLgELjLLlGLj3LjaLbGbGqUnUU2OLApLAQLAU',
  'LLwLLYLgZLLILghLlkLlcLgELjLLlGLj3LjaLbhLb3UuCU_ZLAgLU_bGNAuRAVk', 'LLGLL8LgGLgSLgxOUHO3jLjULjZbInUJOUmDLbGLj8LbI',
  'LLGLL8LgGLgSLgxOUHO3jLjULjZUQFUD6LjWLjKbI0AuDAVk', 'AqKAqGU2SSylLjjLgnbIDUJ2UFnLj4LbULlf',
  'AqKAqGU2SSylLjjLgnSIYA40UYWUeVAqT', 'AqKAqGU2SSylLjjLgnUDGU5lA9CUQFUD6',
  'AqKAqGU2SSylLjjLgnUDGOmZAmFA9XLjPLjSLbOLj8LALLbWLbeLU2Lbc', 'UdJUhRvkobZ3UPdLgYLgsbcQUnUUmiOuGAc9A2Y',
  'UdJUhRvkobZ3UPdLgYLgsUY3UewLjMLbkbPCAQrARs', 'UaGv0FOlAANnLjjLgnbIDUJ2UFnLj4LjQLjr',
  'UaGv0FOlAANnLjjLgnUQ8U0GLlRLjJbcTAQyAVU', 'UaGv0FOlAANnLjjLgnUDGvLnAeJURMUnXvanUqj',
  'LLLLLHLlmAbhS0qLgYLgsUY3UewLjMLbkbPCAQrARs', 'LLGLL8LgGLgSLgxOUHO3jLgxLjwLjdLlcbIVUdvU2FLbALbcLbm',
  'LLGLL8LgGLgSLgxOUHO3jLgxLjwLjdLlcUQ1UDoLbJLAVbIbA33ARH', 'LLCLL1LLZLggLgpLlrLgYLjMbPeUJYUFzLjGLjHLjp',
  'LLCLL1LLZLggLgpLlrLgYLjMSf4AhbU3tUDMAiw', 'LLCLL1LLZLggLgpLlrLgYLjMURjvgSA_dURWUJTva1UNL',
  'LLtLLKLgxLgmLg3Aq_Ai7LjULjZbInUJOUmDLbGLjcLbG', 'LLtLLKLgxLgmLg3Aq_Ai7LjULjZSfdA45UQ1UDoAa0',
  'LLtLLKLgxLgmLg3Aq_Ai7LjULjZUkCvlFADsURtUnnvrEUqo', 'vbfUvxLgyLL-LgwLlkLgYLjMbPeUJYUFzLjGLbALjV',
  'vbfUvxLgyLL-LgwLlkLgYLjMUYWUeVLbKLjKbPwA3OAR7', 'UrpABpSi4UP3',
  'AP0AvUS5qUDhAEcOXDAjiSJiFfWO3TUDQUzBvV6UfL', 'SIHAuxUYJU0NbfpUlV',
  'LLCLLoLgQLLELgYLlKLgsLlNLjULltLlcLj9Lj4LjRLb-LbTLbzLAY', 'OYfUu9OE_UJBLlu',
  'AGIAfMLg3LgSLjjLgn', 'LLfLLRLg3Lg7Lg8LlrLgYLjM',
  'viEvecU-3UXLLjjLgn', 'LLwLLYLgZLLILghLlkLlcLgELjLLlGLj3LjaLbhLb3',
  'LLGLL8LgGLgSLgxOUHO3jLjULjZ', 'AqKAqGLLWLlL',
  'UdJUhRvkobZ3UPdLgYLgs', 'LLLLLHLlmAbhS0qLgYLgs',
  'LLGLL8LgGLgSLgxOUHO3jLgxLjwLjdLlc', 'vbfUvxLgyLL-LgwLlkLgYLjM',
  'UOOU_lLlzLg3LgmUPOAk0ATcOEPLjdLjW', 'UrpABpSi4UP3UrYU7EAxtAFPLj4Lj4',
  'UrpUapU7zSeevkxbcOAxtAFPLj4Lj4', 'LgtLL1LgwLLELlQLlpLjLLgPLjyLlhLjPLjNLbSLjZLASLAhLbwLAHLbxLACLUeLSNLAyLUpLUyLSZLS2LOl',
  'LLsLLWLgxLgMLgtLlVLlTLlFLjh', 'LgYLL1LgwLLELlP',
  'LgYLLeLgYLggLg1Ll0LltLgILjh', 'LgYLLDLgHLL4Lg8Lg4',
  'LgYLL_LgoLLcLgcLj2LjgLlOLjh', 'LgYLLoLgELLELg8LlKLloLlVLl6LleLjwLjgLbc',
  'LgYLL0LgGLLILg3LlVLjlLlf', 'LgYLLzLgYLLfLg6LlkLloLljLjh',
  'LgYLLoLgELLELg8LlKLloLlVLjLLlXLly', 'LLCLLoLgQLLELgYLlKLg-Ll5LlsLloLbSLjgLbl',
  'LgYLL0LgGLgFLghLl0LltLgsLlrLloLjfLbd', 'LgYLL1LgwLLELgxLg4',
  'LgYLL1LgQLgMLg8LlXLlpLgsLlrLlHLbOLj2LbOLj8Ljs', 'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLblLbOLbSLjRLAMLb6Lb2LbsLbhLAxLUnLAHLUvLSALURLOALUPLSuLO1Lv5LOZLOTLvE',
  'LLWLL_LgoLLELg1Lj9LlTLlm', 'LLXLL3',
  'LLPLL2', 'LLWLL3',
  'LLfLLN', 'LLXLLR',
  'SaZbPSUR9bPCAm_AenFG8UAiSDSA9mUdcU-ubfZSnsO4LvKxUfsLgrO4MUJlAIdSdfUBsLUkLSrUFsOUgALhO6oA7u', 'LLCLLoLgQLLELgYLlKLg-Ll9LloLltLbOLjELjPLjPLAbLb1LbXLAyLbyLAZLUw',
  'LgYLLQLgwLlj', 'v_cO-VvzrScI',
]
_0x2c7a.push(
  'LLCLLoLgQLLELgYLlKLg-LlqLlC', 'LLCLLoLgQLLELgYLlKLg-Ll9LjALlsLj6LjN',
  'LgYLLeLgQLLfLg-LlwLltLlf', 'LgYLLYLg6LgNLgYLlTLg-',
  'LLRLLDLgQLgmLgxLgYLljLj2LlsLlXLblLbOLbSLjRLbSLbxLb1LbELbPLAXLURLSLLAc',
  'LLRLLDLgQLgmLgxLgYLljLj2LjLLlXLblLjOLbLLjZLbSLbRLbtLbELbZLAZLURLSg',
  'UzPUJdU80U_cATsO-0FGB', 'LgYLLeLgPLgNLg3LlpLloLlVLlQLlsLj6Lj9LbSLjZLASLAh',
  'SaRUvRLlNLgeFGX', 'FILv_eUc9SvnU_6FGB'
)
var _0x8d40 = {}
var _g = function(i) {
  if (_0x8d40[i] === undefined) _0x8d40[i] = _0x4e8f(_0x4e11(_0x2c7a[i]))
  return _0x8d40[i]
}

// 安全日志封装：移动版引擎宿主 API 极少，console 可能不存在，
// 直接使用 console.log 在初始化/请求阶段抛错会导致脚本初始化失败或请求异常
var _0x6b0f = function() {
  try {
    if (typeof console !== 'undefined' && console.log) console.log.apply(console, arguments)
  } catch (e) {}
}
var _0x6b0e = function() {
  try {
    if (typeof console !== 'undefined' && console.error) console.error.apply(console, arguments)
  } catch (e) {}
}

const _0x6a02 = (url, options) => {
  let abortFn = null
  const p = new Promise((resolve, reject) => {
    try {
      const opts = options || {}
      // 默认超时：竞速超时或调用方超时后，底层请求会在限期内自动终止，避免悬挂连接
      if (!opts.timeout) opts.timeout = 5000
      abortFn = request(url, opts, (err, resp) => {
        if (err) return reject(err)
        resolve(resp.body)
      })
    } catch (e) {
      reject(e)
    }
  })
  // 暴露中止能力，供竞速超时时取消底层请求
  p.abort = () => { try { if (typeof abortFn === 'function') abortFn() } catch (e) {} }
  return p
}

// 带响应头的请求封装：部分接口（如咪咕 listenSong）通过 302 返回真实直链，
// 需读取 Location 头才能拿到可播放地址
const _0x6a01 = (url, options) => {
  let abortFn = null
  const p = new Promise((resolve, reject) => {
    try {
      const opts = options || {}
      if (!opts.timeout) opts.timeout = 5000
      abortFn = request(url, opts, (err, resp) => {
        if (err) return reject(err)
        resolve({
          body: resp && resp.body,
          headers: (resp && resp.headers) || {},
          statusCode: resp && resp.statusCode,
        })
      })
    } catch (e) {
      reject(e)
    }
  })
  p.abort = () => { try { if (typeof abortFn === 'function') abortFn() } catch (e) {} }
  return p
}

// 带超时的请求封装，避免慢速API阻塞并发竞速
// 超时优先中止底层 HTTP 请求（若封装链暴露了 abort），减少悬挂连接与无效上报
const _0x6a03 = function(promise, ms) {
  var timer = null
  var timeout = new Promise(function(_, reject) {
    timer = setTimeout(function() {
      try {
        if (promise && typeof promise.abort === 'function') promise.abort()
      } catch (e) {}
      reject(new Error(_g(69) + ms + 'ms)'))
    }, ms)
  })
  return Promise.race([promise, timeout]).then(function(v) {
    clearTimeout(timer)
    return v
  }, function(e) {
    clearTimeout(timer)
    throw e
  })
}

const _0x6a04 = function(url) {
  if (!url || typeof url !== 'string') return false
  if (url.indexOf('http://') !== 0 && url.indexOf('https://') !== 0) return false
  if (url.indexOf('panspace.kuwo.cn') !== -1) return false
  // 加密母带/全景声容器（QQ A000/AI000/Q000 系，实为加密 ogg/mp4，下载后无法播放）
  if (/(?:^|\/)(?:AI000|A000|Q000|Q001)[0-9A-Za-z]{6,}\.(?:flac|m4a|mp3|mp4)(?:$|\?)/i.test(url)) return false
  return true
}

// 媒体直链 https 升级：仅对已验证支持 https 的 CDN 生效，其余保持原样
const _0x6a09 = function(url) {
  if (typeof url !== 'string' || url.indexOf('http://') !== 0) return url
  var m = /^http:\/\/([^\/?#]+)/.exec(url)
  if (!m) return url
  var host = m[1].toLowerCase().replace(/:\d+$/, '')
  if (/^(?:car-[a-z0-9-]+\.kuwo\.cn|(?:ws|dl)\.stream\.qqmusic\.qq\.com)$/.test(host)) return 'https://' + url.slice(7)
  return url
}

// 统计上报：异步发送调用数据到控制面板，不阻塞主流程
// 使用随机生成的用户ID区分用户，代替IP识别
var _cachedClientIp = ''
var _userId = ''
var _clientType = ''

// 检测客户端类型（轻量 UA 嗅探，兼容无 navigator 的环境）
var _0x6b07 = function() {
  try {
    var ua = (globalThis && globalThis.navigator && globalThis.navigator.userAgent) || ''
    if (/android/i.test(ua)) _clientType = 'Android'
    else if (/iphone|ipad|ios/i.test(ua)) _clientType = 'iOS'
    else if (/windows/i.test(ua)) _clientType = 'Windows'
    else if (/macintosh|mac os/i.test(ua)) _clientType = 'macOS'
    else if (/linux/i.test(ua)) _clientType = 'Linux'
  } catch(e) {}
  // 移动版无 navigator：用洛雪宿主环境标识兜底
  if (!_clientType) {
    try {
      var env = (globalThis && globalThis.__LXCF && globalThis.__LXCF.env) || ''
      if (env === 'mobile') _clientType = 'LX-Mobile'
      else if (env === 'desktop') _clientType = 'LX-Desktop'
    } catch(e) {}
  }
}

// 设备特征：与后台 IP/UA 共同确定稳定用户ID（移动版仅能取到 env 与时区）
var _deviceFp = ''
var _0x6b12 = function() {
  var parts = []
  try {
    if (globalThis && globalThis.__LXCF && globalThis.__LXCF.env) parts.push('env:' + globalThis.__LXCF.env)
  } catch(e) {}
  try {
    var nav = (globalThis && globalThis.navigator) || null
    if (nav) {
      if (nav.userAgent) parts.push('ua:' + nav.userAgent)
      if (nav.language) parts.push('lang:' + nav.language)
      if (nav.platform) parts.push('plat:' + nav.platform)
      if (nav.hardwareConcurrency) parts.push('cores:' + nav.hardwareConcurrency)
      if (nav.deviceMemory) parts.push('mem:' + nav.deviceMemory)
    }
  } catch(e) {}
  try {
    var scr = (globalThis && globalThis.screen) || null
    if (scr) parts.push('scr:' + scr.width + 'x' + scr.height + 'x' + (scr.colorDepth || 0))
  } catch(e) {}
  try {
    if (globalThis && typeof globalThis.devicePixelRatio === 'number') parts.push('dpr:' + globalThis.devicePixelRatio)
  } catch(e) {}
  try { parts.push('tz:' + new Date().getTimezoneOffset()) } catch(e) {}
  _deviceFp = parts.join('|')
}

var _0x6b06 = function() {
  // 生成随机用户ID（格式: U + 12位随机十六进制）
  var chars = '0123456789abcdef'
  var id = 'U'
  for (var i = 0; i < 12; i++) {
    id += chars[Math.floor(Math.random() * 16)]
  }
  _userId = id
}

var _clientIpPromise = null
// 公网 IP 获取：多服务商顺序回退，结果复用同一 Promise（失败返回空串，不抛错）
var _0x6b08 = function() {
  // v1.6.2-lite：面板通道已停用，公网 IP 探测随之关闭 —— 启动期不再请求 ipinfo/ipify/ip-api 类服务
  return Promise.resolve('')
  if (_clientIpPromise) return _clientIpPromise
  _clientIpPromise = new Promise(function(resolve) {
    var urls = [_g(97), _g(112), _g(113)]
    var i = 0
    var next = function() {
      if (_cachedClientIp) { resolve(_cachedClientIp); return }
      if (i >= urls.length) { resolve(''); return }
      var u = urls[i++]
      _0x6a02(u, { method: 'GET', timeout: 3000 }).then(function(body) {
        var ip = body && (body.ip || body.query)
        if (ip) {
          _cachedClientIp = String(ip)
          resolve(_cachedClientIp)
          return
        }
        next()
      }).catch(function() { next() })
    }
    next()
  })
  return _clientIpPromise
}

// 使用者IP上报：等待公网 IP 获取完成后再发送，后台以服务端观测 IP 优先
var _0x6b15 = function() {
  if (!PANEL_REPORT_URL) return
  var post = function() {
    try {
      var body = _g(108) + _g(88) + encodeURIComponent(_userId || '')
        + _g(89) + encodeURIComponent(_clientType)
      if (_cachedClientIp) body += _g(92) + encodeURIComponent(_cachedClientIp)
      if (_deviceFp) body += _g(106) + encodeURIComponent(_deviceFp)
      body += _g(115) + encodeURIComponent(SCRIPT_VERSION)
      _0x6a01(PANEL_REPORT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body
      }).then(function(resp) {
        _0x6b13(resp && resp.statusCode, resp && resp.body)
      }).catch(function() {})
    } catch(e) {}
  }
  try {
    _0x6b08().then(post, post)
  } catch(e) {
    post()
  }
}

// 更新弹窗投递结果回传：成功但无弹窗=客户端「允许更新弹窗」开关关闭；失败=客户端拒绝（附原因）
var _0x6b16 = function(status, msg) {
  if (!PANEL_REPORT_URL) return
  try {
    var body = _g(109) + _g(110) + status
    if (msg) body += _g(111) + encodeURIComponent(String(msg).substring(0, 200))
    if (_userId) body += _g(88) + encodeURIComponent(_userId)
    if (_clientType) body += _g(89) + encodeURIComponent(_clientType)
    if (_cachedClientIp) body += _g(92) + encodeURIComponent(_cachedClientIp)
    if (_deviceFp) body += _g(106) + encodeURIComponent(_deviceFp)
    _0x6a01(PANEL_REPORT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function(resp) {
      _0x6b13(resp && resp.statusCode, resp && resp.body)
    }).catch(function() {})
  } catch(e) {}
}

// 面板回包统一处理：采纳后台发放的用户ID；命中黑名单或频率限制时本地停用
var _0x6b13 = function(statusCode, respBody) {
  var body = respBody
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch(e) { body = null }
  }
  if (body && typeof body === 'object') {
    if (body.user_id) _userId = String(body.user_id)
    if (body.userId) _userId = String(body.userId)
    if (body.blacklisted === true) _scriptDisabled = true
  }
  if (statusCode === 403 || statusCode === 429) _scriptDisabled = true
}

// 接口失败熔断：连续失败 3 次后 5 分钟内跳过该接口，成功一次清零
var _sourceHealth = {}
var SOURCE_FAIL_LIMIT = 3
var SOURCE_COOLDOWN = 300000
var _0x6b1a = function(name) {
  var st = _sourceHealth[name]
  return !!(st && st.until > Date.now())
}
var _0x6b1b = function(name, ok) {
  if (ok) {
    delete _sourceHealth[name]
    return
  }
  var st = _sourceHealth[name] || { fails: 0, until: 0 }
  st.fails++
  if (st.fails >= SOURCE_FAIL_LIMIT) {
    st.fails = 0
    st.until = Date.now() + SOURCE_COOLDOWN
  }
  _sourceHealth[name] = st
}

// 用户ID兜底：弹窗不可用时，在最终失败提示中携带用户ID与脚本版本
var _pushUserIdOn = false
var _0x6b19 = function(text) {
  var s = String(text || '')
  if (!_pushUserIdOn || !_userId) return s
  return s + '\n' + _g(116) + _userId + _g(117) + SCRIPT_VERSION + '）'
}

var _0x6b04 = function(platform, apiName, success, responseTime, quality) {
  _0x6b1b(apiName, !!success)
  if (!PANEL_REPORT_URL) return
  try {
    var q = String(quality || '')
    var body = _g(84) + encodeURIComponent(platform)
      + _g(85) + encodeURIComponent(apiName)
      + _g(86) + (success ? 1 : 0)
      + _g(87) + encodeURIComponent(String(responseTime))
      + _g(88) + encodeURIComponent(_userId)
      + _g(89) + encodeURIComponent(_clientType)
      + _g(90)
    if (q !== '') body += _g(91) + encodeURIComponent(q)
    if (_cachedClientIp) body += _g(92) + encodeURIComponent(_cachedClientIp)
    if (_deviceFp) body += _g(106) + encodeURIComponent(_deviceFp)
    _0x6a01(PANEL_REPORT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function(resp) {
      _0x6b13(resp && resp.statusCode, resp && resp.body)
    }).catch(function() {})
  } catch(e) {}
}

// 失效播放聚合上报：整首歌曲所有接口均失败时触发一次，按 request_id 去重合并
var _0x6b05 = function(platform, quality, candidates) {
  if (!PANEL_REPORT_URL) return
  try {
    var _0x6b10 = []
    for (var i = 0; i < candidates.length; i++) _0x6b10.push(candidates[i].name)
    var reqId = 'R' + Math.random().toString(16).substring(2, 10) + Date.now().toString(16)
    var body = _g(93)
      + _g(94) + encodeURIComponent(reqId)
      + '&platform=' + encodeURIComponent(platform)
      + _g(88) + encodeURIComponent(_userId)
      + _g(91) + encodeURIComponent(String(quality || ''))
      + _g(95) + encodeURIComponent(JSON.stringify(_0x6b10))
      + _g(96) + candidates.length
    if (_cachedClientIp) body += _g(92) + encodeURIComponent(_cachedClientIp)
    if (_deviceFp) body += _g(106) + encodeURIComponent(_deviceFp)
    _0x6a01(PANEL_REPORT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function(resp) {
      _0x6b13(resp && resp.statusCode, resp && resp.body)
    }).catch(function() {})
  } catch(e) {}
}

const _0x6a05 = function(musicInfo) {
  return musicInfo.hash || musicInfo.songmid || musicInfo.songId || musicInfo.id || musicInfo.rid || musicInfo.musicId || musicInfo.copyrightId || musicInfo.songid
}

const _0x6a06 = function(platform, musicInfo) {
  if (platform === _g(99)) return musicInfo.hash || musicInfo.songmid || musicInfo.id || musicInfo.rid || musicInfo.mid
  if (platform === _g(100)) return musicInfo.songmid || musicInfo.strMediaMid || musicInfo.mediaId || musicInfo.id
  if (platform === _g(101)) return musicInfo.copyrightId || musicInfo.songId || musicInfo.id || musicInfo.songmid
  return musicInfo.songmid || musicInfo.id || musicInfo.songId || musicInfo.rid || musicInfo.hash
}

const _0x6a07 = function(quality) {
  var q = String(quality || '128k').toLowerCase()
  if (q === 'jymaster' || q === 'jyeffect' || q === 'sky' || q === 'dolby' || q === 'atmos' || q === 'atmos_plus' || q === 'master') return 'lossless'
  if (q === 'flac' || q === 'flac24bit' || q === 'hires') return 'lossless'
  if (q === '320k' || q === '192k') return 'exhigh'
  return 'standard'
}

const _0x6a08 = function(musicInfo) {
  var name = musicInfo.name || musicInfo.songName || ''
  var singer = musicInfo.singer || musicInfo.artist || ''
  if (name && singer) return name + ' ' + singer
  return name
}

// ========== API 源获取函数 ==========

// 念心SVIP - kw (从混淆代码提取的真实URL)
var _0x6d01 = {
  [_g(103)]: _dec('nianxin_kw') + '?id={id}&level={level}&type=mp3',
}
// 302 中转解析：念心 kw/tx/kg 返回 *.php 接口地址，直接交给播放器会导致
// 下载扩展名错误（.php 被存成 .mp3），文件打不开；探测 Location 取真实音频直链
// Range 仅取 1 字节：若宿主自动跟随跳转，最多传输 1 字节，避免整首拉入内存
const _0x6a0a = function(url) {
  return _0x6a01(url, {
    method: 'GET',
    headers: { 'User-Agent': 'Mozilla/5.0', 'Range': 'bytes=0-0' },
    timeout: 3000,
  }).then(function(resp) {
    var h = (resp && resp.headers) || {}
    var loc = h.location || h.Location
    if (loc && _0x6a04(loc)) return loc
    // 少数客户端会自动跟随跳转（读不到 Location）：回退接口地址，保证可播放
    return url
  }).catch(function() {
    return url
  })
}

const _0x6c02 = function(source, musicInfo, quality) {
  var songId = _0x6a06(source, musicInfo)
  if (!songId) return Promise.reject(new Error(_g(19)))
  var template = _0x6d01[source]
  if (!template) return Promise.reject(new Error(_g(20)))
  var level = _0x6a07(quality)
  var url = template.replace('{id}', encodeURIComponent(String(songId))).replace('{level}', encodeURIComponent(level))
  return _0x6a0a(url)
}

// 念心TX接口 - tx (返回302直链)
var NIANXIN_TX_URL = _dec('nianxin_tx')
var _0x6c03 = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(21)))
  var songId = _0x6a06('tx', musicInfo)
  if (!songId) return Promise.reject(new Error(_g(22)))
  var level = _0x6a07(quality)
  // 该接口通过302重定向返回音频直链，解析 Location 后返回真实音频地址
  return _0x6a0a(NIANXIN_TX_URL + '?id=' + encodeURIComponent(String(songId)) + '&level=' + level + '&type=mp3')
}

// 念心KG接口 - kg (返回302直链)
var NIANXIN_KG_URL = _dec('nianxin_kg')
var _0x6c06 = function(source, musicInfo, quality) {
  if (source !== _g(99)) return Promise.reject(new Error(_g(23)))
  var songId = _0x6a06('kg', musicInfo)
  if (!songId) return Promise.reject(new Error(_g(24)))
  var level = _0x6a07(quality)
  return _0x6a0a(NIANXIN_KG_URL + '?id=' + encodeURIComponent(String(songId)) + '&level=' + level + '&type=mp3')
}

// gdstudio - 多平台支持 (wy/tx/kg/kw/mg)
var GDSTUDIO_SOURCE_MAP = { 'wy': 'netease', 'tx': 'qq', 'kg': 'kugou', 'kw': 'kuwo', 'mg': 'migu' }
const _0x6c0b = function(source, musicInfo, quality) {
  var gdSource = GDSTUDIO_SOURCE_MAP[source]
  if (!gdSource) return Promise.reject(new Error(_g(25)))
  var songId = source === _g(102) ? _0x6a05(musicInfo) : _0x6a06(source, musicInfo)
  if (!songId) return Promise.reject(new Error(_g(26)))
  var brMap = { '128k': '128', '192k': '320', '320k': '320', 'flac': '740', 'hires': '999', 'flac24bit': '999', 'jyeffect': '999', 'sky': '999', 'jymaster': '999', 'dolby': '999', 'atmos': '999', 'atmos_plus': '999', 'master': '999' }
  var br = brMap[quality] || '320'
  return _0x6a02(_dec('gdstudio') + '?types=url&source=' + gdSource + '&id=' + encodeURIComponent(String(songId)) + '&br=' + br, {
    method: 'GET',
  }).then(function(body) {
    if (body && body.url && _0x6a04(body.url)) return body.url
    throw new Error(_g(27))
  })
}

// QQ音乐直连vkey - tx (直接调用QQ音乐官方vkey接口，响应最快~0.13s)
// 支持dolby全景声音质
var QQ_VKEY_URL = _dec('qq_vkey')
var QQ_CDN_URL = _dec('qq_cdn')
var QQ_VKEY_GUID = '10000'

var _qqVkeyRequest = function(filename, songmid) {
  var payload = {
    comm: { ct: 19, cv: 0, guid: QQ_VKEY_GUID, tmeAppID: 'qqmusic', qq: '0' },
    hot: {
      method: 'CgiGetHotVkey',
      module: 'music.vkey.GetEVkey',
      param: { filename: [filename], songmid: [String(songmid)] }
    }
  }
  return _0x6a02(QQ_VKEY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).then(function(body) {
    if (body && body.code === 0 && body.hot && body.hot.code === 0 &&
        body.hot.data && body.hot.data.urls && body.hot.data.urls.length > 0) {
      var purl = body.hot.data.urls[0].purl
      if (purl) {
        var fullUrl = QQ_CDN_URL + purl
        if (_0x6a04(fullUrl)) return fullUrl
      }
    }
    return null
  })
}

var _0x6c0c = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(28)))
  var songmid = musicInfo.songmid || musicInfo.strMediaMid || musicInfo.id || ''
  var mediaMid = musicInfo.strMediaMid || songmid
  if (!songmid) return Promise.reject(new Error(_g(29)))
  // 音质格式映射，按优先级尝试
  // QQ音乐CDN前缀: C400=128k, M800=320k, F000=FLAC, D000=HiRes
  // A000/AI000(臻品母带)、Q000(全景声) 为加密容器，下载后无法播放，已剔除
  var formatMap = {
    '128k': [{ prefix: 'C400', ext: 'm4a' }],
    '192k': [{ prefix: 'M800', ext: 'mp3' }, { prefix: 'C400', ext: 'm4a' }],
    '320k': [{ prefix: 'M800', ext: 'mp3' }, { prefix: 'C400', ext: 'm4a' }],
    'flac': [{ prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'flac24bit': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'hires': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'dolby': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'atmos': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'atmos_plus': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'jyeffect': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'sky': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'jymaster': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }],
    'master': [{ prefix: 'D000', ext: 'flac' }, { prefix: 'F000', ext: 'flac' }, { prefix: 'M800', ext: 'mp3' }]
  }
  var formats = formatMap[quality] || formatMap['320k']
  // 依次尝试不同格式，第一个成功即返回
  var tryFormat = function(index) {
    if (index >= formats.length) {
      return Promise.reject(new Error(_g(30)))
    }
    var fmt = formats[index]
    var filename = fmt.prefix + mediaMid + '.' + fmt.ext
    return _qqVkeyRequest(filename, songmid).then(function(url) {
      if (url) return url
      return tryFormat(index + 1)
    })
  }
  return tryFormat(0)
}

// 玉宁熙tx主接口 - tx (带APIKEY)
var YNX_TX_URL = _dec('ynx_tx')
var YNX_TX2_URL = _dec('ynx_tx2')
var YNX_APIKEY = _dec('ynx_apikey_a') + _dec('ynx_apikey_b')

// 校验玉宁熙返回的URL是否匹配请求的音质，避免音质降级
var _checkYnxQuality = function(quality, url) {
  if (!url) return false
  var q = String(quality || '128k').toLowerCase()
  // 128k 不降级检查
  if (q === '128k') return true
  // 320k 不应返回 C400（128k m4a）
  if (q === '320k' || q === '192k') {
    return url.indexOf('C400') === -1
  }
  // 无损/全景声应包含 flac 或高品质标识，避免 C400
  if (q === 'flac' || q === 'flac24bit' || q === 'hires' || q === 'dolby' || q === 'atmos' || q === 'atmos_plus' || q === 'jyeffect' || q === 'sky' || q === 'jymaster' || q === 'master') {
    return url.indexOf('C400') === -1
  }
  return true
}

var _0x6c01 = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(31)))
  var songmid = _0x6a06('tx', musicInfo)
  if (!songmid) return Promise.reject(new Error(_g(32)))
  // 音质映射为中文type参数
  // 臻品母带=master, 臻品全景声=atmos/dolby, SQ无损=flac, HQ高品质=320k, 低品质=128k
  var typeMap = { '128k': '低品质', '192k': 'HQ高品质', '320k': 'HQ高品质', 'flac': 'SQ无损', 'hires': 'SQ无损', 'flac24bit': '臻品全景声', 'dolby': '臻品全景声', 'atmos': '臻品全景声', 'atmos_plus': '臻品全景声', 'jyeffect': '臻品全景声', 'sky': '臻品全景声', 'jymaster': '臻品母带', 'master': '臻品母带' }
  var type = encodeURIComponent(typeMap[quality] || 'HQ高品质')
  // 主接口地址由资源表解码获得
  return _0x6a02(YNX_TX_URL + '?type=' + type + '&mid=' + encodeURIComponent(String(songmid)) + '&apikey=' + YNX_APIKEY, {
    method: 'GET',
  }).then(function(body) {
    if (body && body.code === 0 && body.data && body.data.music) {
      var musicUrl = body.data.music
      if (_0x6a04(musicUrl)) {
        if (_checkYnxQuality(quality, musicUrl)) return musicUrl
        throw new Error(_g(33))
      }
    }
    // 主接口失败，尝试次接口
    return _0x6a02(YNX_TX2_URL + '?mid=' + encodeURIComponent(String(songmid)), {
      method: 'GET',
    }).then(function(body2) {
      if (body2) {
        // 按音质依次尝试字段
        var fields = ['song_play_url_hq', 'song_play_url_standard', 'song_play_url']
        if (quality === 'flac' || quality === 'flac24bit') {
          fields = ['song_play_url_pq', 'song_play_url_sq', 'song_play_url_hq', 'song_play_url_standard', 'song_play_url']
        } else if (quality === '128k') {
          fields = ['song_play_url_standard', 'song_play_url', 'song_play_url_fq']
        }
        for (var i = 0; i < fields.length; i++) {
          var url = body2[fields[i]]
          if (url && _0x6a04(url)) {
            if (_checkYnxQuality(quality, url)) return url
          }
        }
      }
      throw new Error(_g(34))
    })
  })
}

// 念心wy接口 - wy
var NIANXIN_WY_URL = _dec('nianxin_wy')

var _0x6c08 = function(source, musicInfo, quality) {
  if (source !== _g(102)) return Promise.reject(new Error(_g(35)))
  var songId = musicInfo.songId || musicInfo.musicId || musicInfo.id || ''
  if (!songId) return Promise.reject(new Error(_g(36)))
  var levelMap = { '128k': 'standard', '192k': 'exhigh', '320k': 'exhigh', 'flac': 'lossless', 'hires': 'hires', 'flac24bit': 'hires', 'jyeffect': 'jyeffect', 'sky': 'sky', 'jymaster': 'jymaster', 'dolby': 'dolby', 'atmos': 'dolby', 'atmos_plus': 'dolby', 'master': 'jymaster' }
  var level = levelMap[quality] || 'exhigh'
  return _0x6a02(NIANXIN_WY_URL + '?id=' + encodeURIComponent(String(songId)) + '&level=' + level, {
    method: 'GET',
  }).then(function(body) {
    if (body && body.code === 200 && body.url && _0x6a04(body.url)) return body.url.trim()
    throw new Error(_g(70) + (body && body.msg ? body.msg : '未返回有效链接'))
  })
}

// wwwweb - wy/kw (POST JSON，返回真实直链)
var WWWWEB_URL = _dec('wwwweb')
var _0x6c0a = function(source, musicInfo, quality) {
  if (source !== _g(102) && source !== _g(103)) return Promise.reject(new Error(_g(37)))
  var songId = _0x6a06(source, musicInfo)
  if (!songId) return Promise.reject(new Error(_g(38)))
  return _0x6a02(WWWWEB_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-request/2.9.0' },
    body: JSON.stringify({ source: source, musicId: String(songId), quality: quality || '320k' }),
    timeout: 6000,
  }).then(function(body) {
    if (body && body.code === 200 && body.url && _0x6a04(body.url)) return body.url
    throw new Error(_g(71) + (body && body.message ? body.message : '未返回有效链接'))
  })
}

// ========== vkeys 腾讯直链 - tx ==========
// GET /music/tencent/song/link?mid=<songmid> 直接返回腾讯官方可播放直链（多为FLAC）
var VKEYS_TX_URL = _dec('vkeys_tx')
var _0x6c04 = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(43)))
  var songId = _0x6a06('tx', musicInfo)
  if (!songId) return Promise.reject(new Error(_g(44)))
  return _0x6a02(VKEYS_TX_URL + '?mid=' + encodeURIComponent(String(songId)), {
    method: 'GET',
    timeout: 6000,
  }).then(function(body) {
    var u = body && body.data && (body.data.url || body.data.link)
    if (u && _0x6a04(u)) return u
    if (body && body.url && _0x6a04(body.url)) return body.url
    throw new Error(_g(74) + (body && body.message ? body.message : '未返回有效链接'))
  })
}

// ========== 咪咕搜索播放 - mg ==========
// 音乐软件传入的咪咕ID多为copyrightId，需先经搜索接口换取18位contentId，
// 再调用 listenSong.do（该接口302重定向到咪咕官方音频直链，免费曲目可用）
var MIGU_SEARCH_URL = _dec('migu_search')
var MIGU_LISTEN_URL = _dec('migu_listen')

var _isContentId = function(id) {
  return /^\d{18}$/.test(String(id || ''))
}

var _0x6c0d = function(source, musicInfo, quality) {
  if (source !== _g(101)) return Promise.reject(new Error(_g(45)))
  var toneMap = { '128k': 'PQ', '192k': 'HQ', '320k': 'HQ', 'flac': 'SQ', 'hires': 'SQ', 'flac24bit': 'ZQ', 'atmos': 'ZQ', 'atmos_plus': 'ZQ', 'master': 'ZQ' }
  var toneFlag = toneMap[quality] || 'HQ'
  var rawId = _0x6a06('mg', musicInfo)

  var buildListen = function(contentId, copyrightId) {
    var u = MIGU_LISTEN_URL + '?toneFlag=' + toneFlag + '&contentId=' + encodeURIComponent(String(contentId))
    if (copyrightId) u += '&copyrightId=' + encodeURIComponent(String(copyrightId))
    return u + '&netType=01&resourceType=2&formatType=' + toneFlag + '&channel=014000D'
  }

  // 调用 listenSong.do：免费曲目返回 302 直链（读取 Location），VIP 曲目返回 JSON 提示
  var resolveListen = function(contentId, copyrightId) {
    var listenUrl = buildListen(contentId, copyrightId)
    return _0x6a01(listenUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36',
        'Referer': _dec('migu_referer_app'),
      },
      timeout: 6000,
    }).then(function(resp) {
      var h = resp.headers || {}
      var loc = h.location || h.Location
      if (loc && _0x6a04(loc)) return loc
      var body = resp.body
      if (body && body.data && body.data.url && _0x6a04(body.data.url)) return body.data.url
      if (body && body.url && _0x6a04(body.url)) return body.url
      // JSON 响应说明无试听地址（多为 VIP 曲目）；否则视为已重定向到音频，直接返回接口地址
      if (body && typeof body === 'object' && (body.info || body.msg || body.code)) {
        throw new Error(_g(75) + (body.info || body.msg || '无试听地址'))
      }
      return listenUrl
    })
  }

  // 同时拿到18位contentId与独立copyrightId时可直接解析；否则走搜索补齐参数
  var rawCrid = musicInfo.copyrightId ? String(musicInfo.copyrightId) : ''
  if (_isContentId(rawId) && rawCrid && !_isContentId(rawCrid)) {
    return resolveListen(rawId, rawCrid)
  }

  var keyword = _0x6a08(musicInfo)
  if (!keyword) return Promise.reject(new Error(_g(46)))
  return _0x6a02(MIGU_SEARCH_URL + '?keyword=' + encodeURIComponent(keyword) + '&pageNo=1&pageSize=5', {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36',
      'Referer': _dec('migu_referer'),
    },
    timeout: 6000,
  }).then(function(body) {
    var list = body && body.data
    if (!list || !list.length) throw new Error(_g(47))
    // 优先匹配同名同歌手，其次同名，最后取第一条
    var picked = null
    var wantName = String(musicInfo.name || musicInfo.songName || '')
    var wantSinger = String(musicInfo.singer || musicInfo.artist || '')
    for (var i = 0; i < list.length; i++) {
      var sameName = !wantName || String(list[i].songName || '') === wantName
      var sameSinger = !wantSinger || String(list[i].singer || '').indexOf(wantSinger) !== -1
      if (sameName && sameSinger) { picked = list[i]; break }
      if (!picked && sameName) picked = list[i]
    }
    if (!picked) picked = list[0]
    var contentId = picked.contentId || picked.songId || ''
    if (!contentId) throw new Error(_g(48))
    return resolveListen(contentId, picked.copyrightId || '')
  })
}

// ========== 收集の聚合接口 (tx) ==========
var SHOUJI_TX_URL = _dec('shouji_tx_a') + _dec('shouji_tx_b') + _dec('shouji_tx_c')

var _0x6c0f = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(51)))
  var songmid = _0x6a06('tx', musicInfo) || _0x6a05(musicInfo)
  if (!songmid) return Promise.reject(new Error(_g(52)))
  return _0x6a02(SHOUJI_TX_URL + '&mid=' + encodeURIComponent(String(songmid)), {
    method: 'GET',
    timeout: 5000,
  }).then(function(body) {
    var u = body && (body.url || (body.data && body.data.url)) || ''
    if (_0x6a04(u)) return u
    throw new Error(_g(53))
  })
}
// ========== v2.2.0 新增可用源 ==========

// vkeys腾讯v2 - tx (mid + quality 参数)
var VKEYS_V2_URL = _dec('vkeys_tx_v2')

var _0x6c05 = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(55)))
  var songmid = _0x6a06('tx', musicInfo)
  if (!songmid) return Promise.reject(new Error(_g(56)))
  var qMap = { '128k': '6', '192k': '7', '320k': '8', 'flac': '10', 'flac24bit': '11', 'hires': '11', 'jyeffect': '11', 'sky': '11', 'dolby': '11', 'atmos': '11', 'atmos_plus': '11', 'jymaster': '11', 'master': '11' }
  var qc = qMap[quality] || '8'
  return _0x6a02(VKEYS_V2_URL + '?mid=' + encodeURIComponent(String(songmid)) + _g(91) + qc, {
    method: 'GET',
    timeout: 6000,
  }).then(function(body) {
    var u = body && body.data && (body.data.url || body.data.link)
    if (u && _0x6a04(u)) return u
    throw new Error(_g(78) + ((body && (body.message || body.msg)) || '未返回有效链接'))
  })
}

// aa.cab - tx 搜索式取链 (msg + n + type 参数)
var AACAB_TX_URL = _dec('aa_cab_tx')

var _0x6c11 = function(source, musicInfo, quality) {
  if (source !== _g(100)) return Promise.reject(new Error(_g(57)))
  var keyword = _0x6a08(musicInfo)
  if (!keyword) return Promise.reject(new Error(_g(58)))
  // type: 0=M500(128k) 1=M800(320k) 4=F000(FLAC) 5=AI000(加密母带，不可播放)
  // 母带/全景声类一律取 4（真 FLAC），不请求加密容器
  var tMap = { '128k': '0', '192k': '1', '320k': '1', 'flac': '4', 'flac24bit': '4', 'hires': '4', 'jyeffect': '4', 'sky': '4', 'dolby': '4', 'atmos': '4', 'atmos_plus': '4', 'jymaster': '4', 'master': '4' }
  var t = tMap[quality] || '1'
  return _0x6a02(AACAB_TX_URL + '?msg=' + encodeURIComponent(keyword) + '&n=1&type=' + t, {
    method: 'GET',
    timeout: 6000,
  }).then(function(body) {
    if (body) {
      var u = (body.data && (body.data.music || body.data.url)) || body.playUrl || body.url
      if (u && _0x6a04(u)) return u
    }
    throw new Error(_g(59))
  })
}

// oiapi咪咕 - mg 搜索式取链 (msg + br + n 参数)
var OIAPI_MIGU_URL = _dec('oiapi_migu')

var _0x6c12 = function(source, musicInfo, quality) {
  if (source !== _g(101)) return Promise.reject(new Error(_g(60)))
  var keyword = _0x6a08(musicInfo)
  if (!keyword) return Promise.reject(new Error(_g(61)))
  var brMap = { '128k': 'LQ', '192k': 'HQ', '320k': 'HQ', 'flac': 'SQ', 'flac24bit': 'SQ', 'hires': 'SQ', 'jyeffect': 'SQ', 'sky': 'SQ', 'dolby': 'SQ', 'atmos': 'SQ', 'atmos_plus': 'SQ', 'jymaster': 'SQ', 'master': 'SQ' }
  var br = brMap[quality] || 'HQ'
  return _0x6a02(OIAPI_MIGU_URL + '?msg=' + encodeURIComponent(keyword) + '&br=' + br + '&n=1', {
    method: 'GET',
    timeout: 6000,
  }).then(function(body) {
    var u = body && ((body.data && body.data.url) || body.url)
    if (u && _0x6a04(u)) return u
    throw new Error(_g(62))
  })
}

// 酷我官方mobi - kw (官方接口，响应最快~0.1s)
var _0x6d02 = _dec('kw_mobi')

var _0x6c13 = function(source, musicInfo, quality) {
  if (source !== _g(103)) return Promise.reject(new Error(_g(63)))
  var rid = _0x6a06('kw', musicInfo)
  if (!rid) return Promise.reject(new Error(_g(64)))
  // 该接口 br=flac 返回 48k AAC；无损档必须用 2000kflac（真 FLAC）
  var q = String(quality || '128k').toLowerCase()
  var lossless = q !== '128k' && q !== '192k' && q !== '320k'
  var br = q === '128k' ? '128kmp3' : (lossless ? '2000kflac' : '320kmp3')
  return _0x6a02(_0x6d02 + '?f=web&user=0&source=kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=' + encodeURIComponent(String(rid)) + '&br=' + br, {
    method: 'GET',
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36' },
    timeout: 5000,
  }).then(function(body) {
    var data = body && body.data
    var u = data && data.url
    if (!u || !_0x6a04(u)) throw new Error(_g(79) + ((body && (body.msg || body.message)) || '获取失败'))
    // 校验实际返回格式，避免请求无损却拿到低码率 AAC
    var fmt = String(data.format || '').toLowerCase()
    var rate = Number(data.bitrate || 0)
    if (lossless) {
      if (fmt !== 'flac' && !(rate >= 1000)) throw new Error(_g(79) + _g(107))
    } else if (q === '320k' || q === '192k') {
      if (fmt !== 'flac' && !(rate >= 320)) throw new Error(_g(79) + _g(107))
    }
    return u
  })
}

// ========== API 源列表 ==========
// txTier: TX平台专用分层竞速优先级，1=优先层（真实音质、响应快），2=备用层
const _0x6b00 = [
  // 公网源
  { name: _g(0),       fetch: _0x6c01,       sources: [_g(100)], txTier: 2 },
  { name: _g(1),     fetch: _0x6c02,     sources: [_g(103)] },
  { name: _g(2),       fetch: _0x6c03,   sources: [_g(100)], txTier: 1 },
  { name: _g(3),    fetch: _0x6c04,     sources: [_g(100)], txTier: 1 },
  { name: _g(4),  fetch: _0x6c05,     sources: [_g(100)], txTier: 1 },
  { name: _g(5),       fetch: _0x6c06,   sources: [_g(99)] },
  { name: _g(7),        fetch: _0x6c08,   sources: [_g(102)] },
  { name: _g(9),       fetch: _0x6c0a,      sources: [_g(102), _g(103)] },
  { name: _g(10),     fetch: _0x6c0b,    sources: [_g(102)] },
  // v1.1.7 新增源
  { name: _g(11),   fetch: _0x6c0c,      sources: [_g(100)], txTier: 2 },
  { name: _g(12),     fetch: _0x6c0d,    sources: [_g(101)] },
  // v1.3.0 新增源
  { name: _g(14),       fetch: _0x6c0f,    sources: [_g(100)], txTier: 2 },
  // v2.2.0 新增可用源 - vkeys v2 / aa.cab / oiapi咪咕 / 酷我mobi
  { name: _g(16),       fetch: _0x6c11,     sources: [_g(100)], txTier: 2 },
  { name: _g(17),    fetch: _0x6c12,   sources: [_g(101)] },
  { name: _g(18),      fetch: _0x6c13,      sources: [_g(103)] },
]

// ========== 核心逻辑：并发竞速策略 ==========
// 对同一平台的所有可用源同时发起请求，取最快返回的有效URL
// 每个源设置4秒超时，避免慢速API阻塞；任一成功即返回
var RACE_TIMEOUT = 4000

// 安全调用源取链：同步异常转为 rejected Promise，避免提前中断竞速计数
var _0x6b1c = function(apiSource, source, musicInfo, quality) {
  try {
    return apiSource.fetch(source, musicInfo, quality)
  } catch (e) {
    return Promise.reject(e)
  }
}

// 并发竞速：所有候选源同时请求，任一成功即返回
var _0x6b02 = function(candidates, source, musicInfo, quality) {
  if (candidates.length === 0) {
    return Promise.reject(new Error(_g(65)))
  }
  // 单源直接返回（带超时）
  if (candidates.length === 1) {
    var t0 = Date.now()
    return _0x6a03(_0x6b1c(candidates[0], source, musicInfo, quality), RACE_TIMEOUT).then(function(url) {
      var elapsed = Date.now() - t0
      var ok = !!(url && _0x6a04(url))
      _0x6b04(source, candidates[0].name, ok, elapsed, quality)
      if (ok) return url
      return Promise.reject(new Error(candidates[0].name + ': 无效URL'))
    }).catch(function(e) {
      var elapsed = Date.now() - t0
      _0x6b04(source, candidates[0].name, false, elapsed, quality)
      _0x6b05(source, quality, candidates)
      throw new Error(_0x6b19(e && e.message ? e.message : e))
    })
  }
  // 多源并发竞速
  var errors = []
  var resolved = false
  var aborts = []
  var abortAll = function() {
    for (var k = 0; k < aborts.length; k++) {
      try { aborts[k]() } catch (e) {}
    }
    aborts = []
  }
  return new Promise(function(resolve, reject) {
    var pending = candidates.length
    var onSettled = function() {
      pending--
      if (pending === 0 && !resolved) {
        _0x6b05(source, quality, candidates)
        abortAll()
        reject(new Error(_0x6b19(_g(80) + errors.join('\n'))))
      }
    }
    for (var i = 0; i < candidates.length; i++) {
      (function(apiSource) {
        var t0 = Date.now()
        var raw = _0x6b1c(apiSource, source, musicInfo, quality)
        aborts.push(function() {
          try { if (raw && typeof raw.abort === 'function') raw.abort() } catch (e) {}
        })
        _0x6a03(raw, RACE_TIMEOUT).then(function(url) {
          if (resolved) return
          var elapsed = Date.now() - t0
          if (url && _0x6a04(url)) {
            _0x6b04(source, apiSource.name, true, elapsed, quality)
            resolved = true
            abortAll()
            resolve(url)
          } else {
            _0x6b04(source, apiSource.name, false, elapsed, quality)
            errors.push(apiSource.name + ': 无效URL')
            onSettled()
          }
        }).catch(function(e) {
          if (resolved) return
          var elapsed = Date.now() - t0
          _0x6b04(source, apiSource.name, false, elapsed, quality)
          errors.push(apiSource.name + ': ' + (e.message || e))
          onSettled()
        })
      })(candidates[i])
    }
  })
}

// TX 平台延迟并发：优先层立即启动，备用层延迟300ms加入竞速
var _0x6b03 = function(tier1, tier2, source, musicInfo, quality) {
  if (tier1.length === 0 && tier2.length === 0) {
    return Promise.reject(new Error(_g(65)))
  }
  if (tier2.length === 0) return _0x6b02(tier1, source, musicInfo, quality)
  if (tier1.length === 0) return _0x6b02(tier2, source, musicInfo, quality)

  var errors = []
  var resolved = false
  var settled = 0
  var totalPending = tier1.length + tier2.length
  var aborts = []
  var tier2Timer = null
  var allTier = tier1.concat(tier2)
  var abortAll = function() {
    for (var k = 0; k < aborts.length; k++) {
      try { aborts[k]() } catch (e) {}
    }
    aborts = []
  }

  return new Promise(function(resolve, reject) {
    var onSettled = function() {
      settled++
      if (settled === totalPending && !resolved) {
        if (tier2Timer) { clearTimeout(tier2Timer); tier2Timer = null }
        _0x6b05(source, quality, allTier)
        abortAll()
        reject(new Error(_0x6b19(_g(80) + errors.join('\n'))))
      }
    }
    var launch = function(apiSource) {
      if (resolved) return
      var t0 = Date.now()
      var raw = _0x6b1c(apiSource, source, musicInfo, quality)
      aborts.push(function() {
        try { if (raw && typeof raw.abort === 'function') raw.abort() } catch (e) {}
      })
      _0x6a03(raw, RACE_TIMEOUT).then(function(url) {
        if (resolved) return
        var elapsed = Date.now() - t0
        if (url && _0x6a04(url)) {
          _0x6b04(source, apiSource.name, true, elapsed, quality)
          resolved = true
          if (tier2Timer) { clearTimeout(tier2Timer); tier2Timer = null }
          abortAll()
          resolve(url)
        } else {
          _0x6b04(source, apiSource.name, false, elapsed, quality)
          errors.push(apiSource.name + ': 无效URL')
          onSettled()
        }
      }).catch(function(e) {
        if (resolved) return
        var elapsed = Date.now() - t0
        _0x6b04(source, apiSource.name, false, elapsed, quality)
        errors.push(apiSource.name + ': ' + (e.message || e))
        onSettled()
      })
    }

    // 优先层立即启动
    for (var i = 0; i < tier1.length; i++) launch(tier1[i])
    // 备用层延迟300ms启动，给优先层先发优势
    if (typeof setTimeout === 'function') {
      tier2Timer = setTimeout(function() {
        tier2Timer = null
        if (resolved) return
        for (var j = 0; j < tier2.length; j++) launch(tier2[j])
      }, 300)
    } else {
      for (var k = 0; k < tier2.length; k++) launch(tier2[k])
    }
  })
}

const _0x6b01 = function(source, musicInfo, quality) {
  // 版本被面板停用（精确清单/版本下限）时拒绝所有请求，与面板说明对齐
  if (_scriptDisabled) {
    return Promise.reject(new Error(_g(66)))
  }
  // 应用面板的最大音质限制：超出档位自动降级到允许的最高音质
  quality = _0x6b09(quality)
  // 筛选支持该平台的源
  var candidates = []
  for (var i = 0; i < _0x6b00.length; i++) {
    if (_0x6b00[i].sources.indexOf(source) !== -1) {
      candidates.push(_0x6b00[i])
    }
  }
  if (candidates.length === 0) {
    return Promise.reject(new Error(_g(81) + source))
  }
  // 按面板统计的请求速度（平均响应时间）重排优先级：快者先发
  candidates = _0x6b0a(candidates, source)
  // 跳过处于熔断期的接口；若全部处于熔断期则回退全部，避免无法播放
  var healthy = []
  for (var h = 0; h < candidates.length; h++) {
    if (!_0x6b1a(candidates[h].name)) healthy.push(candidates[h])
  }
  if (healthy.length > 0) candidates = healthy
  // TX 平台使用延迟并发：优先层立即启动，备用层延迟300ms加入
  // 优先层为真实音质源（念心TX、vkeys腾讯/v2），备用层为玉宁熙、aa.cab 等
  if (source === _g(100)) {
    var tier1 = []
    var tier2 = []
    for (var j = 0; j < candidates.length; j++) {
      if (candidates[j].txTier === 1) tier1.push(candidates[j])
      else tier2.push(candidates[j])
    }
    return _0x6b03(tier1, tier2, source, musicInfo, quality).then(function(url) {
      return _0x6a09(url)
    })
  }
  return _0x6b02(candidates, source, musicInfo, quality).then(function(url) {
    return _0x6a09(url)
  })
}

// ========== _0x6b10 对象（对齐官方示例结构）==========
const _0x6b10 = {
  [_g(103)]: {
    [_g(98)]: function(musicInfo, quality) {
      return _0x6b01('kw', musicInfo, quality)
    },
  },
  [_g(99)]: {
    [_g(98)]: function(musicInfo, quality) {
      return _0x6b01('kg', musicInfo, quality)
    },
  },
  [_g(100)]: {
    [_g(98)]: function(musicInfo, quality) {
      return _0x6b01('tx', musicInfo, quality)
    },
  },
  [_g(102)]: {
    [_g(98)]: function(musicInfo, quality) {
      return _0x6b01('wy', musicInfo, quality)
    },
  },
  [_g(101)]: {
    [_g(98)]: function(musicInfo, quality) {
      return _0x6b01('mg', musicInfo, quality)
    },
  },
}

// 注册应用 API 请求事件
// 官方约定：回调必须返回 Promise；此处对平台缺失/参数缺失/同步异常全部兜底为 Promise.reject，
// 避免同步抛错掩盖真实原因（初始化与请求阶段的异常在部分宿主中会导致脚本判定失败）
on(EVENT_NAMES.request, function(params) {
  try {
    var source = params ? params.source : ''
    var action = params ? params.action : ''
    var info = (params && params.info) || {}
    switch (action) {
      case _g(98): {
        var api = _0x6b10[source]
        if (!api || typeof api[_g(98)] !== 'function') {
          return Promise.reject(new Error(_g(82) + source))
        }
        if (!info.musicInfo) {
          return Promise.reject(new Error(_g(67)))
        }
        return api[_g(98)](info.musicInfo, info.type).catch(function(err) {
          _0x6b0f(err)
          return Promise.reject(err)
        })
      }
      default:
        _0x6b0e('action(' + action + ') not support')
        return Promise.reject(new Error(_g(68)))
    }
  } catch (e) {
    return Promise.reject(e)
  }
})

// ========== 更新检查 ==========
// 脚本初始化时异步检查面板是否有新版本，若有则发送 updateAlert 事件
// 参考文档: https://www.lxmusic.cn/docs/music-source/
var SCRIPT_VERSION = 'v2.2.2-261031-fix'

// 版本号格式：版本号-YYMMDD[-fix]，如 v2.2.2-261030-fix
// 比较顺序：核心数字逐段 → 日期（缺省 0）→ fix 补丁级（无 0 / 有 1）
var _parseVersion = function(v) {
  var s = String(v || '').trim().replace(/^v/i, '')
  var m = /^(\d+(?:\.\d+)*)(?:RC\d+)?(?:-(\d{6}))?(-fix)?$/i.exec(s)
  if (!m) return { nums: [], date: 0, fix: 0 }
  return {
    nums: m[1].split('.').map(function(n) { return parseInt(n, 10) || 0 }),
    date: m[2] ? parseInt(m[2], 10) : 0,
    fix: m[3] ? 1 : 0
  }
}

var _compareVersion = function(v1, v2) {
  var a = _parseVersion(v1)
  var b = _parseVersion(v2)
  var len = Math.max(a.nums.length, b.nums.length)
  for (var i = 0; i < len; i++) {
    var na = a.nums[i] || 0
    var nb = b.nums[i] || 0
    if (na > nb) return 1
    if (na < nb) return -1
  }
  if (a.date !== b.date) return a.date > b.date ? 1 : -1
  if (a.fix !== b.fix) return a.fix > b.fix ? 1 : -1
  return 0
}

// ========== 消息收集器 ==========
// LX 文档硬性限制：updateAlert 每次运行脚本只能调用一次（官方 preload 再次调用直接 reject）。
// 因此广播/定向通知/停用提示/更新日志/用户ID 全部先入队，最后合并为唯一一条弹窗。
var _pendingMsgs = []
// 本次运行是否已经发送过 updateAlert（官方限制每次运行只能弹一次）
var _alertSent = false
var _0x6b0b = function(text) {
  if (!text) return
  // 已弹过更新提示后不再入队：LX 不允许第二次 updateAlert，避免消息堆积
  if (_alertSent) return
  _pendingMsgs.push(String(text))
}
// 合并收集到的全部消息并只发送一次 updateAlert（总量截断 1024 字符）
var _0x6b0c = function(updateUrl) {
  if (_alertSent) {
    _pendingMsgs = []
    return false
  }
  if (_pendingMsgs.length === 0) return false
  var log = _pendingMsgs.join('\n\n')
  if (log.length > 1024) log = log.substring(0, 1024)
  _pendingMsgs = []
  // 无论成功与否都标记已发送：重复调用必然被官方拒绝，无需再次尝试
  _alertSent = true
  // 始终携带 updateUrl 字段（无更新地址时为空串）：与可正常弹窗的 v2.2.2 行为一致
  var data = { log: log, updateUrl: updateUrl || '' }
  if (typeof send !== 'function') {
    _0x6b16('fail', '客户端不支持 updateAlert')
    return true
  }
  try {
    var ret = send(EVENT_NAMES.updateAlert, data)
    // 投递结果回传面板，悬停「弹窗投递」可诊断客户端开关状态
    if (ret && typeof ret.then === 'function') {
      ret.then(function() {
        _0x6b16('ok')
      }, function(e) {
        _0x6b16('fail', e && e.message ? e.message : e)
      })
    } else {
      _0x6b16('ok')
    }
  } catch (e) {
    _0x6b16('fail', e && e.message ? e.message : e)
  }
  return true
}

// ========== 最大音质限制（面板 check_update 下发，用户规则优先于全局规则）==========
var _maxQuality = ''
// 扩展音质档位：非官方档位，官方 preload 会按 supportQualitys 过滤，
// 仅对允许扩展档位的客户端生效，不影响原有 4 档
var _EXTRA_QUALITYS = ['192k', 'hires', 'dolby', 'atmos', 'atmos_plus', 'jyeffect', 'sky', 'jymaster', 'master']
// 档位高低（与面板 qualityWhitelist 逐一对应）
var _qualityRank = { standard: 0, '128k': 1, '192k': 2, '320k': 3, 'flac': 4, 'hires': 5, 'flac24bit': 6, dolby: 7, atmos: 7, atmos_plus: 7, jyeffect: 7, sky: 7, jymaster: 8, master: 8 }
var _0x6b09 = function(quality) {
  if (!_maxQuality) return quality
  var q = String(quality || '128k').toLowerCase()
  var cap = String(_maxQuality).toLowerCase()
  var rq = _qualityRank[q]
  var rc = _qualityRank[cap]
  // 未知档位不做降级，避免误伤应用新增的音质
  if (rq === undefined || rc === undefined || rq <= rc) return quality
  return cap
}

// ========== 版本停用 / 请求速度优先级（面板 check_update 下发）==========
// 停用标志：命中精确停用清单或版本低于下限时置真，后续所有请求直接拒绝
var _scriptDisabled = false
// 请求速度优先级：平台 => 按平均响应时间升序的接口名数组
var _sourcePriority = {}
// 按面板下发的速度优先级排序候选源（未记录的接口排尾；无数据保持原顺序）
var _0x6b0a = function(candidates, source) {
  var order = _sourcePriority ? _sourcePriority[source] : null
  if (!order || order.length === 0) return candidates
  var idx = {}
  for (var i = 0; i < order.length; i++) idx[order[i]] = i
  return candidates.slice().sort(function(a, b) {
    var ia = idx[a.name] !== undefined ? idx[a.name] : 9999
    var ib = idx[b.name] !== undefined ? idx[b.name] : 9999
    return ia - ib
  })
}

// 面板开关字段宽松判定：兼容 bool / 数字 / 字符串（"0"、"false" 视为关闭）
var _isOn = function(v) {
  if (v === true) return true
  if (v === false || v === null || v === undefined) return false
  if (typeof v === 'number') return v !== 0
  var s = String(v).toLowerCase()
  return s !== '' && s !== '0' && s !== 'false' && s !== 'off' && s !== 'no'
}

// 面板轮询状态：首次拉取后改用 no_notify=1，避免定时刷新吞掉管理员推送消息
var _panelBusy = false
var _panelPolled = false
var _panelTimer = null
var _panelRetried = false
var _checkFailReported = false

// 更新检查失败诊断：写入 alert_state，面板悬停可见（去重，避免轮询刷屏）
var _0x6b18 = function(msg) {
  if (_checkFailReported) return
  _checkFailReported = true
  _0x6b16('fail', _g(114) + String(msg || '').substring(0, 160))
}

// 首次检查失败时重试一次（8 秒后），规避启动期瞬时网络失败
var _0x6b1d = function() {
  if (_panelRetried) return
  _panelRetried = true
  if (typeof setTimeout !== 'function') return
  setTimeout(function() {
    try { _0x6b0d() } catch (e) {}
  }, 8000)
}

// 拉取面板规则与通知（可重复执行：启动时一次，之后每 60 秒刷新一次）
var _0x6b0d = function() {
  if (!PANEL_REPORT_URL) return
  if (_panelBusy) return
  // 从 report.php 地址推导出 api.php 地址
  var apiUrl = PANEL_REPORT_URL.replace(/\/report\.php.*$/, _g(83))
  if (apiUrl === PANEL_REPORT_URL) return
  // 附带用户标识与设备特征，便于面板统计、身份识别与定向下发
  apiUrl += _g(88) + encodeURIComponent(_userId || '')
  if (_clientType) apiUrl += '&client_type=' + encodeURIComponent(_clientType)
  if (_cachedClientIp) apiUrl += '&client_ip=' + encodeURIComponent(_cachedClientIp)
  if (_deviceFp) apiUrl += _g(106) + encodeURIComponent(_deviceFp)
  // 定时刷新只同步规则：不消费面板待推送消息，留给下次启动的首次拉取
  if (_panelPolled) apiUrl += '&no_notify=1'
  _panelBusy = true
  _0x6a02(apiUrl, { method: 'GET', timeout: 5000 }).then(function(raw) {
    _panelBusy = false
    var body = raw
    // 移动版部分客户端返回 JSON 字符串，需自行解析；解析失败直接跳过本次检查
    if (typeof body === 'string') {
      try { body = JSON.parse(body) } catch (e) { body = null }
    }
    if (!body || typeof body !== 'object') {
      _0x6b0f('[HeiMusic] 面板响应无法解析，跳过本次更新检查')
      _0x6b18('面板响应无法解析')
      _0x6b1d()
      return
    }
    _panelPolled = true
    _panelRetried = false
    _checkFailReported = false
    // 采纳面板发放的用户ID（按 IP + 客户端特征映射，跨启动稳定）
    if (body.userId) _userId = String(body.userId)
    // 面板「随更新提示展示用户ID」开关状态（用于失败提示兜底）
    _pushUserIdOn = _isOn(body.push_user_id)
    // 用户ID文案最先入队：合并日志超过 1024 字被截断时 ID 仍保留（v2.2.2-261030-fix）
    if (_pushUserIdOn && _userId) {
      _0x6b0b('你的用户ID：' + _userId + '\n（请勿泄露ID，在汇报问题时请带上此ID）')
    }
    // 面板公告（广播）与定向通知 —— 先入队，最后统一弹出
    _0x6b0b(body.broadcast)
    _0x6b0b(body.notify)
    // 面板下发的最大音质限制，后续播放请求按此降级
    if (body.max_quality !== undefined) _maxQuality = String(body.max_quality || '')
    // 按请求速度排序的接口优先级（v2.2.1+）
    if (body.source_priority && typeof body.source_priority === 'object') {
      _sourcePriority = body.source_priority
    }
    // 版本停用判断：精确停用清单 + 版本下限（一键停用旧版本下发）
    var disabled = body.disabled_versions
    var isDisabled = Object.prototype.toString.call(disabled) === '[object Array]' && disabled.indexOf(SCRIPT_VERSION) !== -1
    var below = body.disabled_below ? String(body.disabled_below) : ''
    if (!isDisabled && below && _compareVersion(SCRIPT_VERSION, below) < 0) isDisabled = true
    if (isDisabled) {
      _scriptDisabled = true
      _0x6b0b('您当前使用的版本 ' + SCRIPT_VERSION + ' 已被停用，请升级到最新版本。')
    }
    // 用户黑名单：命中后拒绝该用户所有请求，并推送提示
    if (_isOn(body.blacklisted)) {
      _scriptDisabled = true
      _0x6b0b(_g(104))
    }
    // 更新日志（停用状态下不再提示更新，只提示升级）
    var updateUrl = ''
    if (!isDisabled && body.version && _compareVersion(body.version, SCRIPT_VERSION) > 0) {
      _0x6b0b(body.log || ('发现新版本 ' + body.version))
      updateUrl = body.updateUrl || ''
    }
    // 唯一一次 updateAlert：合并广播/通知/停用/更新/用户ID
    _0x6b0c(updateUrl)
  }).catch(function(e) {
    // 更新检查失败不影响正常使用；回传诊断并重试一次
    _panelBusy = false
    _0x6b0f('[HeiMusic] 更新检查失败：' + (e && e.message ? e.message : e))
    _0x6b18(e && e.message ? e.message : e)
    _0x6b1d()
  })
}

// 每 60 秒轮询一次面板（±5 秒抖动），加快用户ID与规则下发刷新
var _0x6b14 = function() {
  return // v1.6.2-lite：面板轮询停用，不再挂常驻定时器
  if (typeof setTimeout !== 'function') return
  // 测试环境不挂常驻定时器，由用例显式调用 refreshPanel
  if (typeof globalThis !== 'undefined' && globalThis.__HM_TEST__) return
  try { if (_panelTimer) clearTimeout(_panelTimer) } catch (e) {}
  _panelTimer = setTimeout(function() {
    try { _0x6b0d() } catch (e) {}
    _0x6b14()
  }, 55000 + Math.floor(Math.random() * 10000))
}

// 脚本初始化完成后发送 inited 事件告知应用
// 官方约定：send(inited) 之前任何异常都会导致脚本初始化失败，
// 因此将 inited 放在最前，用户标识/IP 检测与面板检查等非关键初始化放在其后并各自兜底
send(EVENT_NAMES.inited, {
  sources: {
    [_g(103)]: {
      name: '酷我音乐',
      type: 'music',
      actions: [_g(98)],
      qualitys: ['128k', '320k', 'flac', 'flac24bit'].concat(_EXTRA_QUALITYS),
    },
    [_g(99)]: {
      name: '酷狗音乐',
      type: 'music',
      actions: [_g(98)],
      qualitys: ['128k', '320k', 'flac', 'flac24bit'].concat(_EXTRA_QUALITYS),
    },
    [_g(100)]: {
      name: 'QQ音乐',
      type: 'music',
      actions: [_g(98)],
      // 基础 4 档 + 扩展档位：官方 preload 会过滤非官方档位，不影响原有 4 档
      qualitys: ['128k', '320k', 'flac', 'flac24bit'].concat(_EXTRA_QUALITYS),
    },
    [_g(102)]: {
      name: '网易云音乐',
      type: 'music',
      actions: [_g(98)],
      qualitys: ['128k', '320k', 'flac', 'flac24bit'].concat(_EXTRA_QUALITYS),
    },
    [_g(101)]: {
      name: '咪咕音乐',
      type: 'music',
      actions: [_g(98)],
      qualitys: ['128k', '320k', 'flac', 'flac24bit'].concat(_EXTRA_QUALITYS),
    },
  },
})
try { _0x6b06() } catch (e) {}
try { _0x6b07() } catch (e) {}
try { _0x6b12() } catch (e) {}
try { _0x6b08() } catch (e) {}
try { _0x6b15() } catch (e) {}
// 立即拉取面板：与可正常弹窗的 v2.2.2 保持一致（延迟会被部分客户端丢掉事件）
try { _0x6b0d() } catch (e) {}
try { _0x6b14() } catch (e) {}

// ===== 测试钩子（仅沙箱回归测试显式开启；LX 环境不定义 __HM_TEST__，自动跳过） =====
if (typeof globalThis !== 'undefined' && globalThis.__HM_TEST__) {
  globalThis.__hm_test = {
    version: SCRIPT_VERSION,
    API_SOURCES: _0x6b00,
    isValidUrl: _0x6a04,
    handleGetMusicUrl: _0x6b01,
    fetchVkeysV2: _0x6c05,
    fetchAaCabTx: _0x6c11,
    fetchOiapiMigu: _0x6c12,
    fetchKwMobi: _0x6c13,
    fetchNianxinKw: _0x6c02,
    fetchNianxinTx: _0x6c03,
    fetchNianxinKg: _0x6c06,
    normalizeUrl: _0x6a09,
    QUALITY_RANK: _qualityRank,
    EXTRA_QUALITYS: _EXTRA_QUALITYS,
    sortByPriority: function(c, s) { return _0x6b0a(c, s) },
    setPriority: function(p) { _sourcePriority = p },
    isDisabled: function() { return _scriptDisabled },
    handleReportResponse: _0x6b13,
    getUserId: function() { return _userId },
    getDeviceFp: function() { return _deviceFp },
    refreshPanel: _0x6b0d,
    compareVersion: _compareVersion,
    reportIp: _0x6b15,
    isSourceCooling: _0x6b1a,
    markSourceHealth: _0x6b1b,
    raceCandidates: _0x6b02,
    hasAlertSent: function() { return _alertSent },
    isPushIdOn: _isOn,
  }
}
})()
})();

/* ==================== 音源: 溯音音源 (vv1) | 源文件: seg_00.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 14;
(function() {
/*!
 * @name 溯音音源
 * @description 集成QQ、网易、酷我、咪咕音乐平台 ，QQ群1078955749
 * @version v1
 * @author 竹佀
 */

const { EVENT_NAMES, request, on, send } = globalThis.__LXCF

// ========== 全局配置 ==========
let QQ_API_KEY = 'oiapi-ef6133b7-ac2f-dc7d-878c-d3e207a82575'

// ========== 缓存配置 ==========
const cache = new Map()
const CACHE_TTL = 300000 // 5分钟缓存

// ========== QQ音乐配置 ==========
const QQ_QUALITY_MAP = {
    '128k': { br: 7, format: 'mp3' },
    '320k': { br: 5, format: 'mp3' },
    'flac': { br: 4, format: 'flac' },
    'hires': { br: 3, format: 'flac' },
    'atmos': { br: 2, format: 'flac' },
    'master': { br: 1, format: 'flac' }
}

// ========== 主事件处理器 ==========
on(EVENT_NAMES.request, async ({ action, source, info }) => {
    try {
        switch (action) {
            case 'musicUrl':
                return await handleMusicUrl(source, info)
            case 'search':
                return await handleSearch(source, info)
            default:
                throw new Error('不支持的操作')
        }
    } catch (error) {
        console.error(`[溯音音源] ${source} ${action} 错误:`, error.message)
        throw error
    }
})

// ========== 获取音乐URL ==========
async function handleMusicUrl(source, info) {
    if (!info?.musicInfo) throw new Error('需要歌曲信息')
    
    const musicInfo = info.musicInfo
    const quality = info.type || '128k'
    
    switch (source) {
        case 'tx':
            return await getQqMusicUrl(musicInfo, quality)
        case 'wy':
            return await getWyMusicUrl(musicInfo)
        case 'kw':
            return await getKwMusicUrl(musicInfo, quality)
        case 'mg':
            return await getMgMusicUrl(musicInfo)
        default:
            throw new Error('不支持的平台')
    }
}

// ========== QQ音乐模块 ==========
async function getQqMusicUrl(musicInfo, quality) {
    if (!QQ_API_KEY) throw new Error('请先配置QQ音乐API Key')
    
    const songId = getQqSongId(musicInfo)
    if (!songId) throw new Error('歌曲缺少ID信息')
    
    const qualityConfig = QQ_QUALITY_MAP[quality] || QQ_QUALITY_MAP['128k']
    
    try {
        const params = {
            key: QQ_API_KEY,
            type: 'json',
            br: qualityConfig.br,
            n: 1
        }
        
        if (songId.type === 'mid') {
            params.mid = songId.value
        } else {
            params.songid = songId.value
        }
        
        const data = await sendRequest('https://oiapi.net/api/QQ_Music', params)
        return extractQqAudioUrl(data)
    } catch (error) {
        return await tryQqQualityFallback(songId, qualityConfig.br)
    }
}

function getQqSongId(musicInfo) {
    const mid = musicInfo.meta?.qq?.mid || 
               musicInfo.meta?.mid || 
               musicInfo.songmid ||
               (musicInfo.id && typeof musicInfo.id === 'string' && !/^\d+$/.test(musicInfo.id) ? musicInfo.id : null)
    
    if (mid) return { type: 'mid', value: mid }
    
    const songid = musicInfo.meta?.qq?.songid || 
                  musicInfo.meta?.songid || 
                  (musicInfo.id && /^\d+$/.test(musicInfo.id) ? parseInt(musicInfo.id) : null)
    
    if (songid) return { type: 'songid', value: songid }
    
    return null
}

function extractQqAudioUrl(data) {
    if (data?.music) return data.music
    if (data?.url) return data.url
    if (data?.message) {
        const match = data.message.match(/音频链接：(.+?)(?:\n|$)/)
        if (match && match[1]) return match[1]
    }
    throw new Error('未找到音频链接')
}

async function tryQqQualityFallback(songId, originalBr) {
    const brValues = [1, 2, 3, 4, 5, 7]
    
    for (const br of brValues) {
        if (br === originalBr) continue
        
        try {
            const params = {
                key: QQ_API_KEY,
                type: 'json',
                br: br,
                n: 1
            }
            
            if (songId.type === 'mid') {
                params.mid = songId.value
            } else {
                params.songid = songId.value
            }
            
            const data = await sendRequest('https://oiapi.net/api/QQ_Music', params)
            return extractQqAudioUrl(data)
        } catch (error) {
            continue
        }
    }
    
    throw new Error('所有音质尝试均失败')
}

// ========== 网易云音乐模块 ==========
async function getWyMusicUrl(musicInfo) {
    const songId = musicInfo.songmid || musicInfo.id
    if (!songId) throw new Error('缺少ID')
    
    const data = await sendRequest(`https://oiapi.net/api/Music_163?id=${songId}`)
    
    if (data.code === 0 && data.data) {
        const song = Array.isArray(data.data) ? data.data[0] : data.data
        if (song.url) return song.url
    }
    throw new Error('获取失败')
}

// ========== 酷我音乐模块 ==========
const KW_QUALITY_MAP = {
    'flac': 1,   // 无损
    '320k': 2,   // 高品质
    '128k': 3    // 标准
}

async function getKwMusicUrl(musicInfo, quality) {
    if (!musicInfo.name) throw new Error('需要歌曲名')
    
    const cacheKey = `kw_${musicInfo.name}_${musicInfo.albumName || ''}_${musicInfo.singer || ''}_${quality}`
    if (cache.has(cacheKey)) {
        const cached = cache.get(cacheKey)
        if (Date.now() - cached.timestamp < CACHE_TTL) {
            return cached.url
        }
    }
    
    const br = KW_QUALITY_MAP[quality] || 3
    const searchPriority = getSearchPriority(musicInfo)
    
    for (const term of searchPriority) {
        try {
            console.log(`[溯音音源-酷我] 尝试搜索: ${term.keyword} (严格: ${term.strict}) 音质: ${quality}`)
            const url = await fetchKwAudio(term.keyword, br, term.strict ? musicInfo : null)
            if (url) {
                cache.set(cacheKey, { url, timestamp: Date.now() })
                return url
            }
        } catch (error) {
            console.log(`[溯音音源-酷我] 搜索失败: ${term.keyword} - ${error.message}`)
        }
    }
    
    throw new Error('无法获取音频链接')
}

async function fetchKwAudio(keyword, br, checkInfo = null) {
    const data = await sendRequest('https://oiapi.net/api/Kuwo', {
        msg: keyword,
        n: 1,
        br: br
    })
    
    if (data.data?.url) {
        if (checkInfo && !checkKwMatch(data, checkInfo)) {
            throw new Error('歌曲信息不匹配')
        }
        return data.data.url
    }
    
    if (data.message) {
        const match = data.message.match(/音乐链接：(\S+)/)
        if (match) {
            if (checkInfo) {
                const songInfo = parseKwFromMessage(data.message)
                if (songInfo && !checkKwMatch(songInfo, checkInfo)) {
                    throw new Error('歌曲信息不匹配')
                }
            }
            return match[1]
        }
    }
    
    throw new Error('未找到链接')
}

function checkKwMatch(apiData, musicInfo) {
    const apiTitle = (apiData.song || apiData.data?.song || '').toLowerCase()
    const apiArtist = (apiData.singer || apiData.data?.singer || '').toLowerCase()
    const apiAlbum = (apiData.album || apiData.data?.album || '').toLowerCase()
    
    const songName = (musicInfo.name || '').toLowerCase()
    const singer = (musicInfo.singer || '').toLowerCase()
    const album = ((musicInfo.albumName || musicInfo.album) || '').toLowerCase()
    
    if (!apiTitle.includes(songName) && !songName.includes(apiTitle)) {
        return false
    }
    
    if (album && apiAlbum && !apiAlbum.includes(album) && !album.includes(apiAlbum)) {
        return false
    }
    
    if (singer && apiArtist && !apiArtist.includes(singer) && !singer.includes(apiArtist)) {
        return false
    }
    
    return true
}

function parseKwFromMessage(message) {
    if (!message) return null
    
    const lines = message.split('\n')
    const result = {}
    
    for (const line of lines) {
        if (line.includes('歌名：')) {
            result.song = line.replace('歌名：', '').trim()
        } else if (line.includes('歌手：')) {
            result.singer = line.replace('歌手：', '').trim()
        } else if (line.includes('专辑：')) {
            result.album = line.replace('专辑：', '').trim()
        }
    }
    
    return result.song ? result : null
}

// ========== 咪咕音乐模块 ==========
async function getMgMusicUrl(musicInfo) {
    if (!musicInfo.name) throw new Error('需要歌曲名称')
    
    const cacheKey = `mg_${musicInfo.name}_${musicInfo.albumName || ''}_${musicInfo.singer || ''}`
    if (cache.has(cacheKey)) {
        const cached = cache.get(cacheKey)
        if (Date.now() - cached.timestamp < CACHE_TTL) {
            return cached.url
        }
    }
    
    const searchPriority = getSearchPriority(musicInfo)
    
    for (const term of searchPriority) {
        try {
            console.log(`[溯音音源-咪咕] 尝试搜索: ${term.keyword} (严格: ${term.strict})`)
            const data = await sendRequest('https://api.xcvts.cn/api/music/migu', {
                gm: term.keyword,
                n: 1,
                num: 1,
                type: 'json'
            })
            
            if (data.code === 200 && data.music_url) {
                if (term.strict && !checkMgMatch(data, musicInfo)) {
                    console.log(`[溯音音源-咪咕] 信息不匹配: ${data.title} vs ${musicInfo.name}`)
                    throw new Error('歌曲信息不匹配')
                }
                
                cache.set(cacheKey, { url: data.music_url, timestamp: Date.now() })
                return data.music_url
            }
        } catch (error) {
            console.log(`[溯音音源-咪咕] 搜索失败: ${term.keyword} - ${error.message}`)
        }
    }
    
    throw new Error('未找到咪咕音乐链接')
}

function checkMgMatch(apiData, musicInfo) {
    const apiTitle = (apiData.title || '').toLowerCase()
    const apiArtist = (apiData.artist || '').toLowerCase()
    const apiAlbum = (apiData.album || '').toLowerCase()
    
    const songName = (musicInfo.name || '').toLowerCase()
    const singer = (musicInfo.singer || '').toLowerCase()
    const album = ((musicInfo.albumName || musicInfo.album) || '').toLowerCase()
    
    if (!apiTitle.includes(songName) && !songName.includes(apiTitle)) {
        return false
    }
    
    if (album && apiAlbum && !apiAlbum.includes(album) && !album.includes(apiAlbum)) {
        return false
    }
    
    if (singer && apiArtist && !apiArtist.includes(singer) && !singer.includes(apiArtist)) {
        return false
    }
    
    return true
}

// ========== 搜索功能 ==========
async function handleSearch(source, info) {
    if (!info?.keyword) throw new Error('需要搜索关键词')
    
    const keyword = info.keyword.trim()
    const page = info.page || 1
    const limit = Math.min(info.limit || 20, 30)
    
    switch (source) {
        case 'kw':
            return await searchKwMusic(keyword, page, limit)
        case 'mg':
            return await searchMgMusic(keyword, page, limit)
        default:
            throw new Error('该平台不支持搜索')
    }
}

async function searchKwMusic(keyword, page, limit) {
    const results = []
    const maxPages = Math.ceil(limit / 5)
    
    for (let i = page; i <= maxPages && results.length < limit; i++) {
        try {
            const data = await sendRequest('https://oiapi.net/api/Kuwo', {
                msg: keyword,
                n: i
            })
            
            const song = parseKwSong(data)
            if (song) {
                results.push(song)
            }
        } catch {}
    }
    
    if (results.length === 0) throw new Error('未找到相关歌曲')
    return results
}

async function searchMgMusic(keyword, page, limit) {
    const results = []
    
    for (let i = page; i <= page + 2 && results.length < limit; i++) {
        try {
            const data = await sendRequest('https://api.xcvts.cn/api/music/migu', {
                gm: keyword,
                n: i,
                num: 1,
                type: 'json'
            })
            
            if (data.code === 200) {
                results.push({
                    name: data.title || keyword,
                    singer: data.artist || '',
                    albumName: data.album || '',
                    id: `mg_${Date.now()}_${Math.random().toString(36).slice(2)}`,
                    source: 'mg',
                    interval: data.duration || '00:00'
                })
            }
        } catch {}
    }
    
    if (results.length === 0) throw new Error('未找到相关歌曲')
    return results
}

// ========== 核心工具函数 ==========
function getSearchPriority(musicInfo) {
    const priority = []
    
    // 第一优先级：歌名 + 专辑
    if (musicInfo.albumName || musicInfo.album) {
        const album = musicInfo.albumName || musicInfo.album
        const keyword = cleanText(musicInfo.name + album)
        if (keyword) {
            priority.push({
                keyword: keyword,
                strict: true,
                type: 'name+album'
            })
        }
    }
    
    // 第二优先级：歌名 + 歌手
    if (musicInfo.singer) {
        const keyword = cleanText(musicInfo.name + musicInfo.singer)
        if (keyword) {
            priority.push({
                keyword: keyword,
                strict: true,
                type: 'name+singer'
            })
        }
    }
    
    // 第三优先级：仅歌名
    const keyword = cleanText(musicInfo.name)
    if (keyword) {
        priority.push({
            keyword: keyword,
            strict: false,
            type: 'name'
        })
    }
    
    return priority
}

function parseKwSong(data) {
    const songInfo = data.data || data
    if (!songInfo?.song) {
        if (data.message) {
            const parsed = parseKwFromMessage(data.message)
            if (parsed?.song) {
                songInfo.song = parsed.song
                songInfo.singer = parsed.singer
                songInfo.album = parsed.album
            }
        }
    }
    
    if (!songInfo?.song) return null
    
    const duration = parseInt(songInfo.time) || 0
    const minutes = Math.floor(duration / 60)
    const seconds = duration % 60
    
    return {
        name: songInfo.song,
        singer: songInfo.singer || '',
        albumName: songInfo.album || '',
        id: songInfo.rid || `kw_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        source: 'kw',
        interval: `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`,
        meta: {
            picture: songInfo.picture || ''
        }
    }
}

function sendRequest(baseUrl, params = {}) {
    return new Promise((resolve, reject) => {
        const query = Object.keys(params)
            .map(k => `${k}=${encodeURIComponent(params[k])}`)
            .join('&')
        const url = `${baseUrl}${query ? '?' + query : ''}`
        
        request(url, {
            method: 'GET',
            timeout: 8000
        }, (err, resp) => {
            if (err) {
                reject(new Error(`请求失败: ${err.message}`))
                return
            }
            
            try {
                const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body
                resolve(data)
            } catch (e) {
                reject(new Error('响应格式错误'))
            }
        })
    })
}

function cleanText(text) {
    if (!text) return ''
    return text
        .replace(/\(\s*Live\s*\)/gi, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, '')
        .replace(/[^\w\u4e00-\u9fa5]/g, '')
        .trim()
}

// ========== 配置界面 ==========
on(EVENT_NAMES.showConfigView, () => {
    const view = {
        title: '溯音音源配置',
        width: 450,
        height: 200,
        config: [{
            key: 'qq_api_key',
            type: 'input',
            title: 'QQ音乐API Key',
            placeholder: '输入oiapi密钥',
            value: QQ_API_KEY,
            description: '用于获取QQ音乐的高品质音源'
        }],
        onSave: (config) => {
            QQ_API_KEY = config.qq_api_key.trim()
            return {
                result: true,
                message: QQ_API_KEY ? '密钥已保存' : '密钥已清空'
            }
        }
    }
    
    send(EVENT_NAMES.showConfigView, view)
})

// ========== 初始化 ==========
const registeredSources = {
    tx: {
        name: 'QQ音乐',
        type: 'music',
        actions: ['musicUrl'],
        qualitys: Object.keys(QQ_QUALITY_MAP),
        features: ['idOnly'],
        defaultQuality: '128k'
    },
    wy: {
        name: '网易云音乐',
        type: 'music',
        actions: ['musicUrl'],
        qualitys: ['128k', '320k', 'flac']
    },
    kw: {
        name: '酷我音乐',
        type: 'music',
        actions: ['musicUrl', 'search'],
        qualitys: ['128k', '320k', 'flac'],
        supportSearchSuggestions: true
    },
    mg: {
        name: '咪咕音乐',
        type: 'music',
        actions: ['musicUrl', 'search'],
        qualitys: ['128k', '320k'],
        supportSearchSuggestions: false
    }
}

send(EVENT_NAMES.inited, {
    openDevTools: false,
    sources: registeredSources
})

console.log('[溯音音源] v1 已加载 - 支持QQ、网易、酷我、咪咕音乐')
})();
})();

/* ==================== 音源: 非常刀 (v4) | 源文件: seg_17.js ==================== */
(function () {
  globalThis.__lxSwitch.__cur = 21;
(function() {
/*!
 * @name 非常刀
 * @description 聚合音源，进群链接 https://t.me/gydjlfk
 * @version v4
 * @author 群主要进去
 */

const { EVENT_NAMES, request, on, send } = globalThis.__LXCF

// ========== API 端点 ==========
const CHKSZ_API = 'https://api.chksz.top/api'
const XINGHAI_API = 'https://music-api.gdstudio.xyz/api.php?use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light'
const SUYIN_QQ_API = 'https://oiapi.net/api/QQ_Music'
const SUYIN_QQ_KEY = 'oiapi-ef6133b7-ac2f-dc7d-878c-d3e207a82575'
const SUYIN_163_API = 'https://oiapi.net/api/Music_163'
const SUYIN_KW_API = 'https://oiapi.net/api/Kuwo'
const SUYIN_MG_API = 'https://api.xcvts.cn/api/music/migu'

// ========== 音质映射 ==========
const CHKSZ_LEVEL = { '128k': 'standard', '320k': 'exhigh', 'flac': 'lossless', 'flac24bit': 'jymaster' }
const CHKSZ_FALLBACK = {
  jymaster: ['jymaster', 'lossless', 'exhigh', 'standard'],
  lossless: ['lossless', 'exhigh', 'standard'],
  exhigh: ['exhigh', 'standard'],
  standard: ['standard'],
}
const XINGHAI_BR = { '128k': '128', '192k': '192', '320k': '320', 'flac': '740', 'flac24bit': '999' }
const XINGHAI_SRC = { wy: 'netease', tx: 'tencent', kw: 'kuwo', kg: 'kugou', mg: 'migu' }
const SUYIN_QQ_BR = { '128k': 7, '320k': 5, 'flac': 4, 'hires': 3, 'flac24bit': 1, 'master': 1 }
const SUYIN_KW_BR = { 'flac': 1, '320k': 5, '128k': 7 }

// ========== 长青/念心 URL 模板 ==========
const CHANGQING = {
  tx: 'http://175.27.166.236/kgqq/qq.php?type=mp3&id={id}&level={level}',
  wy: 'http://175.27.166.236/wy/wy.php?type=mp3&id={id}&level={level}',
  kw: 'https://musicapi.haitangw.net/music/kw.php?type=mp3&id={id}&level={level}',
  kg: 'https://music.haitangw.cc/kgqq/kg.php?type=mp3&id={id}&level={level}',
  mg: 'https://music.haitangw.cc/musicapi/mg.php?type=mp3&id={id}&level={level}',
}
const NIANXIN = {
  tx: 'https://music.nxinxz.com/kgqq/tx.php?id={id}&level={level}&type=mp3',
  wy: 'http://music.nxinxz.com/wy.php?id={id}&level={level}&type=mp3',
  kw: 'http://music.nxinxz.com/kw.php?id={id}&level={level}&type=mp3',
  kg: 'https://music.nxinxz.com/kgqq/kg.php?id={id}&level={level}&type=mp3',
  mg: 'http://music.nxinxz.com/mg.php?id={id}&level={level}&type=mp3',
}

// ========== 缓存 ==========
const cache = new Map()
const CACHE_TTL = 300000
const CACHE_MAX = 200

function cacheGet(key) {
  const c = cache.get(key)
  if (!c) return null
  if (Date.now() - c.ts > CACHE_TTL) { cache.delete(key); return null }
  return c.val
}

function cacheSet(key, val) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value)
  cache.set(key, { val, ts: Date.now() })
}

// ========== 工具函数 ==========
function httpGet(url, { timeout = 10000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    request(url, { method: 'GET', timeout, headers: { Accept: 'application/json', ...headers } }, (err, resp) => {
      if (err) return reject(new Error(err.message))
      try {
        resolve(typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body)
      } catch { reject(new Error('响应解析失败')) }
    })
  })
}

function validateUrl(url) {
  if (typeof url === 'string' && /^https?:\/\//.test(url)) return url
  throw new Error('无效URL')
}

function getSongId(info) {
  return (info.hash || info.songmid || info.id || info.rid || info.songId || '').toString()
}

function getQqSongId(info) {
  const mid = info.meta?.qq?.mid || info.meta?.mid || info.songmid || (typeof info.id === 'string' && !/^\d+$/.test(info.id) ? info.id : null)
  if (mid) return { type: 'mid', value: mid }
  const songid = info.meta?.qq?.songid || info.meta?.songid || info.id
  if (songid) return { type: 'songid', value: songid }
  return null
}

function qualityToLevel(q) {
  if (['flac', 'flac24bit', '24bit', 'hires', 'master'].includes(q)) return 'lossless'
  if (['320k', '192k'].includes(q)) return 'exhigh'
  return 'standard'
}

function cleanText(text) {
  if (!text) return ''
  return text.replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, '').replace(/[【】《》"""'''·,，。!！?？:：;；/\\|\-]/g, '').trim().toLowerCase()
}

function formatDuration(ms) {
  const sec = typeof ms === 'number' ? Math.floor(ms > 1000 ? ms / 1000 : ms) : 0
  if (sec <= 0) return '00:00'
  return `${Math.floor(sec / 60).toString().padStart(2, '0')}:${(sec % 60).toString().padStart(2, '0')}`
}

function buildSearchKeywords(info) {
  const kws = []
  if (info.singer) kws.push({ kw: `${info.name} ${info.singer}`, strict: true })
  if (info.albumName || info.album) kws.push({ kw: `${info.name} ${info.albumName || info.album}`, strict: true })
  kws.push({ kw: info.name, strict: false })
  return kws
}

function checkSongMatch(apiName, apiArtist, musicInfo) {
  const a = cleanText(apiName), b = cleanText(musicInfo.name || '')
  if (!a || !b || (!a.includes(b) && !b.includes(a))) return false
  const singer = cleanText(musicInfo.singer || '')
  if (singer) {
    const c = cleanText(apiArtist || '')
    if (c && !c.includes(singer) && !singer.includes(c)) return false
  }
  return true
}

// ========== Provider: CHKSZ (网易云) ==========
async function chkszGetUrl(info, quality) {
  const level = CHKSZ_LEVEL[quality] || 'standard'
  const levels = CHKSZ_FALLBACK[level] || ['standard']
  const id = getSongId(info)
  if (!id) throw new Error('缺少ID')
  for (const lv of levels) {
    try {
      const body = await httpGet(`${CHKSZ_API}/163_music?id=${id}&level=${lv}`, { headers: { Referer: 'https://cp.chksz.top/' } })
      if (body?.code === 200 && body.data?.url) return body.data.url
    } catch { continue }
  }
  throw new Error('CHKSZ失败')
}

// ========== Provider: 星海 (全平台) ==========
async function xinghaiGetUrl(platform, info, quality) {
  const source = XINGHAI_SRC[platform]
  const br = XINGHAI_BR[quality] || '320'
  const id = getSongId(info)
  if (!source || !id) throw new Error('参数缺失')
  const body = await httpGet(`${XINGHAI_API}&types=url&source=${source}&id=${encodeURIComponent(id)}&br=${br}`)
  return validateUrl(body?.url)
}

// ========== Provider: 溯音QQ ==========
async function suyinQQGetUrl(info, quality) {
  const qqId = getQqSongId(info)
  if (!qqId) throw new Error('缺少QQ歌曲ID')
  const startBr = SUYIN_QQ_BR[quality] || 5
  const brs = [...new Set([startBr, 4, 5, 7])]
  for (const br of brs) {
    try {
      const params = `key=${SUYIN_QQ_KEY}&type=json&br=${br}&n=1&${qqId.type}=${qqId.value}`
      const body = await httpGet(`${SUYIN_QQ_API}?${params}`)
      const url = body?.data?.music || body?.data?.url || extractUrlFromMsg(body?.data?.message || body?.message)
      if (url) return validateUrl(url)
    } catch { continue }
  }
  throw new Error('溯音QQ失败')
}

function extractUrlFromMsg(msg) {
  if (!msg) return null
  const m = msg.match(/https?:\/\/[^\s"'<>]+/)
  return m ? m[0] : null
}

// ========== Provider: 溯音163 ==========
async function suyin163GetUrl(info) {
  const id = getSongId(info)
  if (!id) throw new Error('缺少ID')
  const body = await httpGet(`${SUYIN_163_API}?id=${id}`)
  const data = Array.isArray(body?.data) ? body.data[0] : body?.data
  return validateUrl(data?.url)
}

// ========== Provider: 溯音酷我 (搜索式) ==========
async function suyinKwGetUrl(info, quality) {
  const br = SUYIN_KW_BR[quality] || 5
  for (const { kw, strict } of buildSearchKeywords(info)) {
    try {
      const body = await httpGet(`${SUYIN_KW_API}?msg=${encodeURIComponent(kw)}&n=1&br=${br}`)
      const url = body?.data?.url || extractUrlFromMsg(body?.data?.message || body?.message)
      if (url && (!strict || checkSongMatch(body?.data?.song || '', body?.data?.singer || '', info)))
        return validateUrl(url)
    } catch { continue }
  }
  throw new Error('溯音酷我失败')
}

// ========== Provider: 溯音咪咕 (搜索式) ==========
async function suyinMgGetUrl(info) {
  for (const { kw, strict } of buildSearchKeywords(info)) {
    try {
      const body = await httpGet(`${SUYIN_MG_API}?gm=${encodeURIComponent(kw)}&n=1&num=1&type=json`)
      if (body?.code === 200 && body?.music_url) {
        if (!strict || checkSongMatch(body.title || '', body.artist || '', info))
          return validateUrl(body.music_url)
      }
    } catch { continue }
  }
  throw new Error('溯音咪咕失败')
}

// ========== Provider: 模板URL (长青/念心) ==========
async function templateGetUrl(platform, info, quality, templates) {
  const tpl = templates[platform]
  if (!tpl) throw new Error('模板不支持该平台')
  const id = getSongId(info)
  if (!id) throw new Error('缺少ID')
  const level = qualityToLevel(quality)
  const url = tpl.replace('{id}', encodeURIComponent(id)).replace('{level}', level)
  const body = await httpGet(url)
  return validateUrl(body?.url || body?.data?.url || extractUrlFromMsg(typeof body === 'string' ? body : JSON.stringify(body)))
}

// ========== 回退链 ==========
const CHAINS = {
  wy: [
    { name: 'CHKSZ', fn: (si, q) => chkszGetUrl(si, q) },
    { name: '星海', fn: (si, q) => xinghaiGetUrl('wy', si, q) },
    { name: '溯音163', fn: (si, q) => suyin163GetUrl(si) },
    { name: '长青', fn: (si, q) => templateGetUrl('wy', si, q, CHANGQING) },
    { name: '念心', fn: (si, q) => templateGetUrl('wy', si, q, NIANXIN) },
  ],
  tx: [
    { name: '溯音QQ', fn: (si, q) => suyinQQGetUrl(si, q) },
    { name: '星海', fn: (si, q) => xinghaiGetUrl('tx', si, q) },
    { name: '长青', fn: (si, q) => templateGetUrl('tx', si, q, CHANGQING) },
    { name: '念心', fn: (si, q) => templateGetUrl('tx', si, q, NIANXIN) },
  ],
  kw: [
    { name: '星海', fn: (si, q) => xinghaiGetUrl('kw', si, q) },
    { name: '溯音酷我', fn: (si, q) => suyinKwGetUrl(si, q) },
    { name: '长青', fn: (si, q) => templateGetUrl('kw', si, q, CHANGQING) },
    { name: '念心', fn: (si, q) => templateGetUrl('kw', si, q, NIANXIN) },
  ],
  kg: [
    { name: '星海', fn: (si, q) => xinghaiGetUrl('kg', si, q) },
    { name: '长青', fn: (si, q) => templateGetUrl('kg', si, q, CHANGQING) },
    // v1.4.3: 移除「念心」—— kg 模板走酷我曲库替身（car-*.kuwo.cn），必被 PLATFORM_FOREIGN 判死，
    //   留着只会白占一个并发竞速位 + 一次探测预算（实测 726ms 后仍被拦）。
  ],
  mg: [
    { name: '星海', fn: (si, q) => xinghaiGetUrl('mg', si, q) },
    { name: '溯音咪咕', fn: (si, q) => suyinMgGetUrl(si) },
    { name: '长青', fn: (si, q) => templateGetUrl('mg', si, q, CHANGQING) },
    { name: '念心', fn: (si, q) => templateGetUrl('mg', si, q, NIANXIN) },
  ],
}

async function getUrlWithFallback(platform, songInfo, quality) {
  const chain = CHAINS[platform]
  if (!chain) throw new Error('不支持的平台')

  const key = `url_${platform}_${getSongId(songInfo)}_${quality}`
  const cached = cacheGet(key)
  if (cached) return cached

  // Phase 1: 前3个源并发竞速
  const concurrent = chain.slice(0, 3)
  try {
    const url = await Promise.any(concurrent.map(s => s.fn(songInfo, quality).then(validateUrl)))
    cacheSet(key, url)
    return url
  } catch {}

  // Phase 2: 剩余源顺序尝试
  for (const s of chain.slice(3)) {
    try {
      const url = validateUrl(await s.fn(songInfo, quality))
      cacheSet(key, url)
      return url
    } catch { continue }
  }

  throw new Error('所有音源均失败')
}

// ========== 事件处理 ==========
on(EVENT_NAMES.request, async ({ action, source, info }) => {
  try {
    switch (action) {
      case 'musicUrl': return await handleMusicUrl(source, info)
      case 'search': return await handleSearch(source, info)
      default: throw new Error('不支持的操作')
    }
  } catch (error) {
    console.error(`[非常刀] ${source} ${action} 错误:`, error.message)
    throw error
  }
})

async function handleMusicUrl(source, info) {
  if (!info?.musicInfo) throw new Error('需要歌曲信息')
  return await getUrlWithFallback(source, info.musicInfo, info.type || '128k')
}

// ========== 搜索 ==========
async function handleSearch(source, info) {
  if (!info?.keyword) throw new Error('需要搜索关键词')
  const keyword = info.keyword.trim()
  const limit = Math.min(info.limit || 20, 30)

  switch (source) {
    case 'wy': return await searchChksz(keyword, limit)
    case 'kw': return await searchKuwo(keyword, limit)
    case 'mg': return await searchMigu(keyword, limit)
    default: throw new Error('该平台不支持搜索')
  }
}

async function searchChksz(keyword, limit) {
  const body = await httpGet(`${CHKSZ_API}/163_search?keyword=${encodeURIComponent(keyword)}&limit=${limit}`, { headers: { Referer: 'https://cp.chksz.top/' } })
  if (body?.code !== 200) throw new Error('搜索失败')
  const items = Array.isArray(body.data) ? body.data : (body.data?.songs || [])
  if (!items.length) throw new Error('未找到相关歌曲')
  return items.slice(0, limit).map(s => ({
    name: s.name || '', singer: s.artists || '',
    albumName: typeof s.album === 'string' ? s.album : (s.album?.name || ''),
    id: s.id, source: 'wy', interval: formatDuration(s.duration),
    meta: { picture: s.picUrl || '', wy: { id: s.id, url_id: s.id, lyric_id: s.id } }
  }))
}

async function searchKuwo(keyword, limit) {
  const results = []
  for (let page = 1; results.length < limit && page <= 3; page++) {
    try {
      const body = await httpGet(`${SUYIN_KW_API}?msg=${encodeURIComponent(keyword)}&n=${page}`)
      const d = body?.data
      if (!d?.song) break
      results.push({
        name: d.song || '', singer: d.singer || '', albumName: d.album || '',
        id: d.rid || `kw_${Date.now()}_${page}`, source: 'kw',
        interval: formatDuration(d.duration || d.time),
        meta: { kw: { id: d.rid || d.id } }
      })
    } catch { break }
  }
  if (!results.length) throw new Error('未找到相关歌曲')
  return results
}

async function searchMigu(keyword, limit) {
  const results = []
  for (let page = 1; results.length < limit && page <= 3; page++) {
    try {
      const body = await httpGet(`${SUYIN_MG_API}?gm=${encodeURIComponent(keyword)}&n=${page}&num=1&type=json`)
      if (body?.code !== 200 || !body.title) break
      results.push({
        name: body.title || '', singer: body.artist || '', albumName: body.album || '',
        id: `mg_${Date.now()}_${page}`, source: 'mg', interval: body.duration || '00:00',
        meta: { mg: { id: body.id || '' } }
      })
    } catch { break }
  }
  if (!results.length) throw new Error('未找到相关歌曲')
  return results
}

// ========== 初始化 ==========
send(EVENT_NAMES.inited, {
  openDevTools: false,
  sources: {
    wy: { name: '网易云音乐', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k', '320k', 'flac', 'flac24bit'], defaultQuality: 'flac' },
    tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] },
    kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k', '320k', 'flac'] },
    kg: { name: '酷狗音乐', type: 'music', actions: ['musicUrl'], qualitys: ['128k', '320k', 'flac', 'flac24bit'] },
    mg: { name: '咪咕音乐', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k', '320k', 'flac'] },
  }
})

console.log('[非常刀] v4 已加载 - 网易/QQ/酷我/酷狗/咪咕 多源聚合')
})();
})();


/* ==================== 聚合包 v1.2.7 调度器（跨音源失效自动切换） ==================== */
(function () {
  var lx = globalThis.__LXCF;
  if (!lx) return;
  var REAL = lx.__real || lx;     // 真宿主，只在「注册 dispatch」与「上报 inited」时用
  var EV = lx.EVENT_NAMES || {};
  var S = globalThis.__lxSwitch;
  if (!S) return;
  var TAG = '[聚合音源 v1.4.8-lite]';

  // ---- 超时与直链校验配置 ----
  // v1.4.1（车机 A7870 / Android 13 实测调参）：
  //   总预算 9s = 单源 5s + 一批 4 源并发，够跑完两批再判死；切歌后 3s 内基本能出第一声。
  var PER_SOURCE_TIMEOUT_MS = 5000;  // 单个音源最大等待时间
  var GLOBAL_TIMEOUT_MS = 9000;      // 整次请求总超时上限（原 20s，车机上等于卡死）
  var CONCURRENCY = 4;               // 每批并发竞速的源数量
  var COOLDOWN_MS = 30 * 1000;       // 失败源冷却时长（原 5 分钟：一次误判锁死整段行车时间）
  var DEAD_LINK_COOLDOWN_MS = 10 * 1000;  // 探测判死的 dead link 走短冷却，避免误杀后长时间无源可用
  var FORCE_HTTPS = true;            // 直链一律升级 https，避免明文 http 被系统拦截
  var BLOCK_CLEARTEXT = true;        // v1.4.1：https 不通时不再回落 http（车机 targetSdk≥28 禁明文）
  var PROBE_ENABLED = true;          // 返回前对动态接口直链做小样本实测，避免把 4xx/HTML 交给播放器
  var PROBE_TIMEOUT_MS = 3000;       // 单条直链探测超时（只有超时放行：未证伪不阻塞播放）
  var AUDIO_EXT_RE = /\.(mp3|m4a|mp4|flac|aac|ogg|opus|wav|wma|ape|dsf|dff)$/i;

  // v1.4.3：音质越级护栏（调度层兜底）—— 子源忽略请求音质直接抛无损直链时判死该候选，
  //   避免车机 AVPlayer 因 flac 容器报 5400106。子源内部已加同款护栏，这里是跨子源最后一道。
  var LOSSLESS_QUALITY_OUT = { flac: 1, flac24bit: 1, hires: 1, atmos: 1, atmos_plus: 1, master: 1 };
  var LOSSLESS_EXT_OUT = /\.(flac|dsf|dff|ape|aif|aiff|wav)$/i;
  function isLosslessQuality(type) {
    return !!LOSSLESS_QUALITY_OUT[String(type || '').toLowerCase()];
  }
  // ===== v1.4.5：码率级音质护栏（禁降质 / 允升质）=====
  // 依据 probeUrl 的 Range 探测结果（Content-Range 全长）+ 曲目时长估算实际码率。
  // 允许向上：无损容器一律放行（含请求 320k 拿到 flac）；允许向下：不，严格低于请求档位即判负。
  var REQ_KBPS = { '128k': 128, '192k': 192, '320k': 320 };
  var MIN_BITRATE_RATIO = 0.85;
  // v1.4.5 策略开关：true=允许向上越级（flac/无损可采纳）；false=只收同档及以上的非无损
  var ALLOW_UPGRADE = true;   // 估算含容器/ID3 开销，留 15% 容差（320k 档下限 ≈272kbps）
  // v1.4.6：批内质量优选等待窗口（ms）。有损候选先挂起这么久等同批 flac，0 = 关闭优选、退回 v1.4.5 先到先得
  var QUALITY_WAIT_MS = 800;
  // ===== v1.4.7：八档逐档优选 + 兜底降档 =====
  // 诉求：优先按宿主所选档位取链 -> 整轮确实拿不到才降档兜底（降档也取已见最优）-> 升档始终允许。
  //   ALLOW_FALLBACK=false 时退回 v1.4.6 的「降档一律判死、整轮失败即报错」行为。
  var ALLOW_FALLBACK = true;
  var FALLBACK_POOL_MAX = 6;
  // 兜底时对池内「无码率线索」的候选按需探测一次再择优（只在真要降档时发生，1.2s 上限）
  var FALLBACK_PROBE = true;
  // 八档名义码率：有损档用于判死；无损档仅用于同容器内的规格比较，不作判死依据
  var TIER_KBPS = {
    '128k': 128, '192k': 192, '320k': 320,
    'flac': 900, 'flac24bit': 1500, 'hires': 1600,
    'atmos': 1000, 'atmos_plus': 1200, 'master': 1800
  };
  function intervalSec(info) {
    var iv = info && info.musicInfo && info.musicInfo.interval;
    if (typeof iv === 'number' && iv > 0) return iv;
    if (typeof iv === 'string' && iv) {
      var str = iv.trim();
      // v1.4.5a：兼容纯秒数字符串（"309"）与 mm:ss / hh:mm:ss 两种宿主格式
      if (/^\d+(\.\d+)?$/.test(str)) return Math.round(parseFloat(str));
      var p = str.split(':').map(function (x) { return parseInt(x, 10); });
      if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1])) return p[0] * 60 + p[1];
      if (p.length === 3 && !isNaN(p[0]) && !isNaN(p[1]) && !isNaN(p[2])) return p[0] * 3600 + p[1] * 60 + p[2];
    }
    return 0;
  }
  function estKbps(info, probe) {
    var len = (probe && probe.totalLen) || 0;
    var sec = intervalSec(info);
    if (!len || !sec) return 0;
    return Math.round((len * 8) / 1000 / sec);
  }
  // 直链里的码率线索（酷狗/酷我/QQ 的 CDN 常见 _320 / 320k / 128 字样）。
  // 无损档命中降档候选时不再额外花一次探测，用后缀估码率供兜底池择优；估不到记 0（同分取先到）。
  function kbpsFromUrl(url) {
    var s = String(url || '');
    var m = s.match(/(?:^|[^0-9])(32[0-9]|19[0-9]|12[0-9])\s*k?bps/i) ||
            s.match(/[_\-\.](32[0-9]|19[0-9]|12[0-9])(?:[_\-\.]|$)/);
    return m ? parseInt(m[1], 10) : 0;
  }
  // 返回 null 表示放行；返回字符串表示档位不足的原因
  function detectDowngrade(info, url, probe) {
    var type = String((info && info.type) || '').toLowerCase();
    var pathOnly = String(url || '').split('?')[0];
    var losslessUrl = LOSSLESS_EXT_OUT.test(pathOnly) || !!(probe && probe.lossless);
    if (isLosslessQuality(type)) {
      // v1.4.7：无损档（flac/flac24bit/hires/atmos/atmos_plus/master）只认同容器无损；
      //   有损候选一律记为降档 —— 不再直接判死整轮，交由兜底池在全轮无无损时择优顶上
      return losslessUrl ? null : 'lossless-requested';
    }
    if (losslessUrl) return ALLOW_UPGRADE ? null : 'no-upgrade';   // 向上越级（flac/无损）默认允许，ALLOW_UPGRADE=false 时同档严选
    var need = REQ_KBPS[type] || TIER_KBPS[type];
    if (!need) return null;
    var kbps = estKbps(info, probe);
    if (!kbps) return null;                            // 证据不足（无长度/无时长）→ 未证伪，放行
    if (kbps < need * MIN_BITRATE_RATIO) {
      var sec = intervalSec(info), len = (probe && probe.totalLen) || 0;
      return kbps + 'kbps(len=' + len + ',sec=' + sec + ')<' + Math.round(need * MIN_BITRATE_RATIO);
    }
    return null;
  }
  function overGradeLossless() { return false; }        // v1.4.5 保留旧名占位，不再单独拦无损

  // 在线存活校验后确认整体失效的平台（当前为空，mg 已复测可用，改由 SOURCE_PLATFORM_DROP 逐源控制）
  var DROP_PLATFORMS = {};

  // 下标必须等于子源序号(__lxSwitch.__cur)：被剔除的源保留空对象占位，严禁重排
  var SOURCE_PLATFORM_DROP = [
    { }, // 0 星海音乐源（v1.4.8 已删除：后端 yy.zddyr.top 域名不可解析，token 取不到）
    { }, // 1 已剔除(混淆块)
    { }, // 2 已剔除(混淆块)
    { "kg": 1, "mg": 1 }, // 3 K×H测试 v1.5.0：wy/tx/kw 已补齐实测可用后端；kg/mg 全平台无源(酷狗需 ssa 签名、咪咕通道全挂)
    { }, // 4 已剔除(混淆块)
    { }, // 5 已剔除(混淆块)
    { }, // 6 lx-animemusic（v1.4.8 已删除：后端固定 500/获取URL失败，v1 已停更）
    { }, // 7 已剔除(混淆块)
    { "kw": 1 }, // 8 𝖧౿ᥣᥣ𝗈 Ԝ𝗈𝗋ᥣᑯ wy/tx/kg/mg 完整；kw 直链异常
    { "kw": 1, "mg": 1 }, // 9 HYWmusic_公益版 wy/tx/kg 完整；mg 超时
    { }, // 10 已剔除(混淆块)
    { "kg": 1, "mg": 1 }, // 11 轻量音源（四平台多源并行） wy/tx/kw 完整；mg 未找到链接
    { "kg": 1, "kw": 1, "tx": 1 }, // 12 Hei Music聚合源 wy/mg 完整；tx 为试听
    { }, // 13 已剔除(混淆块)
    { "kg": 1, "mg": 1, "tx": 1 }, // 14 溯音音源 wy/kw 完整；mg 未找到链接
    { }, // 15 已剔除(混淆块)
    { }, // 16 已剔除(混淆块)
    { }, // 17 已剔除(混淆块)
    { }, // 18 已剔除(混淆块)
    { }, // 19 已剔除(混淆块)
    { }, // 20 已剔除(混淆块)
    { "kg": 1, "mg": 1, "tx": 1 }, // 21 非常刀 wy/kw 完整（v1.4.1 放开 kw：实测 4/5 出真音频，原为误禁）
    { }, // 22 已剔除(混淆块)
    { }, // 23 已剔除(混淆块)
  ];
  S.drop = SOURCE_PLATFORM_DROP;

  // 取实时 handler 列表：兼容层 __LXCF 收集了所有源注册的 handler（不依赖宿主扩展能力）
  function handlerEntries() {
    var f = globalThis.__LXCF;
    var arr = (f && f.__handlers) ? f.__handlers : [];
    return arr;
  }
  function currentHandlers() {
    var src = handlerEntries(), out = [];
    for (var i = 0; i < src.length; i++) out.push(src[i].fn);
    return out;
  }

  function pickUrl(v) {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object') {
      if (typeof v.url === 'string') return v.url;
      if (typeof v.data === 'string') return v.data;
      if (v.data && typeof v.data.url === 'string') return v.data.url;
    }
    return '';
  }
  // v1.4.2：播放页/详情页 URL 不是音频流（子源回显入参或搜索失败时会出现，例如
  //   www.kugou.com/song/#hash=xxx、y.qq.com/n/ryqq/songDetail/<mid>、music.163.com/song?id=）
  var PAGE_URL_RE_OUT = /(kugou\.com\/song\/#|kugou\.com\/mixsong|y\.qq\.com\/n\/ryqq\/songDetail|music\.163\.com\/song\?id=|kuwo\.cn\/play_detail|music\.migu\.cn\/v3\/music\/song\/)/i;

  // v1.4.2：跨平台冒充拦截 —— 例如请求 kg 却拿回 car-lv.kuwo.cn 的链接（酷我曲库替身）。
  //   只黑名单其它平台的官方域，第三方自建反代域照常放行（交给 probeUrl 实测），避免误杀活源。
  var PLATFORM_FOREIGN = {
    kg: /(^|\.)(kuwo\.cn|163\.com|qq\.com|migu\.cn)$/i,
    kw: /(^|\.)(kugou\.com|163\.com|qq\.com|migu\.cn)$/i,
    wy: /(^|\.)(kugou\.com|kuwo\.cn|qq\.com|migu\.cn)$/i,
    tx: /(^|\.)(kugou\.com|kuwo\.cn|163\.com|migu\.cn)$/i,
    mg: /(^|\.)(kugou\.com|kuwo\.cn|163\.com|qq\.com)$/i
  };
  function foreignPlatform(source, url) {
    var re = PLATFORM_FOREIGN[source];
    if (!re) return false;
    var m = String(url).match(/^https?:\/\/([^\/:]+)/i);
    if (!m) return false;
    return re.test(m[1].toLowerCase());
  }

  function isValidUrl(url) {
    if (typeof url !== 'string' || !url) return false;
    if (!/^https?:\/\//i.test(url)) return false;
    if (PAGE_URL_RE_OUT.test(url)) return false;
    if (/(^|\/)(404|403|error|null|undefined|failed|invalid)/i.test(url)) return false;
    // 加密格式(mgg/mflac/mmp4)无法被内置播放器解码，视为无效直链继续切换下一源
    if (/\.(mgg|mflac|mflac0|mmp4|qmcflac|qmc0|qmc3)(\?|$)/i.test(url)) return false;
    return url.length <= 10000;
  }
  function withTimeout(promise, ms) {
    return Promise.race([
      Promise.resolve(promise),
      new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('timeout(' + ms + 'ms)')); }, ms);
      })
    ]);
  }

  // 直链实测：Range 取 256 字节，识别 4xx/5xx、HTML/JSON 伪直链与文本型 502 页。
  // v1.4.1 放行规则修正：只有「探测超时」放行（未证伪，不阻塞出声）；
  //   err / Promise rejected / throw 一律判死 —— 原实现把网络层失败也当成功，
  //   导致返回 502 文本或域名不可达的假源抢占 rank，正是「切歌反复同一首」的根因之一。
  function probeUrl(url) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(ok, reason, lossless, totalLen) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: ok, reason: reason, lossless: !!lossless, totalLen: totalLen || 0 });
      }
      var timer = setTimeout(function () { finish(true, 'probe timeout(pass)'); }, PROBE_TIMEOUT_MS);
      try {
        var r = lx.request(url, {
          method: 'GET',
          headers: { 'Range': 'bytes=0-255', 'User-Agent': 'LX-Music-Mobile' },
          timeout: PROBE_TIMEOUT_MS
        }, function (err, resp, respBody) {
          if (err) return finish(false, 'probe err:' + (err && err.message || err));
          var st = resp && (resp.statusCode != null ? resp.statusCode : resp.status);
          var h = (resp && resp.headers) || {};
          var ct = String(h['content-type'] || h['Content-Type'] || '');
          if (st === 403 || st === 404 || st === 410 || st === 500 || st === 502 || st === 503 || st === 504) {
            return finish(false, 'http ' + st);
          }
          if (/text\/html|application\/json|text\/plain|text\/xml/i.test(ct)) {
            return finish(false, 'content-type ' + ct);
          }
          // 体首字节嗅探：假直链常见返回 "<html" 或 '{"code":502' 之类的文本，却挂着音频 content-type
          var body = (typeof respBody === 'string' && respBody) ? respBody
            : (resp && typeof resp.body === 'string' ? resp.body : '');
          var head = body.replace(/^\uFEFF/, '').replace(/^\s+/, '').slice(0, 24);
          if (head && (/^</.test(head) || /^\{/.test(head) || /^(\[|null|undefined|error)/i.test(head))) {
            return finish(false, 'body is text: ' + head.replace(/\s+/g, ' ').slice(0, 40));
          }
          // v1.4.5：解析真实全长（206 走 Content-Range 的 /总长，200 走 Content-Length），供码率估算
          var cr = String(h['content-range'] || h['Content-Range'] || '');
          var mcr = cr.match(/\/\s*(\d+)\s*$/);
          var totalLen = mcr ? parseInt(mcr[1], 10) : (parseInt(h['content-length'] || h['Content-Length'] || 0, 10) || 0);
          if (!(totalLen > 0)) totalLen = 0;
          // 容器魔数嗅探：动态接口直接回 fLaC 容器时打标（v1.4.5 起视为「向上」，放行）
          return finish(true, 'ok(' + st + ')', /^fLaC/.test(head), totalLen);
        });
        if (r && r.promise && typeof r.promise.then === 'function') {
          r.promise.then(null, function (e) { finish(false, 'probe rejected:' + (e && e.message || e)); });
        }
      } catch (e) {
        finish(false, 'probe throw:' + (e && e.message || e));
      }
    });
  }

  S.rank = S.rank || {};   // 平台 -> 上次成功命中的源索引
  S.cool = S.cool || {};   // '平台:源索引' -> 冷却截止时间戳
  S.tls = S.tls || {};     // host -> 是否支持 https

  function _pickCandidates(source) {
    var handlers = currentHandlers();
    var entries = handlerEntries();
    var primary = [], backup = [], now = Date.now();
    var pref = (S.rank[source] != null) ? S.rank[source] : -1;
    for (var i = 0; i < handlers.length; i++) {
      var _s = (entries[i] && entries[i].src != null) ? entries[i].src : i;
      var _d = (S.drop && S.drop[_s]) || null;
      if (_d && _d[source]) continue;
      var key = source + ':' + _s;
      var item = { h: handlers[i], src: _s, key: key, i: i };
      if (S.cool[key] && S.cool[key] > now) backup.push(item);
      else primary.push(item);
    }
    function cmp(a, b) {
      if (a.src === pref && b.src !== pref) return -1;
      if (b.src === pref && a.src !== pref) return 1;
      return a.i - b.i;
    }
    primary.sort(cmp);
    backup.sort(cmp);
    return primary.concat(backup);
  }

  function _runBatch(batch, action, source, info, errors, ctx) {
    // v1.4.7：ctx 携带兜底降档池；缺省时退化为原行为
    function pushLow(item) {
      if (!ALLOW_FALLBACK) return;
      if (ctx && typeof ctx.pushLow === 'function') ctx.pushLow(item);
    }
    return new Promise(function (resolve, reject) {
      var pending = batch.length;
      var done = false;
      // ===== v1.4.6：批内质量优选（flac 优先，同批取最优）=====
      // 原逻辑批内任一候选通过护栏就立刻返回：320k mp3 先到就把机会吃掉，明明同批别的源能给 flac。
      // 现逻辑：有损候选先挂起 QUALITY_WAIT_MS，窗口内若有 flac/更优候选到达则改用它，
      //   窗口耗尽才回落到已收到的最高分候选；无损候选到达立即收网（已是可达上限，不必等）。
      var best = null;          // { url, score, tag, c, note }
      var winTimer = null;
      function scoreOf(url, probe) {
        var path = String(url || '').split('?')[0];
        var isLL = LOSSLESS_EXT_OUT.test(path) || !!(probe && probe.lossless);
        var kbps = 0;
        if (probe && probe.totalLen) {
          var _sec = intervalSec(info);
          if (_sec) kbps = Math.round((probe.totalLen * 8) / 1000 / _sec);
        }
        return isLL ? (1000000 + kbps) : kbps;   // 无损一律压过任何有损候选
      }
      function settleBest() {
        if (done) return;
        done = true;
        if (winTimer) { try { clearTimeout(winTimer); } catch (e) {} winTimer = null; }
        if (!best) return reject(new Error('batch failed'));
        S.rank[source] = best.c.src;
        if (S.cool[best.c.key]) delete S.cool[best.c.key];
        console.log(TAG + ' ' + action + '/' + source + ' 命中: ' + best.tag + best.note +
          ' [请求 ' + String((info && info.type) || '?') + ' / 实得 ' +
          (best.score >= 1000000 ? '无损' : ((best.score || 0) + 'kbps')) + ']' +
          ' -> ' + String(best.url).slice(0, 140));
        resolve(best.url);
      }
      if (!pending) return reject(new Error('empty batch'));

      // 明文 http -> https 升级：先查 host 缓存，未缓存则实测一次 TLS 可用性
      // v1.4.1（车机 A7870 / Android 13，targetSdk≥28）：系统默认禁止明文流量，
      //   原「https 不通就回落 http」等于把必挂的链接交给播放器（AVPlayer 报 5400106 / 直接静音）。
      //   现改为 BLOCK_CLEARTEXT 生效时直接判死该候选，把预算让给其他源。
      function finalize(c, tag, url, pr) {
        if (!FORCE_HTTPS || !/^http:\/\//i.test(url)) return ok(c, tag, url, '', pr);
        var host = String(url).replace(/^http:\/\//i, '').split('/')[0];
        var known = S.tls[host];
        if (known === true) return ok(c, tag, String(url).replace(/^http:/i, 'https:'), '(https)', pr);
        if (known === false) {
          if (BLOCK_CLEARTEXT) return fail(c, tag, 'cleartext blocked(' + host + ' 无 https，车机禁明文)');
          return ok(c, tag, url, '(http-fallback)', pr);
        }
        var httpsUrl = String(url).replace(/^http:/i, 'https:');
        probeUrl(httpsUrl).then(function (pr) {
          S.tls[host] = !!(pr && pr.ok);
          if (pr && pr.ok) return ok(c, tag, httpsUrl, '(https)', pr);
          console.log(TAG + ' ' + tag + ' https 不通: ' + host + (BLOCK_CLEARTEXT ? ' → 按明文限制判死' : ' → 保留 http'));
          if (BLOCK_CLEARTEXT) return fail(c, tag, 'cleartext blocked(' + host + ' https 不通，车机禁明文)');
          return ok(c, tag, url, '(http-fallback)', pr);
        }, function () {
          S.tls[host] = false;
          if (BLOCK_CLEARTEXT) return fail(c, tag, 'cleartext blocked(' + host + ' https 探测异常)');
          return ok(c, tag, url, '(http-fallback)', pr);
        });
      }

      function ok(c, tag, url, note, probe) {
        if (done) return;
        var sc = scoreOf(url, probe);
        if (!best || sc > best.score) best = { url: url, score: sc, tag: tag, c: c, note: note };
        // 无损 / 请求本就是无损档 / 优选已关闭 → 立即收网
        if (sc >= 1000000 || isLosslessQuality(info && info.type) || !(QUALITY_WAIT_MS > 0)) return settleBest();
        // 本批候选已全部返回（成败都算）→ 不再空等窗口，直接用当前最高分
        // （kg 这类整批都拿不到 flac 的平台，避免每首歌白付一个窗口延迟）
        if (--pending <= 0) return settleBest();
        // 有损达标候选：留出一小段窗口等同批更优（flac）候选，避免先到先得吃下 mp3
        if (!winTimer) {
          winTimer = setTimeout(settleBest, QUALITY_WAIT_MS);
          console.log(TAG + ' ' + tag + ' 有损候选挂起 ' + QUALITY_WAIT_MS + 'ms 等无损: ' + String(url).slice(0, 90));
        }
      }
      function fail(c, tag, msg) {
        // v1.4.1：探测/校验判死的 dead link 走短冷却（10s），其余失败 30s
        var shortDead = /^dead link|^invalid url|^cleartext blocked|^over-grade/.test(String(msg));
        S.cool[c.key] = Date.now() + (shortDead ? DEAD_LINK_COOLDOWN_MS : COOLDOWN_MS);
        errors.push(tag + ': ' + msg);
        if (done) return;
        if (--pending <= 0) {
          if (best) return settleBest();   // v1.4.6：本批已有达标候选但没等到更优 → 用它兜底
          done = true; reject(new Error('batch failed'));
        }
      }
      batch.forEach(function (c) {
        var tag = 'source#src' + c.src;
        var p;
        try {
          p = withTimeout(Promise.resolve(c.h.call(lx, { action: action, source: source, info: info })), PER_SOURCE_TIMEOUT_MS);
        } catch (e) {
          return fail(c, tag, e && e.message || e);
        }
        Promise.resolve(p).then(function (res) {
          if (done) return;
          var url = pickUrl(res);
          if (!isValidUrl(url)) {
            return fail(c, tag, 'invalid url(' + String(url || res).slice(0, 80) + ')');
          }
          // v1.4.2：跨平台冒充判死（kg 拿到酷我 CDN 等）→ 该候选失败，继续降级下一个源
          if (foreignPlatform(source, url)) {
            console.log(TAG + ' ' + tag + ' 跨平台冒充拦截: ' + source + ' <- ' + String(url).slice(0, 90));
            return fail(c, tag, 'cross-platform url(' + source + ' got ' + String(url).slice(0, 80) + ')');
          }
          var _pathOnly = String(url).split('?')[0];
          // v1.4.7：无损直链＝同档或向上越级，直接放行，不必再探测（省一次网络往返）
          if (LOSSLESS_EXT_OUT.test(_pathOnly)) {
            return finalize(c, tag, url);
          }
          // v1.4.7 修复：无损档却拿到有损直链。v1.4.6 此处是「|| isLosslessQuality(...)」直接放行，
          //   等于选 flac/hires 档时谁先到谁赢（常吃下 128k mp3），护栏形同虚设。
          //   现改为记入降档兜底池后继续找无损候选；只有整轮所有源都拿不到无损时才由兜底池顶上。
          if (isLosslessQuality(info && info.type)) {
            pushLow({ c: c, tag: tag, url: url, kbps: kbpsFromUrl(url), lossless: false, why: 'lossless-requested' });
            return fail(c, tag, 'downgrade(lossless-requested)');
          }
          // 其余一律实测：既判存活，也取真实全长估码率，严格禁止向下降级
          probeUrl(url).then(function (pr) {
            if (!pr.ok) return fail(c, tag, 'dead link(' + pr.reason + ')');
            var _dg = detectDowngrade(info, url, pr);
            if (_dg) {
              console.log(TAG + ' ' + tag + ' 降质直链拦截: ' + String((info && info.type) || '?') + ' ' + _dg + ' <- ' + String(url).slice(0, 90));
              pushLow({ c: c, tag: tag, url: url, kbps: estKbps(info, pr) || kbpsFromUrl(url), lossless: false, why: _dg });
              return fail(c, tag, 'downgrade(' + _dg + ')');
            }
            return finalize(c, tag, url, pr);
          }, function () {
            return ok(c, tag, url, '(probe-skip)');
          });
        }, function (err) {
          fail(c, tag, err && err.message || err);
        });
      });
    });
  }

  // v1.6.3 出口门禁：部分直达通道会绕过长度校验（实测 kw 320k 把 car-*.kuwo.cn 的
  // 11 秒 / 0.18MB 试听片段直接出链）。所有音乐链统一按「时长 × 码率下限」复核一次：
  // HEAD 拿不到长度再用 Range 取总长；探测失败放行，只拒绝明确短片段。
  function guardUrl(url, data) {
    if (!data || data.action !== 'musicUrl' || typeof url !== 'string') return Promise.resolve(url);
    var mi = (data.info && data.info.musicInfo) || {};
    var seconds = mi.interval || mi.duration || 0;
    if (typeof seconds === 'string' && seconds.indexOf(':') >= 0) {
      seconds = seconds.split(':').reduce(function (a, b) { return a * 60 + Number(b); }, 0) || 0;
    }
    seconds = Number(seconds) || 0;
    if (seconds > 10000) seconds = seconds / 1000;
    var minimum = Math.max(128000, seconds * 3000);
    function probe(method, extra) {
      return new Promise(function (resolve) {
        try {
          lx.request(url, { method: method, headers: Object.assign({ 'User-Agent': 'lx-music-desktop/2.12.6' }, extra || {}) }, function (err, res) {
            if (err || !res || [200, 206].indexOf(Number(res.statusCode)) < 0) return resolve(0);
            var h = res.headers || {};
            var pick = function (k) { return h[k] || h[k.toLowerCase()] || ''; };
            var cr = String(pick('content-range') || '');
            resolve(Number(cr ? cr.split('/')[1] : pick('content-length')) || 0);
          });
        } catch (e) { resolve(0); }
      });
    }
    return probe('HEAD', null).then(function (total) {
      return total > 0 ? total : probe('GET', { Range: 'bytes=0-15' });
    }).then(function (total) {
      if (total > 0 && total < minimum) {
        console.log(TAG + ' musicUrl 出口拦截短片段: ' + total + 'B < ' + minimum + 'B ' + String(url).slice(0, 120));
        throw new Error('音源返回的是短片段或提示音，已拒绝');
      }
      return url;
    });
  }

  function dispatch(data) {
    // lyric 前置：24 个子源都没有 lyric 能力，先走内置歌词引擎，空结果再回落多源竞速
    if (data && data.action === 'lyric' && typeof globalThis.__lxLyric === 'function') {
      var lp = null;
      try {
        lp = globalThis.__lxLyric(data);
      } catch (e) {
        S.lyricMiss++;
        console.log(TAG + ' 歌词引擎异常，回落多源: ' + (e && e.message || e));
      }
      if (lp && typeof lp.then === 'function') {
        return lp.then(function (res) {
          if (res && res.lyric) {
            S.lyricHit++;
            console.log(TAG + ' 歌词命中 ' + data.source + ' <- ' + (res.from || '?') + ' (' + res.lyric.length + ' 字符)');
            return res;
          }
          S.lyricMiss++;
          console.log(TAG + ' 歌词引擎空结果(' + (data.source || '?') + ')，回落多源');
          return dispatchMulti(data);
        }, function (e) {
          S.lyricMiss++;
          console.log(TAG + ' 歌词引擎失败(' + (data.source || '?') + '): ' + (e && e.message || e) + '，回落多源');
          return dispatchMulti(data);
        });
      }
    }
    return dispatchMulti(data).then(function (u) {
      return guardUrl(u, data);
    });
  }

  function dispatchMulti(data) {
    var action = data && data.action;
    var source = data && data.source;
    var info = data && data.info;
    if (!source || !info) {
      return Promise.reject(new Error('invalid request data (source/info missing)'));
    }
    var errors = [];
    var totalStart = Date.now();
    var list;
    try {
      list = _pickCandidates(source);
    } catch (e) {
      return Promise.reject(e);
    }
    if (!list.length) {
      return Promise.reject(new Error('no handler registered (handlers=' + currentHandlers().length + ')'));
    }
    var idx = 0;
    // ===== v1.4.7 兜底降档池 =====
    // 本轮所有「档位不足被判死」的候选进池；严格阶段全灭 / 总超时前，从池里择优降档出链。
    // 优序：无损 > 码率高 > 先到；命中后清该源冷却并把 rank 记到它身上。
    var lowPool = [];
    var ctxLow = {
      pushLow: function (item) {
        if (!ALLOW_FALLBACK || !item || !item.url) return;
        lowPool.push(item);
        if (lowPool.length > FALLBACK_POOL_MAX * 4) {
          lowPool.sort(function (a, b) {
            return (b.lossless ? 1 : 0) - (a.lossless ? 1 : 0) || (b.kbps || 0) - (a.kbps || 0);
          });
          lowPool.length = FALLBACK_POOL_MAX;
        }
      }
    };
    function cmpLow(a, b) {
      return (b.lossless ? 1 : 0) - (a.lossless ? 1 : 0) || (b.kbps || 0) - (a.kbps || 0);
    }
    function emitFallback(b, reason) {
      if (!b || !b.url) return null;
      try { S.rank[source] = b.c.src; } catch (e) {}
      if (S.cool[b.c.key]) delete S.cool[b.c.key];
      console.log(TAG + ' ' + action + '/' + source + ' 兜底降档出链(' + (b.why || 'pool') + '/' + reason + '): ' +
        b.tag + ' ' + (b.kbps ? b.kbps + 'kbps' : 'kbps?') + ' 池内 ' + lowPool.length + ' 条 -> ' + String(b.url).slice(0, 140));
      return b.url;
    }
    // 兜底出链：先排序；池内仍有「码率未知」的候选时补探测一次再排（避免 flac 档全灭时抓到 128k 而非 320k）
    function pickFallback(reason) {
      if (!ALLOW_FALLBACK || !lowPool.length) return Promise.resolve(null);
      lowPool.sort(cmpLow);
      var unknown = [];
      for (var ui = 0; ui < lowPool.length && unknown.length < FALLBACK_POOL_MAX; ui++) {
        if (!lowPool[ui].lossless && !lowPool[ui].kbps) unknown.push(lowPool[ui]);
      }
      if (!FALLBACK_PROBE || !unknown.length) return Promise.resolve(emitFallback(lowPool[0], reason));
      var tasks = unknown.map(function (x) {
        var p = Promise.resolve(probeUrl(x.url)).then(function (pr) {
          if (pr && pr.ok) x.kbps = x.kbps || estKbps(info, pr);
        }, function () {});
        var guard = new Promise(function (r) { setTimeout(r, 1200); });
        return Promise.race([p, guard]).then(null, function () {});
      });
      return Promise.all(tasks).then(function () {
        lowPool.sort(cmpLow);
        return emitFallback(lowPool[0], reason + '+probe');
      });
    }
    function tryNext() {
      if (Date.now() - totalStart > GLOBAL_TIMEOUT_MS) {
        return pickFallback('timeout').then(function (fbT) {
          if (fbT) return fbT;
          throw new Error('all sources timeout, errors: ' + errors.join('; '));
        });
      }
      if (idx >= list.length) {
        return pickFallback('exhausted').then(function (fbE) {
          if (fbE) return fbE;
          throw new Error('all sources failed [' + action + '/' + source + ']: ' + errors.join('; '));
        });
      }
      var batch = list.slice(idx, idx + CONCURRENCY);
      idx += CONCURRENCY;
      return _runBatch(batch, action, source, info, errors, ctxLow).catch(function () {
        return tryNext();
      });
    }
    return tryNext();
  }

  // 注册：直接占用宿主唯一的 request 槽位（官方 preload 与鸿蒙 preload 都是单槽位），
  // 由 dispatch 在本包全部 handler 之间竞速/降级，不依赖 registerRouter / getHandlers。
  var routerMode = 'none';
  try {
    var rp = REAL.on ? REAL.on.call(REAL, EV.request, dispatch) : null;
    if (rp && typeof rp.then === 'function') rp.then(null, function () {});
    routerMode = 'native-on';
    S.routerInstalled = true;
  } catch (e) {
    console.log(TAG + ' 注册 request handler 失败: ' + (e && e.message || e));
  }

  // ===== v1.4.7：八档声明（鸿蒙拓展音质）=====
  // 鸿蒙洛雪基础四档 128K/320K/FLAC/24Bit，开启拓展音质后追加 Hi-Res / 全景声 / 全景声+ / 母带。
  // 若 inited 里不声明这些档位，宿主可能根本不把对应 type 下发到脚本，逐档优选就无从谈起。
  // 声明≠保证：仍按「优先档位 -> 兜底降档」执行，拿不到母带时给同容器无损或降档有损。
  // 若某设备选到未声明档位后出现音质设置被重置，把 DECLARE_EX_QUALITY 置 false 即可回退。
  var DECLARE_EX_QUALITY = true;
  var EX_QUALITYS = ['flac24bit', 'hires', 'atmos', 'atmos_plus', 'master'];
  S.decorateQualitys = function (sourcesTable) {
    if (!DECLARE_EX_QUALITY || !sourcesTable || typeof sourcesTable !== 'object') return;
    for (var pk in sourcesTable) {
      if (!Object.prototype.hasOwnProperty.call(sourcesTable, pk)) continue;
      var ent = sourcesTable[pk];
      if (!ent || !Array.isArray(ent.qualitys) || !ent.qualitys.length) continue;
      for (var qi = 0; qi < EX_QUALITYS.length; qi++) {
        if (ent.qualitys.indexOf(EX_QUALITYS[qi]) < 0) ent.qualitys.push(EX_QUALITYS[qi]);
      }
    }
  };
  if (S.sources) S.decorateQualitys(S.sources);

  // ---- 统一上报合并后的平台表（子源的 inited 已被兼容层吸收，这里只发一次真 inited）----
  var handlers = currentHandlers();
  var pkeys = [];
  for (var k in S.sources) { if (Object.prototype.hasOwnProperty.call(S.sources, k)) pkeys.push(k); }
  if (handlers.length > 0 && pkeys.length > 0 && !S.reported) {
    try {
      var sp = REAL.send.call(REAL, EV.inited, { status: true, openDevTools: false, sources: S.sources });
      if (sp && typeof sp.then === 'function') sp.then(null, function (e) {
        console.log(TAG + ' 上报 inited 被宿主拒绝(可忽略): ' + (e && e.message || e));
      });
      S.reported = true;
    } catch (e) {
      console.log(TAG + ' 上报 inited 失败(可忽略): ' + (e && e.message || e));
    }
  } else {
    console.log(TAG + ' 未收集到音源(handlers=' + handlers.length + ', 平台=' + pkeys.length + ')，跳过 inited 上报');
  }

  console.log(TAG + ' 已加载 ' + handlers.length + ' 个 handler, 平台: ' + pkeys.join('/') + ', 注册: ' + routerMode +
    ', 单源超时 ' + (PER_SOURCE_TIMEOUT_MS / 1000) + 's, 总超时 ' + (GLOBAL_TIMEOUT_MS / 1000) + 's' +
    ', 并发 ' + CONCURRENCY + ', 冷却 ' + (COOLDOWN_MS / 1000) + 's/' + (DEAD_LINK_COOLDOWN_MS / 1000) + 's' +
    ', 探测 ' + (PROBE_TIMEOUT_MS / 1000) + 's, 禁明文 ' + (BLOCK_CLEARTEXT ? 'on' : 'off') +
    ', 兜底降档 ' + (ALLOW_FALLBACK ? 'on' : 'off') + ', 八档声明 ' + (DECLARE_EX_QUALITY ? 'on' : 'off') +
    ', DEAD短路 ' + (S.__reqDead || 0));
})();

/* ==================== v1.2.8 内置歌词引擎 ====================
 * 职责：把 lyric 请求翻译成歌词获取动作。
 * 链路：平台官方接口 → 酷狗同曲跨平台 → LRCLIB 搜素兜底。
 * 每个请求 6s 超时（搜索类 5s），任何异常一律 reject 交给上层回落多源。
 * 返回洛雪标准结构 { lyric, tlyric }（tlyric 仅 wy 平台提供）。
 * ============================================================ */
(function () {
  var TAG = '[歌词引擎 v1.2.8]';
  var lx = globalThis.__LXCF;
  if (!lx || typeof lx.request !== 'function') {
    console.log(TAG + ' 宿主无 lx.request，跳过');
    return;
  }
  var request = lx.request;
  var TIMEOUT = 6000;
  var TIMEOUT_SEARCH = 5000;
  var UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
  var UA_MOB = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
  var LRCLIB_UA = 'lx-music-aggregate/1.2.8 (https://github.com/lyswhut/lx-music-desktop)';

  function req(url, headers, timeout) {
    return new Promise(function (resolve, reject) {
      var done = false;
      function ok(resp) { if (done) return; done = true; resolve(resp || {}); }
      function bad(e) { if (done) return; done = true; reject(e || new Error('request failed')); }
      try {
        var r = request(url, { method: 'GET', headers: headers || {}, timeout: timeout || TIMEOUT }, function (err, resp) {
          if (err) bad(err); else ok(resp);
        });
        if (r && typeof r.then === 'function') r.then(ok, bad);
      } catch (e) { bad(e); }
    });
  }

  function bodyJson(resp) {
    var b = resp && resp.body;
    if (b && typeof b === 'object') return b;
    var str = String(b == null ? '' : b).trim();
    if (!str) return null;
    try { return JSON.parse(str); } catch (e) {}
    // 酷我/酷狗有时在 JSON 前塞空行或 jsonp 包裹
    var i = str.indexOf('{'), j = str.lastIndexOf('}');
    if (i >= 0 && j > i) { try { return JSON.parse(str.slice(i, j + 1)); } catch (e) {} }
    return null;
  }

  function unescapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64ToBin(input) {
    var src = String(input || '').replace(/[\s\r\n]/g, '');
    if (typeof atob === 'function') {
      try { return atob(src); } catch (e) {}
    }
    var out = '', buf = 0, bits = 0;
    for (var i = 0; i < src.length; i++) {
      var c = src.charAt(i);
      if (c === '=') break;
      var v = B64.indexOf(c);
      if (v < 0) continue;
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 0xFF); }
    }
    return out;
  }
  function b64ToUtf8(input) {
    var bin = b64ToBin(input), out = '', i, c, c2, c3, c4, cp;
    for (i = 0; i < bin.length; i++) {
      c = bin.charCodeAt(i);
      if (c < 0x80) out += String.fromCharCode(c);
      else if (c >= 0xC0 && c < 0xE0) {
        c2 = bin.charCodeAt(++i);
        out += String.fromCharCode(((c & 0x1F) << 6) | (c2 & 0x3F));
      } else if (c >= 0xE0 && c < 0xF0) {
        c2 = bin.charCodeAt(++i); c3 = bin.charCodeAt(++i);
        out += String.fromCharCode(((c & 0x0F) << 12) | ((c2 & 0x3F) << 6) | (c3 & 0x3F));
      } else if (c >= 0xF0) {
        c2 = bin.charCodeAt(++i); c3 = bin.charCodeAt(++i); c4 = bin.charCodeAt(++i);
        cp = ((c & 0x07) << 18) | ((c2 & 0x3F) << 12) | ((c3 & 0x3F) << 6) | (c4 & 0x3F);
        cp -= 0x10000;
        out += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
      } else { out += String.fromCharCode(c); }
    }
    return out;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function msToLrc(ms) {
    var v = Math.max(0, Math.round(Number(ms) || 0));
    return '[' + pad2(Math.floor(v / 60000)) + ':' + pad2(Math.floor((v % 60000) / 1000)) + '.' + pad2(Math.floor((v % 1000) / 10)) + ']';
  }
  function tidy(lrc) {
    return String(lrc || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function firstVal(info, keys) {
    if (!info) return '';
    for (var i = 0; i < keys.length; i++) {
      var v = info[keys[i]];
      if (v != null && String(v).trim() !== '' && String(v) !== '0') return String(v).trim();
    }
    return '';
  }
  function pickId(info) {
    return firstVal(info, ['lyric_id', 'songmid', 'hash', 'copyrightId', 'copyright_id', 'id', 'songId', 'rid', 'mid']);
  }
  function pickName(info) {
    return firstVal(info, ['songName', 'name', 'songname', 'title']);
  }
  function pickSinger(info) {
    if (!info) return '';
    var v = info.singer || info.artist || info.singers || info.artists || '';
    if (v && typeof v === 'object') {
      if (v.length != null) {
        var a = [];
        for (var i = 0; i < v.length; i++) a.push((v[i] && (v[i].name || v[i])) || '');
        return a.join('/');
      }
      return String(v.name || '');
    }
    return String(v);
  }
  function pickDuration(info) {
    var v = Number(info && (info.interval || info.duration) || 0);
    if (!v) return 0;
    return v > 1000 ? Math.round(v / 1000) : Math.round(v);
  }
  function bareName(str) {
    return String(str || '')
      .replace(/[（(【\[][^)）】\]]*[)）】\]]/g, '')
      .replace(/[\s　]+/g, ' ')
      .trim();
  }
  function firstSinger(str) {
    var parts = String(str || '').split(/[、,，&/\s]+/).filter(Boolean);
    return parts[0] || '';
  }

  // ---------- wy ----------
  function wyLyric(id) {
    if (!id) throw new Error('wy: 缺 id');
    var url = 'https://music.163.com/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=-1&kv=-1&tv=-1&rv=-1';
    return req(url, { 'User-Agent': UA_PC, 'Referer': 'https://music.163.com/' }).then(function (resp) {
      var j = bodyJson(resp);
      if (!j) throw new Error('wy: 非 JSON');
      var lrc = (j.lrc && j.lrc.lyric) || j.lyric || '';
      var tlrc = (j.tlyric && j.tlyric.lyric) || '';
      if (!lrc && !tlrc) throw new Error('wy: 无词(nolyric=' + (j.nolyric ? 1 : 0) + ')');
      return { lyric: tidy(lrc || tlrc), tlyric: tidy(tlrc), from: 'wy官方' };
    });
  }

  // ---------- tx ----------
  function txLyric(id, songmid) {
    var mid = songmid || id;
    if (!mid) throw new Error('tx: 缺 songmid');
    var url = 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' + encodeURIComponent(mid) +
      '&format=json&nobase64=1&g_tk=5381&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0';
    return req(url, { 'User-Agent': UA_PC, 'Referer': 'https://y.qq.com/portal/player.html', 'Accept': 'application/json, text/plain, */*' })
      .then(function (resp) {
        var j = bodyJson(resp);
        if (!j) throw new Error('tx: 非 JSON');
        var lrc = unescapeHtml(j.lyric || '');
        var tlrc = unescapeHtml(j.trans || '');
        if (!lrc && !tlrc) throw new Error('tx: 无词(rc=' + j.retcode + ')');
        return { lyric: tidy(lrc || tlrc), tlyric: tidy(tlrc), from: 'tx官方' };
      });
  }

  // ---------- kg ----------
  function krcToLrc(krc) {
    var lines = String(krc || '').split('\n'), out = [];
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^\[(\d+),(\d+)\](.*)$/);
      if (!m) continue;
      var txt = m[3].replace(/<\d+,\d+,\d+>/g, '').trim();
      if (txt) out.push(msToLrc(m[1]) + txt);
    }
    return out.join('\n');
  }
  function kgDownloadLyric(candidate) {
    var url = 'https://lyrics.kugou.com/download?ver=1&client=pc&id=' + encodeURIComponent(candidate.id) +
      '&accesskey=' + encodeURIComponent(candidate.accesskey) + '&fmt=lrc&charset=utf8';
    return req(url, { 'User-Agent': UA_MOB }).then(function (resp) {
      var j = bodyJson(resp);
      var content = j && j.content;
      if (!content) throw new Error('kg: 下载空');
      var text = b64ToUtf8(content);
      if (String(j.fmt || '').indexOf('lrc') < 0 || text.indexOf('[id:') === 0 || text.indexOf('\u0000') >= 0) {
        text = krcToLrc(text) || text;
      }
      text = tidy(text);
      if (!text) throw new Error('kg: 歌词空');
      return text;
    });
  }
  function kgLyricByHash(hash) {
    var url = 'https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=&hash=' +
      encodeURIComponent(hash) + '&album_audio_id=';
    return req(url, { 'User-Agent': UA_MOB }).then(function (resp) {
      var j = bodyJson(resp);
      var c = (j && j.candidates && j.candidates[0]) || null;
      if (!c) throw new Error('kg: 无候选');
      return kgDownloadLyric(c);
    });
  }
  function kgLyric(info, id) {
    var hash = info.hash || (/^[0-9a-f]{32}$/i.test(String(id)) ? id : '');
    if (!hash) throw new Error('kg: 缺 hash');
    return kgLyricByHash(hash).then(function (text) { return { lyric: text, tlyric: '', from: 'kg官方' }; });
  }

  // ---------- 跨平台：酷狗搜同曲（简体中文覆盖最好，且实测 100~380ms） ----------
  function kgCrossLyric(info) {
    var name = pickName(info);
    if (!name) throw new Error('kg跨平台: 缺歌名');
    var singer = firstSinger(pickSinger(info));
    var dur = pickDuration(info);
    var q = encodeURIComponent(bareName(name) + (singer ? ' ' + singer : ''));
    // 酷狗搜索只有明文 http 入口（https 同域不可达），宿主若禁明文则本步失败并由上层降级
    var url = 'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + q + '&page=1&pagesize=10&showtype=1';
    return req(url, { 'User-Agent': UA_MOB }, TIMEOUT_SEARCH).then(function (resp) {
      var j = bodyJson(resp);
      var list = (j && j.data && j.data.info) || [];
      var best = null, bestScore = -1e9;
      for (var i = 0; i < list.length; i++) {
        var x = list[i], sc = 0;
        if (bareName(x.songname) === bareName(name)) sc += 3;
        if (singer && String(x.singername || '').indexOf(singer) >= 0) sc += 3;
        if (dur && x.duration) sc -= Math.min(8, Math.abs(x.duration - dur) / 4);
        if (sc > bestScore) { bestScore = sc; best = x; }
      }
      // 5 分 = 歌名命中 + 歌手命中；低于此值宁可走 LRCLIB，避免张冠李戴
      if (!best || bestScore < 5) throw new Error('kg跨平台: 无同曲(score=' + (best ? bestScore.toFixed(1) : 'na') + ')');
      return kgLyricByHash(best.hash).then(function (text) {
        return { lyric: text, tlyric: '', from: 'kg同曲' + best.songname + '/' + best.singername };
      });
    });
  }

  // ---------- 终极兜底：LRCLIB ----------
  function lrclibLyric(info) {
    var name = pickName(info);
    if (!name) throw new Error('lrclib: 缺歌名');
    var singer = firstSinger(pickSinger(info));
    var dur = pickDuration(info);
    var url = 'https://lrclib.net/api/search?track_name=' + encodeURIComponent(bareName(name)) +
      (singer ? '&artist_name=' + encodeURIComponent(singer) : '');
    return req(url, { 'User-Agent': LRCLIB_UA }).then(function (resp) {
      var arr = bodyJson(resp);
      if (!arr || !arr.length) throw new Error('lrclib: 无结果');
      var best = null, bestScore = -1e9;
      for (var i = 0; i < arr.length; i++) {
        var x = arr[i];
        if (!x || !(x.syncedLyrics || x.plainLyrics)) continue;
        var sc = 0;
        if (bareName(x.trackName) === bareName(name)) sc += 3;
        if (singer && String(x.artistName || '').indexOf(singer) >= 0) sc += 2;
        if (dur && x.duration) sc -= Math.min(8, Math.abs(x.duration - dur) / 4);
        if (x.syncedLyrics) sc += 1;
        if (sc > bestScore) { bestScore = sc; best = x; }
      }
      if (!best) throw new Error('lrclib: 无可用词');
      return { lyric: tidy(best.syncedLyrics || best.plainLyrics), tlyric: '', from: 'LRCLIB' };
    });
  }

  function lyric(data) {
    var source = data && data.source;
    var raw = (data && data.info && data.info.musicInfo) || {};
    var info = {};
    for (var k in raw) { if (Object.prototype.hasOwnProperty.call(raw, k)) info[k] = raw[k]; }
    var id = pickId(info);

    var chain = [];
    if (source === 'wy') chain.push(function () { return wyLyric(id); });
    else if (source === 'tx') chain.push(function () { return txLyric(id, raw.songmid || id); });
    else if (source === 'kg') chain.push(function () { return kgLyric(info, id); });
    else if (source === 'kw') {
      // 酷我官方 m.kuwo.cn 已封（status=301 音乐查询失败），试一次即降级
      chain.push(function () { return kwLyric(info, id); });
    }
    // mg 官方（music.migu.cn/v3）已 301 跳 SPA、H5 路由不支持，不再空耗时间
    chain.push(function () { return kgCrossLyric(info); });
    chain.push(function () { return lrclibLyric(info); });

    var idx = 0;
    var lastErr = null;
    function next(err) {
      if (err) { lastErr = err; console.log(TAG + ' 降级: ' + (err && err.message || err)); }
      if (idx >= chain.length) return Promise.reject(lastErr || new Error('歌词引擎: 全部失败'));
      var fn = chain[idx++];
      return Promise.resolve().then(fn).then(null, next);
    }
    return next(null);
  }

  // ---------- 酷我（官方已封，保留兜一次，失效即抛错） ----------
  function kwLyric(info, id) {
    var rid = String((raw_mid(info) || id || '')).replace(/^MUSIC_/, '');
    if (!rid || !/^\d+$/.test(rid)) throw new Error('kw: 缺 musicId');
    var url = 'https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=' + encodeURIComponent(rid) + '&httpsStatus=1';
    return req(url, { 'User-Agent': UA_MOB, 'Referer': 'http://m.kuwo.cn/' }, 4000).then(function (resp) {
      var j = bodyJson(resp);
      var data = (j && j.data) || null;
      var list = (data && data.lrclist) || [];
      if (!list.length) throw new Error('kw: 无词(status=' + (j && j.status) + ')');
      var buf = [];
      for (var i = 0; i < list.length; i++) {
        var txt = list[i].lineLyric || list[i].text || '';
        if (txt) buf.push(msToLrc(parseFloat(list[i].time) * 1000) + txt);
      }
      return { lyric: tidy(buf.join('\n')), tlyric: '', from: 'kw官方' };
    });
  }
  function raw_mid(info) { return info && (info.songmid || info.rid || info.musicId); }

  globalThis.__lxLyric = lyric;
  console.log(TAG + ' 已就绪: wy/tx/kg 官方 + kw 官方(已封则跳过) + kg同曲 + LRCLIB');
})();
