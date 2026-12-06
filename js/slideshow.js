/*
 * slideshow.js — 模板库与全屏 H5 播放器。
 * 不生成视频；图片用 DOM + CSS 播放，本地 MP3 可选。
 */
import {
  categoryName, subName, typeName, typeSubName,
} from './taxonomy.js';

export const TEMPLATES = [
  {
    id: 'flash', name: '动感快闪', desc: '快速缩放、硬切、闪白；适合游戏、夜景、聚会。',
    type: 'flash', min: 8, bpm: 120, duration: 1200,
    tags: ['快节奏', '高对比', '卡点'],
  },
  {
    id: 'collage', name: '文艺碎片', desc: '三图拼接、胶片滤镜、落叶和手写下划线。',
    type: 'collage', min: 3, bpm: 82, duration: 4200,
    tags: ['慢节奏', '胶片', '落叶'],
  },
  {
    id: 'polaroid', name: '拍立得', desc: '白色相框、随机旋转、叠放飞出，配星星闪烁。',
    type: 'polaroid', min: 3, bpm: 96, duration: 3600,
    tags: ['中速', '白框', '星星'],
  },
  {
    id: 'mono', name: '黑白纪实', desc: '黑白、高对比，适合街拍和人物特写。',
    type: 'single', min: 1, bpm: 88, duration: 3200,
    tags: ['黑白', '纪实', '高对比'],
  },
  {
    id: 'japan', name: '日系柔光', desc: '低对比、偏青、柔光，适合生活碎片。',
    type: 'single', min: 1, bpm: 90, duration: 3400,
    tags: ['低对比', '柔光', '清新'],
  },
  {
    id: 'cyber', name: '赛博霓虹', desc: '蓝紫高饱和、暗角，适合夜景和游戏截图。',
    type: 'single', min: 1, bpm: 126, duration: 2200,
    tags: ['霓虹', '夜景', '高饱和'],
  },
  {
    id: 'warm', name: '暖阳', desc: '暖色、柔光、慢推近，适合旅行和家庭。',
    type: 'single', min: 1, bpm: 78, duration: 3800,
    tags: ['暖色', '旅行', '慢节奏'],
  },
  {
    id: 'minimal', name: '极简留白', desc: '白框、留白、轻文字，适合单张作品。',
    type: 'single', min: 1, bpm: 72, duration: 4200,
    tags: ['留白', '极简', '白框'],
  },
];

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const templateMap = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));

export function getTemplate(id) {
  return templateMap[id] || TEMPLATES[0];
}

function coverFor(t, photos) {
  const imgs = photos.slice(0, 4).map((p) => p.thumbUrl).filter(Boolean);
  if (!imgs.length) {
    return `<div class="tpl-cover-empty">还没有照片<br><small>导入后自动填充</small></div>`;
  }
  if (t.type === 'flash') {
    return `<div class="tpl-cover-flash">${imgs.slice(0, 4).map((u) => `<img src="${u}" alt="">`).join('')}<b>FLASH</b></div>`;
  }
  if (t.type === 'collage') {
    return `<div class="tpl-cover-collage">${imgs.slice(0, 3).map((u) => `<img src="${u}" alt="">`).join('')}<span>Hello Autumn</span></div>`;
  }
  if (t.type === 'polaroid') {
    return `<div class="tpl-cover-polaroid">${imgs.slice(0, 3).map((u, i) => `<i class="p${i + 1}"><img src="${u}" alt=""></i>`).join('')}<span>summer memories</span></div>`;
  }
  return `<div class="tpl-cover-single"><img src="${imgs[0]}" alt=""></div>`;
}

export function templateCardHTML(t, photos) {
  return `
    <article class="tpl-card" data-template-card="${t.id}">
      <button class="tpl-cover tpl-${t.id}" data-template="${t.id}" aria-label="预览 ${esc(t.name)}">
        ${coverFor(t, photos)}
        <span class="tpl-count">${t.min ? `${t.min} 张起` : `${photos.length} 张`}</span>
        <span class="tpl-bpm">${t.bpm} BPM</span>
      </button>
      <div class="tpl-info">
        <div class="tpl-name"><b>${esc(t.name)}</b><span>${esc(t.type === 'collage' ? '三图拼接' : t.type === 'polaroid' ? '相框飞出' : t.type === 'flash' ? '节奏卡点' : '单张播放')}</span></div>
        <p>${esc(t.desc)}</p>
        <div class="tpl-tags">${t.tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>
        <button class="btn tpl-use" data-template="${t.id}" ${photos.length ? '' : 'disabled'}>▶ 使用当前照片</button>
      </div>
    </article>`;
}

function tagsFor(p) {
  const bits = [categoryName(p.category)];
  if (p.subcategory) bits.push(subName(p.category, p.subcategory));
  bits.push(typeName(p.type));
  if (p.typeSub) bits.push(typeSubName(p.type, p.typeSub));
  return bits.filter(Boolean);
}

function srcFor(p, objectUrls) {
  if (p.thumbUrl) return p.thumbUrl;
  try {
    const url = URL.createObjectURL(p.file);
    objectUrls.push(url);
    return url;
  } catch { return ''; }
}

export function openSlideshow(photos, templateId, { onClose } = {}) {
  const template = getTemplate(templateId);
  const list = photos.filter((p) => p.thumbUrl || p.file);
  if (!list.length) throw new Error('没有可播放的照片');

  const objectUrls = [];
  let index = 0;
  let paused = false;
  let timer = null;
  let raf = null;
  let startedAt = 0;
  let elapsed = 0;
  let textTimer = null;
  let audioUrl = null;
  let closed = false;

  const overlay = document.createElement('div');
  overlay.className = `ss-overlay ss-${template.id}`;
  overlay.innerHTML = `
    <div class="ss-stage"></div>
    <div class="ss-shade"></div>
    <div class="ss-top">
      <span class="ss-badge">${esc(template.name)}</span>
      <span class="ss-count"></span>
      <button class="ss-close" aria-label="退出播放">×</button>
    </div>
    <div class="ss-text">
      <div class="ss-kicker"></div>
      <div class="ss-name"><span></span><i class="ss-cursor"></i></div>
      <div class="ss-tags"></div>
    </div>
    <div class="ss-controls">
      <button class="ss-btn" data-ss="prev" aria-label="上一张">‹</button>
      <button class="ss-btn ss-play" data-ss="play" aria-label="暂停">Ⅱ</button>
      <button class="ss-btn" data-ss="next" aria-label="下一张">›</button>
      <div class="ss-progress"><i></i></div>
      <span class="ss-time"></span>
      <button class="ss-btn ss-music-btn" data-ss="music" title="选择本地 MP3">♫ 本地音乐</button>
      <input class="ss-file" type="file" accept="audio/*" hidden>
    </div>
    <div class="ss-hint">空格 暂停 · ← → 切换 · Esc 退出</div>
    <audio class="ss-audio" loop></audio>
  `;
  document.body.appendChild(overlay);
  document.body.classList.add('ss-locked');
  overlay.classList.add('is-playing');

  const stage = overlay.querySelector('.ss-stage');
  const nameEl = overlay.querySelector('.ss-name span');
  const kickerEl = overlay.querySelector('.ss-kicker');
  const tagsEl = overlay.querySelector('.ss-tags');
  const countEl = overlay.querySelector('.ss-count');
  const progressEl = overlay.querySelector('.ss-progress i');
  const timeEl = overlay.querySelector('.ss-time');
  const audio = overlay.querySelector('.ss-audio');
  const fileInput = overlay.querySelector('.ss-file');
  const musicBtn = overlay.querySelector('.ss-music-btn');
  const playBtn = overlay.querySelector('.ss-play');

  function clearText() {
    clearInterval(textTimer);
    textTimer = null;
    nameEl.textContent = '';
    tagsEl.innerHTML = '';
  }

  function typeName(text) {
    clearInterval(textTimer);
    nameEl.textContent = '';
    let i = 0;
    textTimer = setInterval(() => {
      i++;
      nameEl.textContent = text.slice(0, i);
      if (i >= text.length) { clearInterval(textTimer); textTimer = null; }
    }, 24);
  }

  function renderText(p) {
    clearText();
    kickerEl.textContent = `${p.season ? p.season.toUpperCase() : 'PHOTO'} / ${p.date ? new Date(p.date).getFullYear() : ''}`;
    typeName(p.name || '未命名');
    tagsEl.innerHTML = tagsFor(p).map((x) => `<span>${esc(x)}</span>`).join('');
  }

  function slidePhotos() {
    if (template.type === 'collage') {
      const start = (index * 3) % list.length;
      return [0, 1, 2].map((n) => list[(start + n) % list.length]);
    }
    return [list[index % list.length]];
  }

  function renderStage() {
    const group = slidePhotos();
    const p = group[0];
    if (template.type === 'collage') {
      stage.innerHTML = `<div class="ss-collage">${group.map((x) => `<img src="${srcFor(x, objectUrls)}" alt="">`).join('')}</div>`;
      kickerEl.textContent = 'COLLAGE / MEMORIES';
      typeName(group.map((x) => x.name).join('  ·  '));
      tagsEl.innerHTML = group.map((x) => `<span>${esc(categoryName(x.category))}</span>`).join('');
    } else if (template.type === 'polaroid') {
      stage.innerHTML = `<div class="ss-polaroid"><div class="ss-frame"><img src="${srcFor(p, objectUrls)}" alt=""><small>${esc(p.name)}</small></div></div>`;
      renderText(p);
    } else {
      stage.innerHTML = `<img class="ss-image" src="${srcFor(p, objectUrls)}" alt="">`;
      renderText(p);
    }
    countEl.textContent = `${(index % Math.ceil(list.length / (template.type === 'collage' ? 3 : 1))) + 1} / ${Math.ceil(list.length / (template.type === 'collage' ? 3 : 1))}`;
  }

  function setProgress() {
    progressEl.style.transition = 'none';
    progressEl.style.width = '0%';
    void progressEl.offsetWidth;
    progressEl.style.transition = `width ${template.duration}ms linear`;
    progressEl.style.width = '100%';
    timeEl.textContent = (template.duration / 1000).toFixed(1) + 's';
  }

  function tick() {
    if (paused || closed) return;
    raf = requestAnimationFrame(() => {
      const now = performance.now();
      if (now - startedAt >= template.duration) {
        next();
      } else {
        tick();
      }
    });
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!paused) next(); }, template.duration);
  }

  function show() {
    renderStage();
    setProgress();
    startedAt = performance.now();
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (!paused) { schedule(); tick(); }
  }

  function next() {
    if (closed) return;
    index = (index + 1) % Math.max(1, Math.ceil(list.length / (template.type === 'collage' ? 3 : 1)));
    show();
  }

  function prev() {
    if (closed) return;
    const total = Math.max(1, Math.ceil(list.length / (template.type === 'collage' ? 3 : 1)));
    index = (index - 1 + total) % total;
    show();
  }

  function setPaused(value) {
    paused = value;
    playBtn.textContent = paused ? '▶' : 'Ⅱ';
    overlay.classList.toggle('is-paused', paused);
    if (paused) {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      progressEl.style.transition = 'none';
      elapsed = performance.now() - startedAt;
      if (!audio.paused) audio.pause();
    } else {
      startedAt = performance.now() - Math.min(elapsed, template.duration - 100);
      schedule();
      tick();
      if (audio.src) audio.play().catch(() => {});
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    clearInterval(textTimer);
    try { audio.pause(); } catch { }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    objectUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch { } });
    overlay.remove();
    document.body.classList.remove('ss-locked');
    document.removeEventListener('keydown', onKey);
    onClose?.();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === ' ') { e.preventDefault(); setPaused(!paused); }
    else if (e.key === 'ArrowLeft') prev();
    else if (e.key === 'ArrowRight') next();
  }

  overlay.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ss]');
    if (!btn) return;
    if (btn.dataset.ss === 'play') setPaused(!paused);
    else if (btn.dataset.ss === 'next') next();
    else if (btn.dataset.ss === 'prev') prev();
    else if (btn.dataset.ss === 'music') fileInput.click();
  });
  overlay.querySelector('.ss-close').addEventListener('click', close);
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(file);
    audio.src = audioUrl;
    audio.volume = 0.55;
    audio.play().catch(() => {});
    musicBtn.textContent = '♫ ' + file.name.replace(/\.[^.]+$/, '').slice(0, 18);
    musicBtn.classList.add('has-music');
  });
  document.addEventListener('keydown', onKey);
  show();
  return { close };
}
