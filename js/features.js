/*
 * features.js — 把图片缩到 128×128 后提取可解释的画面特征。
 * 纯计算，不碰 DOM，方便在浏览器和测试页里复用。
 */

export const SAMPLE_SIZE = 128;

/** 由 ImageData（任意尺寸）计算特征；realW/realH 是原图尺寸，用于宽高比 */
export function featuresFromImageData(imageData, realW, realH) {
  const { data, width: w, height: h } = imageData;
  const n = w * h;
  const lum = new Float32Array(n);
  const skinMask = new Uint8Array(n);

  let sumL = 0, sumL2 = 0, sumSat = 0;
  let dark = 0, bright = 0, white = 0, skin = 0, blue = 0, green = 0, warm = 0;
  let centerSkin = 0, centerCount = 0;
  let topBlue = 0, topCount = 0;
  let centerSatSum = 0;
  const colors = new Set();

  const cx0 = w * 0.28, cx1 = w * 0.72, cy0 = h * 0.10, cy1 = h * 0.62;
  const topH = Math.max(1, Math.floor(h * 0.2));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const sat = mx === 0 ? 0 : (mx - mn) / mx;
      lum[i] = L;
      sumL += L; sumL2 += L * L; sumSat += sat;

      if (L < 0.16) dark++;
      if (L > 0.86) bright++;
      if (mn > 196 && sat < 0.22) white++;

      // 经典 YCbCr + RGB 双重肤色判定
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin = cb >= 77 && cb <= 128 && cr >= 132 && cr <= 174 &&
        r > 80 && g > 30 && b > 15 && mx - mn > 10 && r > g && r > b &&
        sat > 0.14 && sat < 0.62 && b > g * 0.62 && g - b > 10 &&
        !(mn > 235 && sat < 0.12);
      if (isSkin) {
        skin++;
        skinMask[i] = 1;
        if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) centerSkin++;
      }

      if (b > r + 18 && b > 90 && sat > 0.12) blue++;
      if (g > r + 10 && g > b + 10 && sat > 0.10) green++;
      if (r > b + 26 && sat > 0.15) warm++;

      const inCenter = x >= w * 0.25 && x <= w * 0.75 && y >= h * 0.25 && y <= h * 0.75;
      if (inCenter) { centerSatSum += sat; centerCount++; }

      if (y < topH) {
        topCount++;
        if (b > r + 14 && b > 80 && sat > 0.10) topBlue++;
      }

      colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }
  }

  // 边缘强度（Sobel），并分区统计
  const borderY = Math.floor(h * 0.14), borderX = Math.floor(w * 0.10);
  let gradSum = 0, strong = 0, borderStrong = 0, borderPix = 0, centerStrong = 0, centerPix = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -lum[i - w - 1] + lum[i - w + 1] - 2 * lum[i - 1] + 2 * lum[i + 1] - lum[i + w - 1] + lum[i + w + 1];
      const gy = -lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1] + lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1];
      const g = Math.sqrt(gx * gx + gy * gy) / 4;
      gradSum += g;
      const isBorder = y < borderY || y > h - borderY || x < borderX || x > w - borderX;
      if (isBorder) { borderPix++; if (g > 0.18) borderStrong++; }
      else { centerPix++; if (g > 0.18) centerStrong++; }
      if (g > 0.18) strong++;
    }
  }

  const meanLum = sumL / n;
  const variance = Math.max(0, sumL2 / n - meanLum * meanLum);
  const blobs = countSkinBlobs(skinMask, w, h, n);

  return {
    w: realW, h: realH,
    aspect: realH ? realW / realH : 1,
    meanLum,
    contrast: Math.sqrt(variance),
    meanSat: sumSat / n,
    darkRatio: dark / n,
    brightRatio: bright / n,
    whiteRatio: white / n,
    skinRatio: skin / n,
    skinCenterShare: skin > 0 ? centerSkin / skin : 0,
    blueRatio: blue / n,
    greenRatio: green / n,
    warmRatio: warm / n,
    topBlue: topCount ? topBlue / topCount : 0,
    edge: gradSum / Math.max(1, (w - 2) * (h - 2)),
    strongEdge: strong / Math.max(1, (w - 2) * (h - 2)),
    borderEdge: borderPix ? borderStrong / borderPix : 0,
    centerEdge: centerPix ? centerStrong / centerPix : 0,
    colorRichness: colors.size / 4096,
    centerSat: centerCount ? centerSatSum / centerCount : 0,
    faceCount: blobs.count,
    faceSkinRatio: blobs.area / n,
  };
}

/** 粗略的“人脸候选”连通域计数：只做估计，用于单人/多人标签 */
function countSkinBlobs(mask, w, h, n) {
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let count = 0;
  let areaSum = 0;

  for (let start = 0; start < n; start++) {
    if (!mask[start] || seen[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    let area = 0, minX = w, maxX = 0, minY = h, maxY = 0;

    while (sp > 0) {
      const idx = stack[--sp];
      const x = idx % w, y = (idx / w) | 0;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (mask[ni] && !seen[ni]) { seen[ni] = 1; stack[sp++] = ni; }
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const ratio = bw / bh;
    const fill = area / (bw * bh);
    const cy = (minY + maxY) / 2;

    if (area < n * 0.003 || area > n * 0.25) continue;
    if (bw < w * 0.05 || bh < h * 0.05) continue;
    if (bw > w * 0.6 || bh > h * 0.6) continue;
    if (ratio < 0.5 || ratio > 1.9) continue;
    if (fill < 0.35 || fill > 0.88) continue;
    if (cy < h * 0.08 || cy > h * 0.78) continue;
    count++;
    areaSum += area;
    if (count >= 6) break;
  }
  return { count, area: areaSum };
}
