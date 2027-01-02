/* Optional one-shot cover palette sampler. Down-samples once per track; never samples the screen or desktop. */
export function extractPaletteFromPixels(data, width, height) {
  const buckets = new Map(); let count = 0;
  const step = Math.max(4, Math.floor((width * height) / 4096) * 4);
  for (let i = 0; i + 3 < data.length; i += step) {
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3]; if (a < 180) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b); const chroma = max - min;
    if (max < 28) continue; // ignore near-black
    max === r ? (r >= g && r >= b) : null;
    let hue;
    if (chroma === 0) hue = 0;
    else if (max === r) hue = ((g - b) / chroma + (g < b ? 6 : 0)) / 6;
    else if (max === g) hue = ((b - r) / chroma + 2) / 6;
    else hue = ((r - g) / chroma + 4) / 6;
    const key = Math.floor(hue * 12) % 12; const w = 1 + chroma / 255 + max / 255;
    const bucket = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 }; bucket.r += r * w; bucket.g += g * w; bucket.b += b * w; bucket.n += w; buckets.set(key, bucket); count++;
  }
  if (!count) return null;
  const sorted = [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 3).map(x => [Math.round(x.r / x.n), Math.round(x.g / x.n), Math.round(x.b / x.n)]);
  return sorted.map(([r, g, b]) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join(''));
}
export function paletteFromCanvas(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); const { width, height } = canvas;
  return extractPaletteFromPixels(ctx.getImageData(0, 0, width, height).data, width, height);
}
