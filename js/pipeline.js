/*
 * pipeline.js — 读元数据、解码、缩略图、逐张分析、连拍分组。
 * 浏览器与自测页共用同一套逻辑。
 */
import { parseJpegExif, detectAnimation } from './metadata.js';
import { featuresFromImageData, SAMPLE_SIZE } from './features.js';
import { classify } from './classify.js';

export const IMAGE_EXT = new Set(['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff']);
export const VIDEO_EXT = new Set(['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm', '3gp', 'wmv', 'flv', 'mts', 'm2ts']);

export function extOf(name = '') {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

export function isVideoFile(file) {
  const ext = extOf(file.name);
  return VIDEO_EXT.has(ext) || (file.type || '').startsWith('video/');
}

export function isImageFile(file) {
  const ext = extOf(file.name);
  if (IMAGE_EXT.has(ext)) return true;
  return (file.type || '').startsWith('image/');
}

export function isSupportedFile(file) {
  return isVideoFile(file) || isImageFile(file);
}

/** 读取 EXIF / 动画信息（视频直接返回 kind=video） */
export async function readMeta(file) {
  const ext = extOf(file.name);
  if (isVideoFile(file)) return { kind: 'video', ext, exif: null, animated: false, frames: 0 };

  let exif = null;
  if (['jpg', 'jpeg', 'jfif'].includes(ext) || file.type === 'image/jpeg') {
    try {
      const buf = await file.slice(0, 512 * 1024).arrayBuffer();
      exif = parseJpegExif(buf);
    } catch (e) { /* 忽略损坏的 EXIF */ }
  }

  let anim = { animated: false, frames: 0 };
  if (['gif', 'png', 'webp'].includes(ext)) {
    try {
      const buf = await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
      anim = detectAnimation(buf, file.name);
    } catch (e) { /* ignore */ }
  }
  return { kind: 'image', ext, exif, animated: anim.animated, frames: anim.frames };
}

/** 解码图片：优先 createImageBitmap，失败退回到 <img>（兼容部分浏览器） */
export async function decodeImage(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (err) {
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(err); };
      img.src = url;
    });
  }
}

let faceDetector;
async function detectFaces(bitmap) {
  if (faceDetector === undefined) {
    faceDetector = null;
    try {
      if (typeof window !== 'undefined' && 'FaceDetector' in window) {
        faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 8 });
      }
    } catch (e) { faceDetector = null; }
  }
  if (!faceDetector) return null;
  try {
    const faces = await faceDetector.detect(bitmap);
    return Array.isArray(faces) ? faces.length : null;
  } catch (e) { return null; }
}

/** 把位图缩到 SAMPLE_SIZE 做特征提取，再分类 */
export async function analyzeBitmap(bitmap, meta) {
  const width = bitmap.width || bitmap.naturalWidth || 0;
  const height = bitmap.height || bitmap.naturalHeight || 0;

  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  const imageData = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);

  const features = featuresFromImageData(imageData, width, height);
  let faceCount = await detectFaces(bitmap);
  if (typeof faceCount !== 'number') faceCount = features.faceCount;

  const cls = classify(features, { ...meta, faceCount });
  return { width, height, features, faceCount, ...cls };
}

/** 生成网格缩略图（最长边 max px），返回 objectURL */
export function makeThumb(bitmap, max = 480) {
  const width = bitmap.width || bitmap.naturalWidth || 0;
  const height = bitmap.height || bitmap.naturalHeight || 0;
  const scale = Math.min(1, max / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b0c10';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ? { url: URL.createObjectURL(blob), blob } : null), 'image/jpeg', 0.84);
  });
}

/** 视频首帧封面（失败返回 null，由 UI 显示占位图） */
export function videoPoster(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 5000);

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    video.onloadeddata = () => {
      try { video.currentTime = Math.min(0.4, (video.duration || 1) / 3); } catch (e) { finish(null); }
    };
    video.onseeked = () => {
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight, 1));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          clearTimeout(timer);
          finish(blob ? { url: URL.createObjectURL(blob), blob, width: video.videoWidth, height: video.videoHeight } : null);
        }, 'image/jpeg', 0.82);
      } catch (e) {
        clearTimeout(timer);
        finish(null);
      }
    };
    video.onerror = () => { clearTimeout(timer); finish(null); };
    video.src = url;
  });
}

/** 连拍：同目录、同前缀、序号连续、间隔 ≤ 10 秒，≥3 张为一组 */
export function markBursts(items) {
  const groups = new Map();
  for (const it of items) {
    if (it.kind !== 'image' || it.animated) continue;
    const m = /^(.*?)(\d{3,})(\.[a-z0-9]+)$/i.exec(it.name || '');
    if (!m) continue;
    const dir = String(it.path || '').replace(/[\\/][^\\/]*$/, '');
    const key = `${dir}|${m[1].toLowerCase()}|${m[3].toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ it, num: Number(m[2]), t: new Date(it.date).getTime() });
  }

  for (const arr of groups.values()) {
    if (arr.length < 3) continue;
    arr.sort((a, b) => a.num - b.num || a.t - b.t);
    let chain = [arr[0]];
    const flush = () => {
      if (chain.length >= 3) chain.forEach((c) => { c.it.burst = true; });
    };
    for (let i = 1; i < arr.length; i++) {
      const gap = arr[i].t - arr[i - 1].t;
      if (arr[i].num === arr[i - 1].num + 1 && gap >= 0 && gap <= 10000) chain.push(arr[i]);
      else { flush(); chain = [arr[i]]; }
    }
    flush();
  }
  return items;
}
