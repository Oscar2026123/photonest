/*
 * metadata.js — 只读文件元数据：JPEG EXIF、GIF/APNG/WebP 动画帧数
 * 不依赖任何第三方库，全部按字节解析，出错一律返回 null / false。
 */

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

/** 解析 JPEG 的 APP1 Exif 段，返回统一格式的对象 */
export function parseJpegExif(buffer) {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

    let off = 2;
    while (off + 4 <= view.byteLength) {
      if (view.getUint8(off) !== 0xff) { off++; continue; }
      const marker = view.getUint8(off + 1);
      // 无长度字段的 marker
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { off += 2; continue; }
      if (marker === 0xda || marker === 0xd9) break; // 图像数据开始
      const size = view.getUint16(off + 2);
      if (size < 2) break;
      if (marker === 0xe1 && size > 8) {
        const s = off + 4;
        if (view.getUint32(s) === 0x45786966 && view.getUint16(s + 4) === 0) {
          return readTiff(view, s + 6);
        }
      }
      off += 2 + size;
    }
  } catch (e) { /* 损坏的 EXIF 不影响主流程 */ }
  return null;
}

function readTiff(view, tiff) {
  if (tiff + 8 > view.byteLength) return null;
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  if (view.getUint16(tiff + 2, le) !== 42) return null;

  const tags = Object.create(null);
  const ifd0 = tiff + view.getUint32(tiff + 4, le);
  readIfd(view, tiff, ifd0, le, tags);

  if (tags[0x8769]) {
    readIfd(view, tiff, tiff + tags[0x8769], le, tags);
  }

  const num = (id) => (typeof tags[id] === 'number' ? tags[id] : null);
  const str = (id) => (typeof tags[id] === 'string' ? tags[id].trim().replace(/\0+$/, '') : '');
  const dateRaw = str(0x9003) || str(0x0132);
  let date = null;
  const m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(dateRaw);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() > 1900) date = d;
  }

  const exif = {
    make: str(0x010f),
    model: str(0x0110),
    lens: str(0xa434),
    software: str(0x0131),
    orientation: num(0x0112),
    date,
    iso: num(0x8827),
    fNumber: num(0x829d),
    exposure: num(0x829a),
    focalLength: num(0x920a),
    pixelWidth: num(0xa002),
    pixelHeight: num(0xa003),
  };

  const hasAnything = exif.make || exif.model || exif.lens || exif.date ||
    exif.iso || exif.fNumber || exif.exposure || exif.focalLength;
  return hasAnything ? exif : null;
}

function readIfd(view, tiff, ifd, le, out) {
  if (ifd <= 0 || ifd + 2 > view.byteLength) return;
  const count = view.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > view.byteLength) return;
    const tag = view.getUint16(entry, le);
    const type = view.getUint16(entry + 2, le);
    const n = view.getUint32(entry + 4, le);
    const unit = TYPE_SIZE[type];
    if (!unit || n <= 0) continue;
    const size = unit * n;
    const valuePos = size <= 4 ? entry + 8 : tiff + view.getUint32(entry + 8, le);
    if (valuePos < 0 || valuePos + size > view.byteLength) continue;

    if (type === 2) {
      let s = '';
      for (let k = 0; k < n; k++) {
        const c = view.getUint8(valuePos + k);
        if (c === 0) break;
        s += String.fromCharCode(c);
      }
      out[tag] = s;
    } else if (type === 3) {
      out[tag] = view.getUint16(valuePos, le);
    } else if (type === 4) {
      out[tag] = view.getUint32(valuePos, le);
    } else if (type === 9) {
      out[tag] = view.getInt32(valuePos, le);
    } else if (type === 5) {
      const a = view.getUint32(valuePos, le);
      const b = view.getUint32(valuePos + 4, le);
      out[tag] = b ? a / b : a;
    } else if (type === 10) {
      const a = view.getInt32(valuePos, le);
      const b = view.getInt32(valuePos + 4, le);
      out[tag] = b ? a / b : a;
    } else {
      continue;
    }

    if (tag === 0x8769 || tag === 0x8825) out[tag] = out[tag] || 0;
  }
}

/** GIF 图像块数量（≈帧数） */
export function countGifFrames(buffer) {
  const u8 = new Uint8Array(buffer);
  if (u8.length < 13) return 0;
  const sig = String.fromCharCode(u8[0], u8[1], u8[2], u8[3], u8[4], u8[5]);
  if (!/^GIF8[79]a$/.test(sig)) return 0;

  let p = 6 + 7; // 逻辑屏幕描述符
  const packed = u8[10];
  if (packed & 0x80) p += 3 * (1 << ((packed & 0x07) + 1));

  let frames = 0;
  while (p < u8.length) {
    const block = u8[p++];
    if (block === 0x3b) break; // trailer
    if (block === 0x2c) {
      frames++;
      if (p + 9 > u8.length) break;
      const localPacked = u8[p + 8];
      p += 9;
      if (localPacked & 0x80) p += 3 * (1 << ((localPacked & 0x07) + 1));
      p += 1; // LZW minimum code size
      p = skipSubBlocks(u8, p);
    } else if (block === 0x21) {
      p += 1; // extension label
      p = skipSubBlocks(u8, p);
    } else {
      break;
    }
    if (frames > 500) break;
  }
  return frames;
}

function skipSubBlocks(u8, p) {
  while (p < u8.length) {
    const n = u8[p++];
    if (n === 0) break;
    p += n;
  }
  return p;
}

/** PNG 的 acTL 帧数（APNG） */
export function countPngFrames(buffer) {
  const u8 = new Uint8Array(buffer);
  if (u8.length < 8) return 0;
  if (!(u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47)) return 0;
  let p = 8;
  const view = new DataView(buffer);
  while (p + 8 <= u8.length) {
    const len = view.getUint32(p);
    const type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    if (type === 'acTL') return view.getUint32(p + 8);
    if (type === 'IDAT' || type === 'IEND') break;
    p += 12 + len;
  }
  return 0;
}

/** WebP 动画：含 ANIM/ANMF 块 */
export function isWebpAnimated(buffer) {
  const u8 = new Uint8Array(buffer);
  if (u8.length < 16) return false;
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'RIFF') return false;
  if (String.fromCharCode(u8[8], u8[9], u8[10], u8[11]) !== 'WEBP') return false;
  const head = buffer.byteLength > 512 * 1024 ? buffer.slice(0, 512 * 1024) : buffer;
  const text = String.fromCharCode.apply(null, new Uint8Array(head).subarray(0, Math.min(head.byteLength, 4000)));
  return text.includes('ANIM') && text.includes('ANMF');
}

export function detectAnimation(buffer, name = '') {
  const ext = (name.split('.').pop() || '').toLowerCase();
  try {
    if (ext === 'gif' || ext === 'gifv') {
      const frames = countGifFrames(buffer);
      return { animated: frames > 1, frames };
    }
    if (ext === 'png') {
      const frames = countPngFrames(buffer);
      return { animated: frames > 1, frames };
    }
    if (ext === 'webp') {
      if (isWebpAnimated(buffer)) return { animated: true, frames: 0 };
      return { animated: false, frames: 0 };
    }
  } catch (e) { /* ignore */ }
  return { animated: false, frames: 0 };
}

export function formatExposure(v) {
  if (!v) return '';
  if (v >= 1) return `${Number(v.toFixed(1))}s`;
  return `1/${Math.round(1 / v)}s`;
}
