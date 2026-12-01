/*
 * export.js — 导出：JSON 清单、CSV 表格、按相册分文件夹的 ZIP。
 * ZIP 为纯前端实现（store 模式，不压缩，照片本身已压缩）。
 */
import { ALBUM_MAP, SEASONS, PEOPLE } from './classify.js';
import { CATEGORY_MAP, TYPE_MAP, subName, typeSubName } from './taxonomy.js';

const SEASON_NAME = Object.fromEntries(SEASONS.map((s) => [s.id, s.name]));
const PEOPLE_NAME = Object.fromEntries(PEOPLE.map((p) => [p.id, p.name]));

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function dateInfo(ms) {
  const d = new Date(ms || Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  return {
    text: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
    stamp: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    d,
  };
}

export function photosToJson(photos) {
  const byCategory = new Map();
  for (const p of photos) {
    const id = p.category || 'other';
    if (!byCategory.has(id)) byCategory.set(id, []);
    byCategory.get(id).push(p);
  }
  const categories = [...byCategory.entries()].map(([id, list]) => ({
    id,
    name: CATEGORY_MAP[id] ? CATEGORY_MAP[id].name : '未归类',
    count: list.length,
    photos: list.map((p) => ({
      name: p.name,
      path: p.path,
      capturedAt: p.date ? new Date(p.date).toISOString() : null,
      season: SEASON_NAME[p.season] || null,
      category: CATEGORY_MAP[p.category] ? CATEGORY_MAP[p.category].name : '未归类',
      subcategory: p.subcategory ? subName(p.category, p.subcategory) : null,
      type: TYPE_MAP[p.type] ? TYPE_MAP[p.type].name : '未归类',
      typeSub: p.typeSub ? typeSubName(p.type, p.typeSub) : null,
      people: PEOPLE_NAME[p.people] || null,
      contentTag: p.contentTag || null,
      game: p.gameTitle || null,
      confidence: Number((p.confidence || 0).toFixed(3)),
      confidenceLabel: p.confidence >= 0.72 ? '高' : p.confidence >= 0.5 ? '中' : '低',
      reasons: p.reasons || [],
      width: p.width || null,
      height: p.height || null,
      bytes: p.size,
      kind: p.kind,
      manual: !!p.manual,
      burst: !!p.burst,
    })),
  }));

  return {
    app: '拾光相册 PhotoNest',
    exportedAt: new Date().toISOString(),
    total: photos.length,
    categories,
  };
}

export function photosToCsv(photos) {
  const headers = ['分类', '子分类', '类型', '类型子类', '文件名', '原始路径', '拍摄时间', '季节', '人数', '内容标签', '游戏', '置信度', '判断依据', '宽度', '高度', '大小(字节)', '文件类型', '手动改判', '连拍'];
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = photos.map((p) => [
    CATEGORY_MAP[p.category] ? CATEGORY_MAP[p.category].name : '未归类',
    p.subcategory ? subName(p.category, p.subcategory) : '',
    TYPE_MAP[p.type] ? TYPE_MAP[p.type].name : '未归类',
    p.typeSub ? typeSubName(p.type, p.typeSub) : '',
    p.name,
    p.path,
    p.date ? dateInfo(p.date).text : '',
    SEASON_NAME[p.season] || '',
    PEOPLE_NAME[p.people] || '',
    p.contentTag || '',
    p.gameTitle || '',
    `${Math.round((p.confidence || 0) * 100)}%`,
    (p.reasons || []).join(' / '),
    p.width || '',
    p.height || '',
    p.size || '',
    p.kind === 'video' ? '视频' : (p.animated ? '动图' : '图片'),
    p.manual ? '是' : '',
    p.burst ? '是' : '',
  ].map(esc).join(','));

  return [headers.join(','), ...rows].join('\r\n');
}

/* ---------------- ZIP ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = Math.max(1980, d.getFullYear());
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31),
    date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
  };
}

/**
 * @param {{path:string, file:File}[]} entries
 * @param {(done:number,total:number,path:string)=>void} onProgress
 */
export async function buildZip(entries, onProgress) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const data = new Uint8Array(await entry.file.arrayBuffer());
    const nameBytes = encoder.encode(entry.path.replace(/\\/g, '/'));
    const crc = crc32(data);
    const { time, date } = dosDateTime(new Date(entry.file.lastModified || Date.now()));

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    parts.push(local, data);
    central.push({ nameBytes, crc, size: data.length, offset, time, date });
    offset += local.length + data.length;

    if (onProgress) onProgress(i + 1, entries.length, entry.path);
    // 让出主线程，避免大包时 UI 卡死
    if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
  }

  const cdParts = [];
  let cdSize = 0;
  for (const c of central) {
    const header = new Uint8Array(46 + c.nameBytes.length);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0x0800, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, c.time, true);
    dv.setUint16(14, c.date, true);
    dv.setUint32(16, c.crc, true);
    dv.setUint32(20, c.size, true);
    dv.setUint32(24, c.size, true);
    dv.setUint16(28, c.nameBytes.length, true);
    dv.setUint16(30, 0, true);
    dv.setUint16(32, 0, true);
    dv.setUint16(34, 0, true);
    dv.setUint16(36, 0, true);
    dv.setUint32(38, 0, true);
    dv.setUint32(42, c.offset, true);
    header.set(c.nameBytes, 46);
    cdParts.push(header);
    cdSize += header.length;
  }

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...parts, ...cdParts, eocd], { type: 'application/zip' });
}

export function safeFileName(name) {
  const cleaned = String(name || '未命名')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || '未命名';
}

export function uniqueFileName(name, used) {
  if (!used.has(name)) { used.add(name); return name; }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let i = 2;
  let next = `${base} (${i})${ext}`;
  while (used.has(next)) { i++; next = `${base} (${i})${ext}`; }
  used.add(next);
  return next;
}

export { dateInfo };
