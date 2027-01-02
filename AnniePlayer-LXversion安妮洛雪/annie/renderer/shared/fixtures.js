/* Original demo lyrics authored for this prototype. No commercial lyrics are bundled. */
const TRACKS = [
  {
    id: 'night-chart', title: '夜航星图', artist: '白昼乐队', duration: 38000,
    lines: [
      { at: 1000, words: [['夜色', 400], ['落在', 350], ['海面', 500], ['像一封', 450], ['未寄出的信', 900]], t: 'Night settles on the sea like an unsent letter' },
      { at: 4000, words: [['风把', 400], ['远处的', 450], ['灯火', 500], ['轻轻', 350], ['吹近', 700]], t: 'The wind carries distant lights gently near' },
      { at: 6800, words: [['我把', 350], ['星光', 500], ['折成', 350], ['一枚', 400], ['指针', 700]], t: 'I fold the starlight into a compass needle' },
      { at: 9400, words: [['沿着', 350], ['潮汐', 400], ['寻找', 450], ['你的', 300], ['回音', 800]], t: 'Following the tide to find your echo' },
      { at: 12000, words: [['Hold', 300], ['the', 150], ['light', 450], ['and', 180], ['let', 200], ['it', 150], ['shine', 800]], t: '握紧那束光，让它闪耀' },
      { at: 14500, words: [['穿过', 350], ['漫长', 450], ['黑夜', 500], ['也别', 250], ['停', 700]], t: 'Cross the longest night and never stop' },
      { at: 17000, words: [['每一颗', 450], ['流星', 400], ['都在', 350], ['替我们', 500], ['命名', 800]], t: 'Every falling star is naming us' },
      { at: 19700, words: [['向远方', 450], ['航行', 550], ['别怕', 300], ['梦太', 300], ['安静', 900]], t: 'Sail far away; do not fear a quiet dream' },
      { at: 22400, words: [['听海浪', 450], ['一遍遍', 500], ['回应', 500], ['年轻', 500], ['的心', 900]], t: 'Hear the waves answer a young heart' },
      { at: 25300, words: [['Hold', 280], ['the', 120], ['light', 380], ['and', 140], ['let', 150], ['it', 120], ['shine', 750]], t: '握紧那束光，让它闪耀' },
      { at: 27600, words: [['等黎明', 500], ['把天空', 550], ['擦亮', 500], ['我们', 300], ['就', 200], ['靠岸', 900]], t: 'When dawn polishes the sky, we will reach the shore' },
      { at: 30800, words: [['把这一夜', 500], ['写进', 350], ['永远', 600], ['的', 150], ['星图', 900]], t: 'Write this night into a map of forever' }
    ]
  },
  {
    id: 'paper-moons', title: 'Paper Moons', artist: 'Demo Signal', duration: 31000,
    lines: [
      { at: 800, words: [['Paper', 360], ['moons', 420], ['hang', 280], ['over', 380], ['the', 140], ['avenue', 600]], t: '纸月亮挂在林荫大道上空' },
      { at: 3900, words: [['Every', 300], ['little', 340], ['lantern', 440], ['burns', 360], ['a', 100], ['different', 480], ['blue', 560]], t: '每一盏小灯都燃着不同的蓝' },
      { at: 7200, words: [['Count', 240], ['the', 110], ['echoes', 380], ['running', 360], ['down', 260], ['the', 100], ['rain', 620]], t: '数一数雨中奔跑的回声' },
      { at: 10300, words: [['Take', 240], ['my', 150], ['hand', 420], ['and', 170], ['turn', 360], ['the', 120], ['page', 540]], t: '牵着我的手，翻开下一页' },
      { at: 13200, words: [['We', 150], ['are', 200], ['brighter', 440], ['than', 180], ['the', 100], ['morning', 520], ['after', 360], ['rain', 620]], t: '雨后清晨，我们比阳光更明亮' },
      { at: 16600, words: [['Run', 240], ['toward', 340], ['the', 120], ['sunrise', 480], ['run', 260], ['toward', 320], ['the', 120], ['day', 680]], t: '奔向日出，奔向新的一天' },
      { at: 19900, words: [['Every', 280], ['shadow', 420], ['turns', 300], ['into', 320], ['a', 100], ['road', 620]], t: '每一道影子都化作一条路' },
      { at: 22900, words: [['Keep', 280], ['this', 220], ['small', 360], ['song', 450], ['inside', 400], ['your', 240], ['heart', 760]], t: '把这首小歌留在心底' }
    ]
  }
];

const pad = (n, len = 2) => String(n).padStart(len, '0');
function timeTag(ms) {
  ms = Math.max(0, Math.round(ms / 10) * 10);
  const mm = Math.floor(ms / 60000);
  const ss = Math.floor((ms % 60000) / 1000);
  const cc = Math.floor((ms % 1000) / 10);
  return `[${pad(mm)}:${pad(ss)}.${pad(cc)}]`;
}

function buildFixture(spec) {
  const plain = [], awlrc = [], abs = [], tlyric = [];
  for (const line of spec.lines) {
    const tag = timeTag(line.at);
    const latin = line.words.every(w => /^[\x20-\x7e]+$/.test(w[0]));
    const displayWords = line.words.map(([w], i) => latin && i < line.words.length - 1 ? w + ' ' : w);
    const text = displayWords.join('');
    plain.push(tag + text);
    if (line.t) tlyric.push(tag + line.t);
    let rel = 0, aw = '', ab = '';
    for (let wi = 0; wi < line.words.length; wi++) {
      const [word, duration] = line.words[wi];
      const shown = displayWords[wi];
      aw += `<${rel},${duration}>${shown}`;
      ab += `<${pad(Math.floor((line.at + rel) / 60000))}:${pad(Math.floor(((line.at + rel) % 60000) / 1000))}.${pad(Math.floor(((line.at + rel) % 1000) / 10))}>${shown}`;
      rel += duration;
    }
    awlrc.push(tag + aw);
    abs.push(tag + ab);
  }
  return { ...spec, lrc: plain.join('\n'), awlrc: awlrc.join('\n'), absLrc: abs.join('\n'), tlyric: tlyric.join('\n'), rlyric: '' };
}

export const FIXTURES = TRACKS.map(buildFixture);
export { buildFixture, timeTag };

/* A longer original fixture for multi-line / memory tests; not shown in the normal track loop. */
export function makeLongFixture(lineCount = 80) {
  const fragments = ['夜色落在安静的海面', '风从很远的地方吹来', '我们沿着微光慢慢向前', '把每一个平凡的清晨收藏', '云层背后藏着新的晴天', '街灯把影子拉得很长', '听见时间轻轻经过窗前', '让这首歌陪你走过长夜', '所有等待都会有了回答', '把心里的星光点亮'];
  const lines = [];
  let at = 800;
  for (let i = 0; i < lineCount; i++) {
    const text = fragments[i % fragments.length] + (i >= fragments.length ? ` · ${Math.floor(i / fragments.length) + 1}` : '');
    const chars = Array.from(text); const words = [];
    let k = 0;
    while (k < chars.length) { const n = Math.min(chars.length - k, 2 + (k % 2)); words.push([chars.slice(k, k + n).join(''), 190 + ((k * 37 + i * 11) % 160)]); k += n; }
    const span = words.reduce((a, b) => a + b[1], 0);
    lines.push({ at, words, t: `Line ${i + 1} — an original practice phrase for the scrolling lyric prototype.` });
    at += span + 380;
  }
  return buildFixture({ id: 'long-night', title: '长夜练习曲', artist: '原型测试', duration: at + 1800, lines });
}

if (typeof window !== 'undefined') window.LYRIC_FIXTURES = FIXTURES;
