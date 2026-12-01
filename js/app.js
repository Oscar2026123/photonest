/*
 * app.js — 界面与交互：导入、相册、筛选、改判、导出。
 */
import {
  ALBUMS, ALBUM_MAP, SEASONS, PEOPLE, seasonOf, peopleOf, confidenceLabel,
} from './classify.js';
import {
  CATEGORIES, CATEGORY_MAP, TYPES, TYPE_MAP, subsFor, typeSubsFor,
  categoryName, typeName, subName, typeSubName, categoryHash, categoryFromHash,
  applyAutoTaxonomy, applyOverride, ensureTaxonomy, taxonomyTags,
} from './taxonomy.js';
import {
  readMeta, decodeImage, analyzeBitmap, makeThumb, videoPoster,
  isSupportedFile, markBursts,
} from './pipeline.js';
import {
  downloadBlob, buildZip, photosToJson, photosToCsv, safeFileName, uniqueFileName,
} from './export.js';
import { formatExposure } from './metadata.js';
import * as auth from './auth.js';
import * as library from './library.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const SEASON_MAP = Object.fromEntries(SEASONS.map((s) => [s.id, s]));
const PEOPLE_MAP = Object.fromEntries(PEOPLE.map((p) => [p.id, p]));

/* ---------------- DOM ---------------- */
const welcome = $('#welcome');
const workspace = $('#workspace');
const grid = $('#grid');
const emptyView = $('#emptyView');
const albumNav = $('#albumNav');
const sidebar = $('.sidebar');
const countAll = $('#countAll');
const countBurst = $('#countBurst');
const statLine = $('#statLine');
const viewTitle = $('#viewTitle');
const viewSub = $('#viewSub');
const searchInput = $('#search');
const sortSelect = $('#sortSelect');
const seasonChips = $('#seasonChips');
const peopleChips = $('#peopleChips');
const yearSelect = $('#yearSelect');
const gameChips = $('#gameChips');
const fileInput = $('#fileInput');
const dirInput = $('#dirInput');
const lightbox = $('#lightbox');
const lbStage = $('#lbStage');
const lbName = $('#lbName');
const lbPath = $('#lbPath');
const lbTags = $('#lbTags');
const lbConfBar = $('#lbConfBar');
const lbConf = $('#lbConf');
const lbAlbum = $('#lbAlbum');
const lbSub = $('#lbSub');
const lbType = $('#lbType');
const lbTypeSub = $('#lbTypeSub');
const categoryChips = $('#categoryChips');
const typeChips = $('#typeChips');
const moreBtn = $('#moreBtn');
const moreMenu = $('#moreMenu');
const menuBurst = $('#menuBurst');
const menuBurstCount = $('#menuBurstCount');
const lbReasons = $('#lbReasons');
const lbMeta = $('#lbMeta');
const lbPrev = $('#lbPrev');
const lbNext = $('#lbNext');
const lbClose = $('#lbClose');
const progress = $('#progress');
const progressTitle = $('#progressTitle');
const progressFile = $('#progressFile');
const progressBar = $('#progressBar');
const progressCount = $('#progressCount');
const cancelBtn = $('#cancelBtn');
const toastEl = $('#toast');
const dragOverlay = $('#dragOverlay');
const exportMenu = $('#exportMenu');
const exportBtn = $('#exportBtn');
const appShell = $('#appShell');
const authScreen = $('#authScreen');
const loginForm = $('#loginForm');
const registerForm = $('#registerForm');
const loginError = $('#loginError');
const registerError = $('#registerError');
const loginName = $('#loginName');
const loginPass = $('#loginPass');
const regName = $('#regName');
const regPass = $('#regPass');
const regPass2 = $('#regPass2');
const guestBtn = $('#guestBtn');
const authSecureWarning = $('#authSecureWarning');
const accountBtn = $('#accountBtn');
const accountMenu = $('#accountMenu');
const avatar = $('#avatar');
const menuName = $('#menuName');
const menuSaved = $('#menuSaved');
const menuLogin = $('#menuLogin');
const menuLogout = $('#menuLogout');
const savePill = $('#savePill');
const selectBtn = $('#selectBtn');
const selectionBar = $('#selectionBar');
const selCount = $('#selCount');
const selAll = $('#selAll');
const selAlbum = $('#selAlbum');
const selMove = $('#selMove');
const selDelete = $('#selDelete');
const selCancel = $('#selCancel');

/* ---------------- 状态 ---------------- */
const OV_KEY = 'photonest.overrides.v2';

function readAllOverrides() {
  try {
    const raw = localStorage.getItem(OV_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch (e) { return {}; }
}
let allOverrides = readAllOverrides();
let overrides = {};

function loadOverrides(userId) {
  overrides = userId && allOverrides[userId] ? allOverrides[userId] : {};
}
function saveOverrides() {
  if (!state.user) return;
  allOverrides[state.user.id] = overrides;
  try { localStorage.setItem(OV_KEY, JSON.stringify(allOverrides)); } catch (e) { /* 隐私模式下忽略 */ }
}

const state = {
  photos: [],
  album: 'all',
  category: 'all',
  subcategory: 'all',
  type: 'all',
  typeSub: 'all',
  burstOnly: false,
  query: '',
  sort: 'date-desc',
  filters: { season: 'all', people: 'all', year: 'all', game: 'all' },
  busy: false,
  cancel: false,
  lightboxId: null,
  viewIds: [],
  user: null,
  guest: false,
  savedCount: 0,
  saveDisabled: false,
  saveChain: Promise.resolve(),
  demoLoaded: false,
  selecting: false,
  selected: new Set(),
};

let toastTimer = null;
function toast(message, ms = 2800) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

/* ---------------- 小工具 ---------------- */
const pad = (n) => String(n).padStart(2, '0');
function fmtShort(ms) {
  const d = new Date(ms);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
function fmtDateTime(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fmtSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
function monthKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
function monthLabel(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
}
function usedAlbumCount() {
  return new Set(state.photos.filter((p) => p.category && p.category !== 'other').map((p) => p.category)).size;
}

function filterSummary() {
  const bits = [];
  if (state.category !== 'all') bits.push(categoryName(state.category));
  if (state.subcategory !== 'all') bits.push(subName(state.category, state.subcategory));
  if (state.type !== 'all') bits.push(typeName(state.type));
  if (state.typeSub !== 'all') bits.push(typeSubName(state.type, state.typeSub));
  if (state.filters.season !== 'all' && SEASON_MAP[state.filters.season]) bits.push(SEASON_MAP[state.filters.season].name);
  if (state.burstOnly) bits.push('连拍');
  return bits.filter(Boolean);
}

/* ---------------- 进度 ---------------- */
function showProgress(title, total) {
  progressTitle.textContent = title;
  progressBar.style.width = '0%';
  progressCount.textContent = total ? `0 / ${total}` : '';
  progressFile.textContent = '';
  progress.classList.remove('hidden');
}
function updateProgress(done, total, name) {
  const ratio = total ? Math.round((done / total) * 100) : 0;
  progressBar.style.width = `${ratio}%`;
  progressCount.textContent = `${done} / ${total}`;
  if (name) progressFile.textContent = name;
}
function hideProgress() {
  progress.classList.add('hidden');
}

/* ---------------- 导入 ---------------- */
function fileKey(file) {
  return `${file.webkitRelativePath || file._path || file.name}|${file.size}|${file.lastModified}`;
}

async function buildPhoto(file) {
  const path = file.webkitRelativePath || file._path || file.name;
  const meta = await readMeta(file);
  const photo = {
    id: `p${Math.random().toString(36).slice(2, 9)}`,
    key: fileKey(file),
    file,
    name: file.name,
    path,
    size: file.size,
    kind: meta.kind,
    date: file.lastModified || Date.now(),
    width: 0,
    height: 0,
    thumbUrl: null,
    thumbBlob: null,
    fullUrl: null,
    exif: meta.exif || null,
    animated: !!meta.animated,
    frames: meta.frames || 0,
    features: null,
    faceCount: 0,
    season: null,
    people: 'none',
    albumId: 'other',
    autoAlbumId: 'other',
    category: 'other',
    subcategory: null,
    type: 'other',
    typeSub: null,
    autoCategory: 'other',
    autoSubcategory: null,
    autoType: 'other',
    autoTypeSub: null,
    confidence: 0,
    reasons: [],
    scores: {},
    contentTag: null,
    gameTitle: null,
    manual: false,
    burst: false,
    saved: false,
    saveError: false,
    error: null,
  };

  if (meta.kind === 'video') {
    const poster = await videoPoster(file);
    if (poster) {
      photo.thumbUrl = poster.url;
      photo.thumbBlob = poster.blob;
      photo.width = poster.width;
      photo.height = poster.height;
    }
    photo.albumId = photo.autoAlbumId = 'video';
    photo.confidence = 0.99;
    photo.reasons = ['视频文件（按扩展名 / MIME 识别）'];
  } else {
    let bitmap = null;
    try {
      bitmap = await decodeImage(file);
    } catch (e) {
      photo.error = '无法解码';
      photo.reasons = ['浏览器无法解码该格式（HEIC / RAW 需先转成 JPG）'];
      photo.confidence = 0.2;
      photo.season = seasonOf(photo.date);
      applyAutoTaxonomy(photo);
      return finalize(photo);
    }
    try {
      const result = await analyzeBitmap(bitmap, {
        name: file.name,
        path,
        exif: photo.exif,
        kind: 'image',
        animated: photo.animated,
        frames: photo.frames,
      });
      photo.width = result.width;
      photo.height = result.height;
      photo.features = result.features;
      photo.faceCount = result.faceCount || 0;
      photo.albumId = result.albumId;
      photo.autoAlbumId = result.albumId;
      photo.confidence = result.confidence;
      photo.reasons = result.reasons;
      photo.scores = result.scores;
      photo.contentTag = result.contentTag;
      photo.gameTitle = result.gameTitle;
      const thumb = await makeThumb(bitmap);
      if (thumb) {
        photo.thumbUrl = thumb.url;
        photo.thumbBlob = thumb.blob;
      }
    } catch (e) {
      console.warn('分析失败', file.name, e);
      photo.error = '分析失败';
      photo.reasons = ['分析过程出错，已放入未分类'];
    } finally {
      try { bitmap.close?.(); } catch (e) { /* ignore */ }
    }
  }

  if (photo.exif && photo.exif.date) photo.date = photo.exif.date.getTime();
  photo.season = seasonOf(photo.date);
  photo.people = peopleOf(photo.faceCount);
  applyAutoTaxonomy(photo);
  return finalize(photo);
}

function finalize(photo) {
  const ov = overrides[photo.key];
  if (ov) applyOverride(photo, ov);
  photo.manual = !!ov;
  return photo;
}

function updateAccountUI() {
  if (!avatar) return;
  const name = state.user ? state.user.username : '访客';
  avatar.textContent = name.slice(0, 1).toUpperCase();
  menuName.textContent = name;
  if (state.user) {
    menuSaved.textContent = `已保存 ${state.savedCount} 张照片`;
    savePill.textContent = state.saveDisabled ? '未保存' : `已保存 ${state.savedCount} 张`;
    savePill.className = `save-pill ${state.saveDisabled ? 'guest' : 'saved'}`;
    menuLogout.classList.remove('hidden');
    menuLogin.classList.add('hidden');
  } else {
    menuSaved.textContent = '访客模式：照片不会保存';
    savePill.textContent = '访客';
    savePill.className = 'save-pill guest';
    menuLogout.classList.add('hidden');
    menuLogin.classList.remove('hidden');
  }
  const welcomeNote = $('#welcomeNote');
  if (welcomeNote) {
    welcomeNote.textContent = state.user
      ? '纯前端运行 · 本地账户 · 照片保存在这台设备的浏览器里 · 不上传'
      : '访客模式 · 照片不会保存 · 刷新页面后清空';
  }
}

/** 把一张照片写进当前账户的本机相册（串行队列，避免并发写） */
function persistPhoto(photo, { count = true } = {}) {
  if (!state.user || state.saveDisabled) return Promise.resolve(false);
  const user = state.user;
  const run = state.saveChain.then(async () => {
    try {
      await library.savePhoto(user.id, photo);
      photo.saved = true;
      photo.saveError = false;
      if (count) state.savedCount += 1;
    } catch (e) {
      console.warn('保存到本机失败', e);
      photo.saved = false;
      photo.saveError = true;
      if (e && (e.name === 'QuotaExceededError' || /quota|space/i.test(e.message || ''))) {
        state.saveDisabled = true;
        toast('本机存储空间不足，照片只保留在本次会话里', 5200);
      }
    }
    updateAccountUI();
    return photo.saved;
  });
  state.saveChain = run.catch(() => false);
  return run;
}

async function addFiles(inputFiles) {
  if (state.busy) { toast('正在处理中，请稍候…'); return; }
  const all = [...inputFiles];
  const files = all.filter(isSupportedFile);
  if (!files.length) {
    toast('没有找到可识别的照片或视频（支持 jpg / png / webp / gif / heic / mp4 / mov 等）');
    return;
  }

  const known = new Set(state.photos.map((p) => p.key));
  const queue = [];
  for (const f of files) {
    const key = fileKey(f);
    if (known.has(key)) continue;
    known.add(key);
    queue.push(f);
  }
  if (!queue.length) { toast('这些照片已经在相册里了'); return; }
  const skipped = all.length - files.length;
  const savedBefore = state.savedCount;

  state.busy = true;
  state.cancel = false;
  const started = performance.now();
  showProgress('正在本地识别…', queue.length);

  let cursor = 0;
  let done = 0;
  let failed = 0;
  let firstRender = false;

  const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
    while (!state.cancel) {
      const idx = cursor++;
      if (idx >= queue.length) return;
      const file = queue[idx];
      try {
        const photo = await buildPhoto(file);
        if (photo) {
          state.photos.push(photo);
          if (state.user) persistPhoto(photo);
          if (!firstRender) {
            firstRender = true;
            renderAll();
          }
        }
      } catch (e) {
        failed++;
        console.warn('处理失败', file.name, e);
      }
      done++;
      updateProgress(done, queue.length, file.name);
      await new Promise((r) => setTimeout(r, 0));
    }
  });

  await Promise.all(workers);
  markBursts(state.photos);
  const wasCancelled = state.cancel && done < queue.length;
  state.busy = false;
  state.cancel = false;

  if (state.user && !state.saveDisabled) {
    progressTitle.textContent = '正在保存到本机…';
    progressBar.style.width = '100%';
    await state.saveChain;
  }

  hideProgress();
  renderAll();
  const savedNow = state.savedCount - savedBefore;

  const secs = ((performance.now() - started) / 1000).toFixed(1);
  if (wasCancelled) {
    toast(`已停止，保留已识别的 ${state.photos.length} 张`);
  } else {
    let msg = `识别完成 ${state.photos.length} 张 · ${usedAlbumCount()} 个分类 · ${secs} 秒`;
    if (savedNow > 0) msg += ` · 已保存 ${savedNow} 张到本机`;
    else if (state.saveDisabled) msg += ' · 本机空间不足，未保存';
    else if (!state.user) msg += ' · 访客模式未保存';
    if (failed) msg += ` · ${failed} 个失败`;
    if (skipped) msg += ` · 跳过 ${skipped} 个非图片文件`;
    toast(msg, 5200);
  }
}

/* ---------------- 选择与拖拽 ---------------- */
async function collectFiles(dataTransfer) {
  const items = [...(dataTransfer.items || [])];
  const entries = items.map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean);
  if (!entries.length) return [...dataTransfer.files];

  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      file._path = prefix + file.name;
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const readBatch = () => new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      let batch;
      do {
        batch = await readBatch();
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      } while (batch.length);
    }
  };
  for (const entry of entries) await walk(entry, '');
  return out;
}

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!authScreen.classList.contains('hidden')) return;
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dragOverlay.classList.remove('hidden');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dragOverlay.classList.add('hidden');
});
window.addEventListener('dragover', (e) => {
  if (authScreen.classList.contains('hidden') && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault();
});
window.addEventListener('drop', async (e) => {
  if (!authScreen.classList.contains('hidden')) return;
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  dragDepth = 0;
  dragOverlay.classList.add('hidden');
  try {
    const files = await collectFiles(e.dataTransfer);
    if (files.length) addFiles(files);
  } catch (err) {
    console.warn(err);
    toast('读取文件夹失败，请改用“选择文件夹”');
  }
});

/* ---------------- 渲染 ---------------- */
function cardElement(p, index) {
  const cat = CATEGORY_MAP[p.category] || CATEGORY_MAP.other;
  const el = document.createElement('article');
  el.className = `card${state.selecting ? ' selecting' : ''}${state.selected.has(p.id) ? ' selected' : ''}`;
  el.draggable = !state.selecting;
  el.tabIndex = 0;
  el.dataset.id = p.id;
  el.style.setProperty('--c', cat.color);

  const conf = Math.round((p.confidence || 0) * 100);
  const confClass = p.confidence >= 0.72 ? 'high' : p.confidence >= 0.5 ? 'mid' : 'low';
  const sub = p.subcategory ? subName(p.category, p.subcategory) : '';
  const label = sub ? `${cat.name} · ${sub}` : cat.name;
  const typeLabel = typeName(p.type) + (p.typeSub ? ` · ${typeSubName(p.type, p.typeSub)}` : '');
  const bits = [fmtShort(p.date), typeLabel];
  if (p.season && SEASON_MAP[p.season]) bits.push(SEASON_MAP[p.season].name);
  if (p.burst) bits.push('连拍');
  if (p.manual) bits.push('手动');

  const media = p.thumbUrl
    ? `<img src="${p.thumbUrl}" alt="" loading="lazy" decoding="async" draggable="false">`
    : `<div class="ph ${p.kind}">${p.kind === 'video' ? '▶' : '—'}</div>`;

  el.innerHTML = `
    <div class="thumb">
      ${media}
      <span class="badge" style="--c:${cat.color}"><i></i>${esc(label)}</span>
      <span class="conf ${confClass}" title="自动识别置信度 ${conf}%">${conf}</span>
      ${p.error ? `<span class="warn-dot" title="${esc(p.error)}">!</span>` : ''}
      ${state.selecting ? `<span class="pick ${state.selected.has(p.id) ? 'on' : ''}"></span>` : ''}
      <div class="card-overlay">
        <span class="card-name" title="${esc(p.path)}">${esc(p.name)}</span>
        <span class="card-sub">${esc(bits.join(' · '))}</span>
      </div>
    </div>`;
  if (index < 40) el.style.animationDelay = `${Math.min(index * 18, 360)}ms`;
  else el.style.animation = 'none';
  return el;
}

function monthHead(label, count) {
  const el = document.createElement('div');
  el.className = 'month-head';
  el.innerHTML = `<h3>${esc(label)}</h3><span>${count} 张</span>`;
  return el;
}

function getVisiblePhotos() {
  const f = state.filters;
  const q = state.query.trim().toLowerCase();
  let list = state.photos.slice();

  if (state.burstOnly) list = list.filter((p) => p.burst);
  if (state.category !== 'all') list = list.filter((p) => p.category === state.category);
  if (state.subcategory !== 'all') list = list.filter((p) => p.subcategory === state.subcategory);
  if (state.type !== 'all') list = list.filter((p) => p.type === state.type);
  if (state.typeSub !== 'all') list = list.filter((p) => p.typeSub === state.typeSub);

  if (f.season !== 'all') list = list.filter((p) => p.season === f.season);
  if (f.people !== 'all') list = list.filter((p) => p.people === f.people);
  if (f.year !== 'all') list = list.filter((p) => String(new Date(p.date).getFullYear()) === String(f.year));
  if (f.game !== 'all') list = list.filter((p) => (p.gameTitle || '') === f.game);

  if (q) {
    list = list.filter((p) => {
      const cat = CATEGORY_MAP[p.category];
      return [p.name, p.path, p.gameTitle, p.contentTag,
        cat ? cat.name : '', p.subcategory ? subName(p.category, p.subcategory) : '',
        typeName(p.type), p.typeSub ? typeSubName(p.type, p.typeSub) : '', fmtDate(p.date)]
        .some((v) => v && String(v).toLowerCase().includes(q));
    });
  }

  const s = state.sort;
  if (s === 'date-asc') list.sort((a, b) => a.date - b.date);
  else if (s === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));
  else if (s === 'conf-asc') list.sort((a, b) => (a.confidence || 0) - (b.confidence || 0));
  else list.sort((a, b) => b.date - a.date);

  return list;
}

function hasExtraFilters() {
  const f = state.filters;
  return f.season !== 'all' || f.people !== 'all' || f.year !== 'all' || f.game !== 'all'
    || state.category !== 'all' || state.subcategory !== 'all'
    || state.type !== 'all' || state.typeSub !== 'all' || state.burstOnly;
}

function renderGrid() {
  const list = getVisiblePhotos();
  state.viewIds = list.map((p) => p.id);
  grid.innerHTML = '';
  grid.classList.toggle('selecting', state.selecting);

  if (!list.length) {
    grid.classList.add('hidden');
    emptyView.classList.remove('hidden');
    updateViewHead(0);
    return;
  }
  grid.classList.remove('hidden');
  emptyView.classList.add('hidden');

  const frag = document.createDocumentFragment();
  const groupByMonth = state.category === 'all' && state.type === 'all' && !state.query && !hasExtraFilters() && state.sort.startsWith('date') && state.photos.length >= 28;

  if (groupByMonth) {
    const counts = new Map();
    for (const p of list) {
      const key = monthKey(p.date);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    let last = '';
    list.forEach((p, i) => {
      const key = monthKey(p.date);
      if (key !== last) {
        last = key;
        frag.appendChild(monthHead(monthLabel(p.date), counts.get(key)));
      }
      frag.appendChild(cardElement(p, i));
    });
  } else {
    list.forEach((p, i) => frag.appendChild(cardElement(p, i)));
  }

  grid.appendChild(frag);
  updateViewHead(list.length);
}

function updateViewHead(count) {
  const total = state.photos.length;
  const cat = state.category === 'all' ? null : (CATEGORY_MAP[state.category] || CATEGORY_MAP.other);
  const bits = filterSummary();
  if (!cat) {
    viewTitle.textContent = '全部照片';
    viewSub.textContent = count === total
      ? `共 ${total} 张 · ${usedAlbumCount()} 个内容分类`
      : `筛选出 ${count} 张 / 共 ${total} 张${bits.length ? ` · ${bits.join(' · ')}` : ''}`;
  } else {
    viewTitle.textContent = cat.name;
    const detail = bits.filter((b) => b !== cat.name);
    viewSub.textContent = `${cat.desc} · ${count} 张${detail.length ? ` · ${detail.join(' · ')}` : ''}`;
  }
  if (menuBurstCount) menuBurstCount.textContent = String(state.photos.filter((p) => p.burst).length);
  if (menuBurst) menuBurst.classList.toggle('active', state.burstOnly);
}

function setSelecting(on) {
  state.selecting = on;
  if (!on) state.selected.clear();
  if (selectBtn) {
    selectBtn.textContent = on ? '取消' : '选择';
    selectBtn.classList.toggle('active', on);
  }
  selectionBar.classList.toggle('hidden', !on);
  updateSelectionUI();
  renderGrid();
}

function toggleSelect(id) {
  if (!id) return;
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  const card = grid.querySelector(`.card[data-id="${id}"]`);
  if (card) {
    card.classList.toggle('selected', state.selected.has(id));
    const pick = card.querySelector('.pick');
    if (pick) pick.classList.toggle('on', state.selected.has(id));
  }
  updateSelectionUI();
}

function updateSelectionUI() {
  if (!selCount) return;
  const n = state.selected.size;
  selCount.textContent = `已选 ${n} 张`;
  selMove.disabled = n === 0 || !selAlbum.value;
  selDelete.disabled = n === 0;
  selAll.textContent = n > 0 && n === state.viewIds.length ? '取消全选' : '全选';
}

function selectAllVisible() {
  if (state.selected.size === state.viewIds.length) state.selected.clear();
  else state.selected = new Set(state.viewIds);
  renderGrid();
  updateSelectionUI();
}

function endSelecting() {
  state.selecting = false;
  state.selected.clear();
  selectBtn.textContent = '选择';
  selectBtn.classList.remove('active');
  selectionBar.classList.add('hidden');
}

async function moveSelected() {
  const category = selAlbum.value;
  const ids = [...state.selected];
  if (!ids.length || !category) return;
  const list = ids.map((id) => state.photos.find((p) => p.id === id)).filter(Boolean);
  for (const p of list) {
    p.category = category;
    p.subcategory = null;
    p.manual = true;
    overrides[p.key] = { category, subcategory: null, type: p.type, typeSub: p.typeSub };
    if (state.user && p.saved) persistPhoto(p, { count: false });
  }
  saveOverrides();
  endSelecting();
  renderAll();
  toast(`已把 ${list.length} 张移到「${categoryName(category)}」`);
}

async function deleteSelected() {
  const ids = [...state.selected];
  const list = ids.map((id) => state.photos.find((p) => p.id === id)).filter(Boolean);
  if (!list.length) return;
  if (!confirm(`删除选中的 ${list.length} 张照片？只删除本机相册记录，原文件不受影响。`)) return;

  if (state.user) {
    try { await state.saveChain; } catch (e) { /* ignore */ }
    for (const p of list) {
      try {
        await library.deletePhoto(state.user.id, p.key);
        if (p.saved) state.savedCount = Math.max(0, state.savedCount - 1);
      } catch (e) {
        console.warn('删除失败', p.name, e);
      }
    }
  }

  for (const p of list) {
    if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
    if (p.fullUrl) URL.revokeObjectURL(p.fullUrl);
    delete overrides[p.key];
  }
  const remove = new Set(ids);
  state.photos = state.photos.filter((p) => !remove.has(p.id));
  saveOverrides();
  endSelecting();
  renderAll();
  updateAccountUI();
  toast(`已删除 ${list.length} 张`);
}

function coverFor(albumId) {
  let best = null;
  for (const p of state.photos) {
    if (p.albumId !== albumId || !p.thumbUrl) continue;
    if (!best || p.date > best.date) best = p;
  }
  return best ? best.thumbUrl : null;
}

function countsByAlbum() {
  const counts = Object.create(null);
  for (const p of state.photos) counts[p.albumId] = (counts[p.albumId] || 0) + 1;
  return counts;
}

function renderSidebar() {
  const counts = countsByAlbum();
  countAll.textContent = state.photos.length;
  countBurst.textContent = state.photos.filter((p) => p.burst).length;
  statLine.textContent = `${state.photos.length} 张 · ${fmtSize(state.photos.reduce((s, p) => s + p.size, 0))} · ${usedAlbumCount()} 个分类${state.user ? ` · 已保存 ${state.savedCount} 张` : ' · 访客未保存'}`;

  $$('.nav-item[data-view="all"], .nav-item[data-view="burst"]').forEach((el) => {
    el.classList.toggle('active', state.album === el.dataset.view);
  });

  const rows = [];
  for (const album of ALBUMS) {
    const count = counts[album.id] || 0;
    if (!count) continue;
    const cover = coverFor(album.id);
    rows.push(`
      <button class="nav-item ${state.album === album.id ? 'active' : ''}" data-view="${album.id}" title="${esc(album.desc)}">
        <span class="nav-cover" style="--c:${album.color}">
          ${cover ? `<img src="${cover}" alt="">` : `<b>${esc(album.name[0])}</b>`}
        </span>
        <span class="nav-label">${esc(album.name)}</span>
        <b>${count}</b>
      </button>`);
  }
  albumNav.innerHTML = rows.join('');
}

function countPhotos({ category = 'all', sub = 'all', type = 'all', typeSub = 'all', season = 'all' } = {}) {
  return state.photos.filter((p) => {
    if (category !== 'all' && p.category !== category) return false;
    if (sub !== 'all' && p.subcategory !== sub) return false;
    if (type !== 'all' && p.type !== type) return false;
    if (typeSub !== 'all' && p.typeSub !== typeSub) return false;
    if (season !== 'all' && p.season !== season) return false;
    return true;
  }).length;
}

function renderSeasonChips() {
  const base = { category: state.category, sub: state.subcategory, type: state.type, typeSub: state.typeSub };
  const allCount = countPhotos(base);
  seasonChips.innerHTML = [
    `<button class="chip ${state.filters.season === 'all' ? 'active season-active' : ''}" data-season="all">全部<i>${allCount}</i></button>`,
    ...SEASONS.map((s) => {
      const n = countPhotos({ ...base, season: s.id });
      return `<button class="chip ${state.filters.season === s.id ? 'active season-active' : ''}" data-season="${s.id}">${s.name}<i>${n}</i></button>`;
    }),
  ].join('');
}

function scrollActiveRow(container, selector) {
  if (!container) return;
  const el = container.querySelector(selector);
  const left = el ? Math.max(0, el.offsetLeft - 8) : 0;
  requestAnimationFrame(() => {
    container.scrollTo({ left, behavior: 'smooth' });
  });
}

function renderCategoryChips() {
  const base = { type: state.type, typeSub: state.typeSub, season: state.filters.season };
  let html = `<button class="chip cat ${state.category === 'all' ? 'active' : ''}" data-category="all">全部<i>${countPhotos(base)}</i></button>`;
  for (const c of CATEGORIES) {
    const active = state.category === c.id;
    const n = countPhotos({ ...base, category: c.id });
    html += `<button class="chip cat ${active ? 'active' : ''}" data-category="${c.id}">${esc(c.name)}<i>${n}</i></button>`;
    if (active && c.subs.length) {
      html += `<span class="sub-mark">↳</span>`;
      const allSubN = countPhotos({ ...base, category: c.id });
      html += `<button class="chip sub-chip ${state.subcategory === 'all' ? 'active' : ''}" data-category="${c.id}" data-sub="all">全部<i>${allSubN}</i></button>`;
      for (const s of c.subs) {
        const sn = countPhotos({ ...base, category: c.id, sub: s.id });
        html += `<button class="chip sub-chip ${state.subcategory === s.id ? 'active' : ''}" data-category="${c.id}" data-sub="${s.id}">${esc(s.name)}<i>${sn}</i></button>`;
      }
      html += `<span class="tax-sep"></span>`;
    }
  }
  categoryChips.innerHTML = html;
  scrollActiveRow(categoryChips, '.chip.cat.active');
}

function renderTypeChips() {
  const base = { category: state.category, sub: state.subcategory, season: state.filters.season };
  let html = `<button class="chip ${state.type === 'all' ? 'active' : ''}" data-type="all">全部<i>${countPhotos(base)}</i></button>`;
  for (const t of TYPES) {
    const active = state.type === t.id;
    const n = countPhotos({ ...base, type: t.id });
    html += `<button class="chip ${t.id === 'ai' ? 'ai' : ''} ${active ? 'active' : ''}" data-type="${t.id}">${esc(t.name)}<i>${n}</i></button>`;
    if (active && t.subs.length) {
      html += `<span class="sub-mark">↳</span>`;
      const allSubN = countPhotos({ ...base, type: t.id });
      html += `<button class="chip sub-chip ${state.typeSub === 'all' ? 'active' : ''}" data-type="${t.id}" data-type-sub="all">全部<i>${allSubN}</i></button>`;
      for (const s of t.subs) {
        const sn = countPhotos({ ...base, type: t.id, typeSub: s.id });
        html += `<button class="chip sub-chip ${state.typeSub === s.id ? 'active' : ''}" data-type="${t.id}" data-type-sub="${s.id}">${esc(s.name)}<i>${sn}</i></button>`;
      }
      html += `<span class="tax-sep"></span>`;
    }
  }
  typeChips.innerHTML = html;
  scrollActiveRow(typeChips, '.chip.active[data-type]');
}

function renderTaxonomy() {
  renderSeasonChips();
  renderCategoryChips();
  renderTypeChips();
}

function renderFilters() {
  renderTaxonomy();
}

function renderAll() {
  const hasPhotos = state.photos.length > 0;
  welcome.classList.toggle('hidden', hasPhotos);
  workspace.classList.toggle('hidden', !hasPhotos);
  document.body.classList.toggle('has-photos', hasPhotos);
  if (!hasPhotos) {
    grid.innerHTML = '';
    state.viewIds = [];
    return;
  }

  renderSidebar();
  renderFilters();
  renderGrid();
}

/* ---------------- 大图 ---------------- */
function currentPhoto() {
  return state.photos.find((p) => p.id === state.lightboxId) || null;
}

function ensureFullUrl(p) {
  if (!p.fullUrl) {
    try { p.fullUrl = URL.createObjectURL(p.file); } catch (e) { return ''; }
  }
  return p.fullUrl;
}

function metaRows(p) {
  const rows = [];
  const push = (k, v) => { if (v) rows.push(`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`); };
  push('拍摄时间', fmtDateTime(p.date));
  if (p.width) push('尺寸', `${p.width} × ${p.height}`);
  push('文件大小', fmtSize(p.size));
  push('分类', `${categoryName(p.category)}${p.subcategory ? ` · ${subName(p.category, p.subcategory)}` : ''}`);
  push('类型', `${typeName(p.type)}${p.typeSub ? ` · ${typeSubName(p.type, p.typeSub)}` : ''}`);
  if (p.exif) {
    push('相机', [p.exif.make, p.exif.model].filter(Boolean).join(' '));
    push('镜头', p.exif.lens);
    if (p.exif.fNumber) push('光圈', `f/${p.exif.fNumber}`);
    if (p.exif.exposure) push('快门', formatExposure(p.exif.exposure));
    if (p.exif.iso) push('ISO', p.exif.iso);
    push('软件', p.exif.software);
  }
  if (p.gameTitle) push('游戏', p.gameTitle);
  if (p.kind === 'image') push('人脸候选', `${p.faceCount || 0} 处（估计）`);
  push('原始路径', p.path);
  return rows.join('');
}

function renderLightbox() {
  const p = currentPhoto();
  if (!p) { closeLightbox(); return; }

  const cat = CATEGORY_MAP[p.category] || CATEGORY_MAP.other;
  lbName.textContent = p.name;
  lbPath.textContent = p.path;

  const tags = taxonomyTags(p).map((t) => `<span class="tag" style="--c:${t.color}">${esc(t.name)}</span>`);
  if (p.gameTitle) tags.push(`<span class="tag" style="--c:#8b5cf6">${esc(p.gameTitle)}</span>`);
  if (p.season && SEASON_MAP[p.season]) tags.push(`<span class="tag" style="--c:${SEASON_MAP[p.season].color}">${SEASON_MAP[p.season].name}</span>`);
  if (p.burst) tags.push(`<span class="tag" style="--c:#94a3b8">连拍</span>`);
  if (p.manual) tags.push(`<span class="tag" style="--c:#ffb020">手动改判</span>`);
  if (p.animated) tags.push(`<span class="tag" style="--c:#c084fc">动图${p.frames ? ` ${p.frames} 帧` : ''}</span>`);
  lbTags.innerHTML = tags.join('');

  const conf = Math.round((p.confidence || 0) * 100);
  lbConfBar.style.width = `${conf}%`;
  lbConfBar.style.background = cat.color;
  lbConf.textContent = `置信度 ${conf}% · ${confidenceLabel(p.confidence || 0)}`;

  lbAlbum.value = p.category;
  lbSub.innerHTML = `<option value="all">全部子类</option>` +
    subsFor(p.category).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  lbSub.value = p.subcategory || 'all';
  lbSub.disabled = !subsFor(p.category).length;
  lbType.value = p.type;
  lbTypeSub.innerHTML = `<option value="all">全部子类</option>` +
    typeSubsFor(p.type).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  lbTypeSub.value = p.typeSub || 'all';
  lbTypeSub.disabled = !typeSubsFor(p.type).length;

  lbReasons.innerHTML = (p.reasons || []).length
    ? p.reasons.map((r) => `<span class="reason">${esc(r)}</span>`).join('')
    : '<span class="reason muted">暂无判断依据</span>';
  lbMeta.innerHTML = metaRows(p);

  if (p.error) {
    lbStage.innerHTML = `<div class="lb-error"><b>${esc(p.error)}</b><p>${esc(p.reasons[0] || '')}</p></div>`;
  } else if (p.kind === 'video' && !p.thumbUrl) {
    lbStage.innerHTML = '<div class="lb-error"><b>视频文件</b><p>示例视频是占位文件，没有可预览的画面；真实视频会显示首帧与播放器</p></div>';
  } else if (p.kind === 'video') {
    lbStage.innerHTML = `<video controls autoplay playsinline src="${ensureFullUrl(p)}"></video>`;
  } else {
    lbStage.innerHTML = `<img src="${ensureFullUrl(p)}" alt="${esc(p.name)}">`;
  }

  const list = state.viewIds.map((id) => state.photos.find((x) => x.id === id)).filter(Boolean);
  const idx = list.findIndex((x) => x.id === p.id);
  lbPrev.disabled = idx <= 0;
  lbNext.disabled = idx < 0 || idx >= list.length - 1;
  lbPrev.style.visibility = idx <= 0 ? 'hidden' : 'visible';
  lbNext.style.visibility = idx < 0 || idx >= list.length - 1 ? 'hidden' : 'visible';
}

function openLightbox(id) {
  toastEl.classList.remove('show');
  if (state.lightboxId && state.lightboxId !== id) {
    const prev = state.photos.find((p) => p.id === state.lightboxId);
    if (prev && prev.fullUrl) { URL.revokeObjectURL(prev.fullUrl); prev.fullUrl = null; }
  }
  state.lightboxId = id;
  lightbox.classList.remove('hidden');
  document.body.classList.add('locked');
  renderLightbox();
}

function closeLightbox() {
  const p = currentPhoto();
  if (p && p.fullUrl) { URL.revokeObjectURL(p.fullUrl); p.fullUrl = null; }
  state.lightboxId = null;
  lightbox.classList.add('hidden');
  document.body.classList.remove('locked');
  lbStage.innerHTML = '';
}

function goLightbox(delta) {
  const list = state.viewIds.map((id) => state.photos.find((x) => x.id === id)).filter(Boolean);
  const idx = list.findIndex((x) => x.id === state.lightboxId);
  if (idx < 0) return;
  const next = list[idx + delta];
  if (next) openLightbox(next.id);
}

/* ---------------- 改判 ---------------- */
function assignTaxonomy(photoId, fields = {}, manual = true) {
  const p = state.photos.find((x) => x.id === photoId);
  if (!p) return;
  const next = {
    category: fields.category !== undefined ? fields.category : p.category,
    subcategory: fields.subcategory !== undefined ? fields.subcategory : p.subcategory,
    type: fields.type !== undefined ? fields.type : p.type,
    typeSub: fields.typeSub !== undefined ? fields.typeSub : p.typeSub,
  };
  if (!CATEGORY_MAP[next.category]) next.category = 'other';
  if (!TYPE_MAP[next.type]) next.type = 'other';
  if (next.subcategory && !subsFor(next.category).some((s) => s.id === next.subcategory)) next.subcategory = null;
  if (next.typeSub && !typeSubsFor(next.type).some((s) => s.id === next.typeSub)) next.typeSub = null;
  if (p.category === next.category && p.subcategory === next.subcategory
    && p.type === next.type && p.typeSub === next.typeSub && p.manual === manual) return;

  p.category = next.category;
  p.subcategory = next.subcategory;
  p.type = next.type;
  p.typeSub = next.typeSub;
  p.manual = manual;
  if (manual) {
    overrides[p.key] = {
      category: p.category,
      subcategory: p.subcategory,
      type: p.type,
      typeSub: p.typeSub,
    };
  } else {
    delete overrides[p.key];
  }
  saveOverrides();
  if (state.user && p.saved) persistPhoto(p, { count: false });
  renderTaxonomy();
  renderGrid();
  if (state.lightboxId === photoId) renderLightbox();
  const sub = p.subcategory ? ` · ${subName(p.category, p.subcategory)}` : '';
  toast(`已归入「${categoryName(p.category)}${sub}」${manual ? '，并记住这次修改' : ''}`);
}

/* 兼容旧的调用：只改内容分类 */
function assign(photoId, albumId, manual = true) {
  const cat = albumId === 'portrait' ? 'people'
    : albumId === 'food' ? 'food'
      : ['landscape', 'night', 'panorama'].includes(albumId) ? 'landscape'
        : albumId === 'architecture' || albumId === 'nature' ? albumId : 'other';
  assignTaxonomy(photoId, { category: cat, subcategory: null }, manual);
}

/* ---------------- 导出 ---------------- */
async function exportZip() {
  if (!state.photos.length) { toast('还没有可导出的照片'); return; }
  const stamp = fmtDate(Date.now());
  const root = `拾光相册_${stamp}`;
  const entries = [];
  const usedByAlbum = new Map();

  for (const p of state.photos) {
    const catName = categoryName(p.category);
    if (!usedByAlbum.has(catName)) usedByAlbum.set(catName, new Set());
    const name = uniqueFileName(safeFileName(p.name), usedByAlbum.get(catName));
    entries.push({ path: `${root}/${catName}/${name}`, file: p.file });
  }

  const totalBytes = state.photos.reduce((s, p) => s + p.size, 0);
  if (totalBytes > 1.3e9) {
    toast('照片总量较大（超过 1.3GB），浏览器打包可能失败；建议桌面版用「整理到文件夹」', 5000);
  }

  showProgress('正在打包照片…', entries.length);
  try {
    const blob = await buildZip(entries, (done, total, path) => {
      updateProgress(done, total, path.split('/').slice(2).join('/'));
    });
    downloadBlob(blob, `${root}.zip`);
    toast(`ZIP 已导出：${state.photos.length} 张，${fmtSize(blob.size)}`, 4200);
  } catch (e) {
    console.error(e);
    toast(`打包失败：${e.message}（照片过多时可改用桌面版「整理到文件夹」）`, 5000);
  } finally {
    hideProgress();
  }
}

function exportData(kind) {
  if (!state.photos.length) { toast('还没有可导出的照片'); return; }
  const stamp = fmtDate(Date.now());
  if (kind === 'json') {
    const blob = new Blob([JSON.stringify(photosToJson(state.photos), null, 2)], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `拾光相册-整理结果-${stamp}.json`);
    toast('JSON 清单已导出');
  } else if (kind === 'csv') {
    const blob = new Blob([`\ufeff${photosToCsv(state.photos)}`], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `拾光相册-整理结果-${stamp}.csv`);
    toast('CSV 表格已导出（Excel 可直接打开）');
  } else if (kind === 'zip') {
    exportZip();
  }
}

async function organizeToFolder() {
  if (!state.photos.length) { toast('先导入照片'); return; }
  if (location.protocol === 'file:') {
    toast('请用 start.bat 启动本地服务后再使用；file:// 下浏览器不允许写文件夹');
    return;
  }
  if (typeof window.showDirectoryPicker !== 'function') {
    toast('当前浏览器不支持直接写入文件夹，请用 Chrome / Edge 桌面版，或改用「导出 ZIP」');
    return;
  }

  let dir;
  try {
    dir = await window.showDirectoryPicker({ id: 'photonest', mode: 'readwrite' });
  } catch (e) {
    return; // 用户取消
  }

  const groups = new Map();
  for (const p of state.photos) {
    const key = p.category || 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }

  const total = state.photos.length;
  showProgress('正在复制到文件夹…', total);
  let done = 0;
  state.cancel = false;

  try {
    for (const [categoryId, list] of groups) {
      const folderName = categoryName(categoryId);
      const folder = await dir.getDirectoryHandle(folderName, { create: true });
      const used = new Set();
      for (const p of list) {
        if (state.cancel) throw new Error('__cancel__');
        const name = uniqueFileName(safeFileName(p.name), used);
        const handle = await folder.getFileHandle(name, { create: true });
        const writable = await handle.createWritable();
        await writable.write(p.file);
        await writable.close();
        done++;
        updateProgress(done, total, `${folderName}/${name}`);
      }
    }
    toast(`已复制到「${dir.name}」下的分类文件夹，原文件未改动`, 5000);
  } catch (e) {
    if (e.message !== '__cancel__') {
      console.error(e);
      toast(`写入失败：${e.message}`, 5000);
    } else {
      toast(`已停止，复制了 ${done} 张`);
    }
  } finally {
    state.cancel = false;
    hideProgress();
  }
}

/* ---------------- 示例 ---------------- */
async function loadDemo() {
  if (state.busy) return;
  try {
    showProgress('正在载入示例照片…', 1);
    progressBar.style.width = '35%';
    const res = await fetch('demo/manifest.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('找不到示例数据');
    const manifest = await res.json();
    const files = [];
    for (let i = 0; i < manifest.length; i++) {
      const item = manifest[i];
      const r = await fetch(`demo/${encodeURIComponent(item.file)}`, { cache: 'no-store' });
      if (!r.ok) continue;
      const blob = await r.blob();
      const file = new File([blob], item.name, {
        type: blob.type || 'application/octet-stream',
        lastModified: item.mtime || Date.now(),
      });
      file._path = item.path || item.name;
      files.push(file);
      updateProgress(i + 1, manifest.length, item.name);
    }
    hideProgress();
    await addFiles(files);
  } catch (e) {
    hideProgress();
    console.error(e);
    toast(`示例载入失败：${e.message}`);
  }
}

/* ---------------- 账户与登录 ---------------- */
function switchAuthTab(tab) {
  const login = tab === 'login';
  $('#authTabLogin').classList.toggle('active', login);
  $('#authTabRegister').classList.toggle('active', !login);
  $('#authTabLogin').setAttribute('aria-selected', String(login));
  $('#authTabRegister').setAttribute('aria-selected', String(!login));
  loginForm.classList.toggle('hidden', !login);
  registerForm.classList.toggle('hidden', login);
  loginError.textContent = '';
  registerError.textContent = '';
  setTimeout(() => (login ? loginName : regName).focus(), 30);
}

function showAuth() {
  appShell.classList.add('hidden');
  authScreen.classList.remove('hidden');
  document.body.classList.remove('locked');
  switchAuthTab('login');
  const secure = auth.canUseAccounts();
  authSecureWarning.classList.toggle('hidden', secure);
  loginForm.querySelector('button[type="submit"]').disabled = !secure;
  registerForm.querySelector('button[type="submit"]').disabled = !secure;
  guestBtn.textContent = state.guest ? '返回访客模式 →' : '先不登录，访客试用 →';
}

async function enterApp(user) {
  state.user = user;
  state.guest = false;
  state.saveDisabled = false;
  loadOverrides(user.id);
  authScreen.classList.add('hidden');
  appShell.classList.remove('hidden');
  document.body.classList.remove('locked');

  state.photos = [];
  state.savedCount = 0;
  state.lightboxId = null;
  state.album = 'all';
  state.category = categoryFromHash();
  state.subcategory = 'all';
  state.type = 'all';
  state.typeSub = 'all';
  state.burstOnly = false;
  state.filters.season = 'all';
  state.viewIds = [];
  endSelecting();

  try {
    const records = await library.loadPhotos(user.id);
    state.photos = records.map(library.recordToPhoto);
    state.savedCount = records.length;
    markBursts(state.photos);
  } catch (e) {
    console.warn(e);
    toast(`读取本机相册失败：${e.message}`, 4500);
  }

  renderAll();
  updateAccountUI();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  if (state.photos.length) toast(`欢迎回来，${user.username} · 已恢复 ${state.photos.length} 张照片`, 3600);
  else toast(`欢迎，${user.username}`, 2200);

  maybeLoadDemo();
}

function enterGuest() {
  const keep = state.guest;
  state.user = null;
  state.guest = true;
  state.saveDisabled = false;
  if (!keep) {
    state.photos = [];
    state.savedCount = 0;
    overrides = {};
    state.lightboxId = null;
    state.category = categoryFromHash();
    state.subcategory = 'all';
    state.type = 'all';
    state.typeSub = 'all';
    state.burstOnly = false;
    state.filters.season = 'all';
    endSelecting();
  }
  authScreen.classList.add('hidden');
  appShell.classList.remove('hidden');
  renderAll();
  updateAccountUI();
  maybeLoadDemo();
  if (!keep) toast('访客模式：照片只保留在本次会话，刷新后清空', 4200);
}

function maybeLoadDemo() {
  const params = new URLSearchParams(location.search);
  if (state.demoLoaded || params.get('demo') !== '1') return;
  state.demoLoaded = true;
  loadDemo().then(() => {
    if (params.get('open') === '1' && state.viewIds.length) {
      setTimeout(() => openLightbox(state.viewIds[0]), 300);
    }
  });
}

async function handleAuthSubmit(event, mode) {
  event.preventDefault();
  const isLogin = mode === 'login';
  const errorEl = isLogin ? loginError : registerError;
  errorEl.textContent = '';
  const button = event.target.querySelector('button[type="submit"]');
  const original = button.textContent;
  button.disabled = true;
  button.textContent = isLogin ? '登录中…' : '创建中…';

  try {
    if (!auth.canUseAccounts()) {
      throw new Error('当前地址不是 HTTPS，浏览器不允许安全登录；请用 HTTPS 地址，或访客试用');
    }
    let user;
    if (isLogin) {
      user = await auth.login(loginName.value, loginPass.value);
    } else {
      if (regPass.value !== regPass2.value) throw new Error('两次输入的密码不一致');
      user = await auth.register(regName.value, regPass.value);
    }
    loginPass.value = '';
    regPass.value = '';
    regPass2.value = '';
    await enterApp(user);
  } catch (e) {
    errorEl.textContent = e.message || String(e);
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function bindAuthEvents() {
  $('#authTabLogin').addEventListener('click', () => switchAuthTab('login'));
  $('#authTabRegister').addEventListener('click', () => switchAuthTab('register'));
  loginForm.addEventListener('submit', (e) => handleAuthSubmit(e, 'login'));
  registerForm.addEventListener('submit', (e) => handleAuthSubmit(e, 'register'));

  $$('.pass-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? '隐藏' : '显示';
    });
  });

  guestBtn.addEventListener('click', () => {
    if (state.guest) {
      authScreen.classList.add('hidden');
      appShell.classList.remove('hidden');
      updateAccountUI();
    } else {
      enterGuest();
    }
  });

  accountBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = accountMenu.classList.toggle('hidden');
    accountBtn.setAttribute('aria-expanded', String(!open));
  });

  menuLogout.addEventListener('click', async () => {
    if (state.busy) {
      toast('正在识别或保存，请稍候再退出');
      return;
    }
    menuLogout.disabled = true;
    try { await state.saveChain; } catch (e) { /* ignore */ }
    auth.logout();
    location.reload();
  });

  menuLogin.addEventListener('click', () => {
    accountMenu.classList.add('hidden');
    accountBtn.setAttribute('aria-expanded', 'false');
    if (state.photos.length && !confirm('登录后会载入该账户的相册，当前访客照片不会保存。继续？')) return;
    showAuth();
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.account-wrap')) {
      accountMenu.classList.add('hidden');
      accountBtn.setAttribute('aria-expanded', 'false');
    }
  });
}

/* ---------------- 事件绑定 ---------------- */
function bindEvents() {
  const chooseFiles = () => fileInput.click();
  const chooseFolder = () => dirInput.click();

  $('#importBtn').addEventListener('click', chooseFiles);
  $('#browseFiles').addEventListener('click', chooseFiles);
  $('#browseFolder').addEventListener('click', chooseFolder);
  $('#heroImport').addEventListener('click', chooseFolder);
  $('#demoBtn').addEventListener('click', loadDemo);
  $('#heroDemo').addEventListener('click', loadDemo);

  fileInput.addEventListener('change', () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    if (files.length) addFiles(files);
  });
  dirInput.addEventListener('change', () => {
    const files = [...dirInput.files];
    dirInput.value = '';
    if (files.length) addFiles(files);
  });

  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    if (state.selecting) {
      toggleSelect(card.dataset.id);
      return;
    }
    openLightbox(card.dataset.id);
  });
  grid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.card');
    if (!card) return;
    e.preventDefault();
    if (state.selecting) toggleSelect(card.dataset.id);
    else openLightbox(card.dataset.id);
  });

  grid.addEventListener('dragstart', (e) => {
    if (state.selecting) { e.preventDefault(); return; }
    const card = e.target.closest('.card');
    if (!card) return;
    e.dataTransfer.setData('text/plain', card.dataset.id);
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  });
  grid.addEventListener('dragend', () => {
    $$('.card.dragging').forEach((el) => el.classList.remove('dragging'));
  });

  selAlbum.innerHTML = '<option value="">移到分类…</option>' +
    CATEGORIES.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  selectBtn.addEventListener('click', () => setSelecting(!state.selecting));
  selCancel.addEventListener('click', () => setSelecting(false));
  selAll.addEventListener('click', selectAllVisible);
  selAlbum.addEventListener('change', updateSelectionUI);
  selMove.addEventListener('click', moveSelected);
  selDelete.addEventListener('click', deleteSelected);

  let swipeX = null;
  let swipeY = null;
  lbStage.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    swipeX = e.touches[0].clientX;
    swipeY = e.touches[0].clientY;
  }, { passive: true });
  lbStage.addEventListener('touchend', (e) => {
    if (swipeX === null) return;
    const dx = e.changedTouches[0].clientX - swipeX;
    const dy = e.changedTouches[0].clientY - swipeY;
    swipeX = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      goLightbox(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  sidebar.addEventListener('dragover', (e) => {
    const item = e.target.closest('.nav-item[data-view]');
    if (!item || item.dataset.view === 'all' || item.dataset.view === 'burst') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    item.classList.add('drop-target');
  });
  sidebar.addEventListener('dragleave', (e) => {
    const item = e.target.closest('.nav-item[data-view]');
    if (item) item.classList.remove('drop-target');
  });
  sidebar.addEventListener('drop', (e) => {
    const item = e.target.closest('.nav-item[data-view]');
    if (!item) return;
    const id = e.dataTransfer.getData('text/plain');
    item.classList.remove('drop-target');
    if (!id || item.dataset.view === 'all' || item.dataset.view === 'burst') return;
    e.preventDefault();
    assign(id, item.dataset.view, true);
  });

  $('.side-top').addEventListener('click', (e) => {
    const item = e.target.closest('.nav-item');
    if (item) switchView(item.dataset.view);
  });
  albumNav.addEventListener('click', (e) => {
    const item = e.target.closest('.nav-item');
    if (item) switchView(item.dataset.view);
  });

  seasonChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-season]');
    if (!chip) return;
    state.filters.season = chip.dataset.season;
    renderTaxonomy();
    renderGrid();
  });

  categoryChips.addEventListener('click', (e) => {
    const sub = e.target.closest('[data-sub]');
    if (sub) {
      state.category = sub.dataset.category;
      state.subcategory = sub.dataset.sub;
      renderTaxonomy();
      renderGrid();
      return;
    }
    const chip = e.target.closest('[data-category]');
    if (!chip) return;
    switchCategory(chip.dataset.category);
  });

  categoryChips.addEventListener('dragover', (e) => {
    const chip = e.target.closest('[data-category]');
    if (!chip || chip.dataset.category === 'all') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    chip.classList.add('drop-target');
  });
  categoryChips.addEventListener('dragleave', (e) => {
    const chip = e.target.closest('[data-category]');
    if (chip) chip.classList.remove('drop-target');
  });
  categoryChips.addEventListener('drop', (e) => {
    const chip = e.target.closest('[data-category]');
    if (!chip || chip.dataset.category === 'all') return;
    e.preventDefault();
    chip.classList.remove('drop-target');
    const id = e.dataTransfer.getData('text/plain');
    if (id) assignTaxonomy(id, { category: chip.dataset.category, subcategory: null }, true);
  });

  typeChips.addEventListener('dragover', (e) => {
    const chip = e.target.closest('[data-type]');
    if (!chip || chip.dataset.type === 'all') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    chip.classList.add('drop-target');
  });
  typeChips.addEventListener('dragleave', (e) => {
    const chip = e.target.closest('[data-type]');
    if (chip) chip.classList.remove('drop-target');
  });
  typeChips.addEventListener('drop', (e) => {
    const chip = e.target.closest('[data-type]');
    if (!chip || chip.dataset.type === 'all') return;
    e.preventDefault();
    chip.classList.remove('drop-target');
    const id = e.dataTransfer.getData('text/plain');
    if (id) assignTaxonomy(id, { type: chip.dataset.type, typeSub: null }, true);
  });

  typeChips.addEventListener('click', (e) => {
    const sub = e.target.closest('[data-type-sub]');
    if (sub) {
      state.type = sub.dataset.type;
      state.typeSub = sub.dataset.typeSub;
      renderTaxonomy();
      renderGrid();
      return;
    }
    const chip = e.target.closest('[data-type]');
    if (!chip) return;
    state.type = chip.dataset.type;
    state.typeSub = 'all';
    renderTaxonomy();
    renderGrid();
  });
  peopleChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-people]');
    if (!chip) return;
    state.filters.people = chip.dataset.people;
    renderFilters();
    renderGrid();
  });
  gameChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-game]');
    if (!chip) return;
    state.filters.game = chip.dataset.game;
    renderFilters();
    renderGrid();
  });
  yearSelect.addEventListener('change', () => {
    state.filters.year = yearSelect.value;
    renderGrid();
  });

  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = searchInput.value.trim();
      renderGrid();
    }, 120);
  });

  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
    renderGrid();
  });

  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = moreMenu.classList.toggle('hidden');
    moreBtn.setAttribute('aria-expanded', String(!open));
  });
  document.addEventListener('click', () => {
    moreMenu.classList.add('hidden');
    moreBtn.setAttribute('aria-expanded', 'false');
  });
  moreMenu.addEventListener('click', (e) => {
    const item = e.target.closest('button');
    if (!item) return;
    e.stopPropagation();
    if (item.id === 'menuBurst') {
      state.burstOnly = !state.burstOnly;
      menuBurst.classList.toggle('active', state.burstOnly);
      renderGrid();
      moreMenu.classList.add('hidden');
      moreBtn.setAttribute('aria-expanded', 'false');
      return;
    }
    moreMenu.classList.add('hidden');
    moreBtn.setAttribute('aria-expanded', 'false');
    if (item.id === 'menuReset') $('#resetBtn').click();
    if (item.id === 'menuClear') $('#clearBtn').click();
  });

  $('#clearFilters').addEventListener('click', () => {
    state.filters = { season: 'all', people: 'all', year: 'all', game: 'all' };
    state.category = 'all';
    state.subcategory = 'all';
    state.type = 'all';
    state.typeSub = 'all';
    state.burstOnly = false;
    state.query = '';
    searchInput.value = '';
    if (location.hash && location.hash !== categoryHash('all')) {
      location.hash = categoryHash('all');
    } else {
      renderTaxonomy();
      renderGrid();
    }
  });

  lbClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => {
    if (e.target.matches('[data-close]')) closeLightbox();
  });
  lbPrev.addEventListener('click', () => goLightbox(-1));
  lbNext.addEventListener('click', () => goLightbox(1));

  lbAlbum.innerHTML = CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  lbType.innerHTML = TYPES.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');

  lbAlbum.addEventListener('change', () => {
    if (state.lightboxId) assignTaxonomy(state.lightboxId, { category: lbAlbum.value, subcategory: null }, true);
  });
  lbSub.addEventListener('change', () => {
    if (state.lightboxId) assignTaxonomy(state.lightboxId, { subcategory: lbSub.value === 'all' ? null : lbSub.value }, true);
  });
  lbType.addEventListener('change', () => {
    if (state.lightboxId) assignTaxonomy(state.lightboxId, { type: lbType.value, typeSub: null }, true);
  });
  lbTypeSub.addEventListener('change', () => {
    if (state.lightboxId) assignTaxonomy(state.lightboxId, { typeSub: lbTypeSub.value === 'all' ? null : lbTypeSub.value }, true);
  });

  document.addEventListener('keydown', (e) => {
    if (lightbox.classList.contains('hidden')) {
      if (e.key === 'Escape' && state.selecting) setSelecting(false);
      return;
    }
    if (e.target.closest('select, input, textarea')) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') goLightbox(-1);
    else if (e.key === 'ArrowRight') goLightbox(1);
  });

  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('photonest.theme', next); } catch (e) { /* ignore */ }
  });

  exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = exportMenu.classList.toggle('hidden');
    exportBtn.setAttribute('aria-expanded', String(!open));
  });
  exportMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-export]');
    if (!btn) return;
    exportMenu.classList.add('hidden');
    exportBtn.setAttribute('aria-expanded', 'false');
    exportData(btn.dataset.export);
  });
  document.addEventListener('click', () => {
    exportMenu.classList.add('hidden');
    exportBtn.setAttribute('aria-expanded', 'false');
  });

  $('#organizeBtn').addEventListener('click', organizeToFolder);
  $('#resetBtn').addEventListener('click', () => {
    const changed = state.photos.filter((p) => p.manual);
    for (const p of state.photos) {
      p.category = p.autoCategory || p.category || 'other';
      p.subcategory = p.autoSubcategory || null;
      p.type = p.autoType || p.type || 'other';
      p.typeSub = p.autoTypeSub || null;
      p.manual = false;
    }
    overrides = {};
    state.subcategory = 'all';
    state.typeSub = 'all';
    saveOverrides();
    if (state.user) changed.forEach((p) => { if (p.saved) persistPhoto(p, { count: false }); });
    renderAll();
    if (state.lightboxId) renderLightbox();
    toast('已恢复自动分类结果');
  });
  $('#clearBtn').addEventListener('click', async () => {
    if (!state.photos.length) return;
    const message = state.user
      ? '清空相册，并从本机删除已经保存的照片？原文件不会受影响。'
      : '清空本次导入？原文件不会受影响。';
    if (!confirm(message)) return;

    if (state.user) {
      try {
        await state.saveChain;
        await library.deleteAllPhotos(state.user.id);
        state.savedCount = 0;
        overrides = {};
        saveOverrides();
      } catch (e) {
        console.error(e);
        toast('删除本机相册失败：' + e.message);
      }
    }

    for (const p of state.photos) {
      if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
      if (p.fullUrl) URL.revokeObjectURL(p.fullUrl);
    }
    lightbox.classList.add('hidden');
    document.body.classList.remove('locked');
    lbStage.innerHTML = '';
    state.photos = [];
    state.viewIds = [];
    state.lightboxId = null;
    state.saveDisabled = false;
    state.category = 'all';
    state.subcategory = 'all';
    state.type = 'all';
    state.typeSub = 'all';
    state.burstOnly = false;
    state.filters.season = 'all';
    state.query = '';
    if (searchInput) searchInput.value = '';
    if (location.hash && location.hash !== categoryHash('all')) location.hash = categoryHash('all');
    endSelecting();
    updateAccountUI();
    renderAll();
    toast(state.user ? '已清空，并从本机删除' : '已清空，原文件未受影响');
  });

  cancelBtn.addEventListener('click', () => {
    state.cancel = true;
    toast('正在停止…');
  });
}

function switchCategory(id) {
  const next = id === 'all' || CATEGORY_MAP[id] ? id : 'all';
  if (state.selecting) setSelecting(false);
  state.category = next;
  state.subcategory = 'all';
  state.burstOnly = false;
  if (location.hash !== categoryHash(next)) {
    location.hash = categoryHash(next);
  } else {
    renderTaxonomy();
    renderGrid();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

window.addEventListener('hashchange', () => {
  state.category = categoryFromHash();
  state.subcategory = 'all';
  state.burstOnly = false;
  renderTaxonomy();
  renderGrid();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

function switchView(view) {
  if (view === 'burst') {
    state.burstOnly = !state.burstOnly;
    renderGrid();
    return;
  }
  if (view === 'all') { switchCategory('all'); return; }
  const cat = view === 'portrait' ? 'people' : view === 'food' ? 'food'
    : ['landscape', 'night', 'panorama'].includes(view) ? 'landscape' : null;
  if (cat) switchCategory(cat);
}

/* ---------------- 启动 ---------------- */
function buildAlbumPreview() {
  const host = $('#albumPreview');
  if (!host) return;
  host.innerHTML = CATEGORIES.map((c) => `<span class="album-chip" style="--c:${c.color}"><i></i>${c.name}</span>`).join('');
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!secure) return; // 局域网 http 下浏览器不允许注册，不影响使用
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* 离线缓存失败不影响主流程 */ });
  });
}

async function boot() {
  bindEvents();
  bindAuthEvents();
  document.body.dataset.ready = '1';
  const session = auth.currentSession();
  if (session) {
    await enterApp(session);
  } else {
    showAuth();
  }
}

function init() {
  buildAlbumPreview();
  registerServiceWorker();
  try {
    const theme = localStorage.getItem('photonest.theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch (e) { /* ignore */ }
  boot();
}

init();
