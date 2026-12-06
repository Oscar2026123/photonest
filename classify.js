/*
 * classify.js — 分类规则：来源（游戏/截图/文档/视频/动图）+ 内容（人物/风景/美食/夜景）
 * 输出主相册、置信度、可读的判断依据，以及人数/内容标签。
 */

export const ALBUMS = [
  { id: 'game', name: '游戏', color: '#8b5cf6', desc: '游戏截图与录屏画面' },
  { id: 'screenshot', name: '截图', color: '#6f8dff', desc: '聊天记录、App 界面、网页截图' },
  { id: 'document', name: '文档', color: '#94a3b8', desc: '扫描件、票据、白底文字' },
  { id: 'portrait', name: '人物', color: '#ff7aa2', desc: '以人物为主的照片' },
  { id: 'food', name: '美食', color: '#ffb020', desc: '餐桌与食物特写' },
  { id: 'landscape', name: '风景', color: '#35c08a', desc: '山川、天空、自然风光' },
  { id: 'night', name: '夜景', color: '#8b7bff', desc: '弱光与城市夜景' },
  { id: 'panorama', name: '全景', color: '#22b8cf', desc: '超宽幅拼接照片' },
  { id: 'animation', name: '动图', color: '#c084fc', desc: 'GIF / 动态图' },
  { id: 'video', name: '视频', color: '#f0506e', desc: '视频文件' },
  { id: 'other', name: '未分类', color: '#5b6473', desc: '特征不明显，等待手动整理' },
];

export const ALBUM_MAP = Object.fromEntries(ALBUMS.map((a) => [a.id, a]));
export const REAL_ALBUMS = ALBUMS.filter((a) => a.id !== 'other');

export const SEASONS = [
  { id: 'spring', name: '春', months: [3, 4, 5], color: '#7ddb9a' },
  { id: 'summer', name: '夏', months: [6, 7, 8], color: '#4fc3f7' },
  { id: 'autumn', name: '秋', months: [9, 10, 11], color: '#ffb020' },
  { id: 'winter', name: '冬', months: [12, 1, 2], color: '#9fb6ff' },
];

export const PEOPLE = [
  { id: 'none', name: '无人' },
  { id: 'single', name: '单人' },
  { id: 'couple', name: '双人' },
  { id: 'group', name: '多人' },
];

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const ramp = (v, a, b) => clamp((v - a) / (b - a || 1));
const inv = (v, a, b) => 1 - ramp(v, a, b);
const pct = (v) => `${Math.round(v * 100)}%`;

export function confidenceLabel(c) {
  if (c >= 0.72) return '高';
  if (c >= 0.5) return '中';
  return '低';
}

/** 由拍摄月份判断季节（北半球）；无日期返回 null */
export function seasonOf(ms) {
  if (!ms) return null;
  const m = new Date(ms).getMonth() + 1;
  if (m === 12 || m <= 2) return 'winter';
  if (m <= 5) return 'spring';
  if (m <= 8) return 'summer';
  return 'autumn';
}

export function peopleOf(faceCount) {
  if (faceCount >= 3) return 'group';
  if (faceCount === 2) return 'couple';
  if (faceCount === 1) return 'single';
  return 'none';
}

const GAME_TITLES = [
  [/原神|genshin/i, '原神'],
  [/星穹铁道|star\s*rail/i, '崩坏：星穹铁道'],
  [/崩坏|honkai/i, '崩坏'],
  [/王者荣耀|honor\s*of\s*kings/i, '王者荣耀'],
  [/和平精英|pubg/i, '和平精英'],
  [/我的世界|minecraft/i, '我的世界'],
  [/英雄联盟|league\s*of\s*legends|lol[_-]/i, '英雄联盟'],
  [/塞尔达|zelda/i, '塞尔达传说'],
  [/艾尔登|elden\s*ring/i, '艾尔登法环'],
  [/黑神话|wukong/i, '黑神话：悟空'],
  [/赛博朋克|cyberpunk/i, '赛博朋克 2077'],
  [/星露谷|stardew/i, '星露谷物语'],
];

const STEAM_APPID = {
  730: 'CS2', 570: 'Dota 2', 1245620: '艾尔登法环', 1091500: '赛博朋克 2077',
  271590: 'GTA V', 1172470: 'Apex 英雄', 292030: '巫师 3', 413150: '星露谷物语',
  105600: '泰拉瑞亚', 252490: 'Rust', 578080: '绝地求生', 359550: '彩虹六号：围攻',
};

function detectGame(f, meta) {
  const name = meta.name || '';
  const path = meta.path || '';
  const hay = `${path} ${name}`;
  const exif = meta.exif || null;
  const noCam = !(exif && (exif.model || exif.make));
  const wide = f.aspect >= 1.45;
  const png = /\.png$/i.test(name);
  const reasons = [];
  let score = 0;
  let title = null;

  let appid = null;
  const am = /760[\\/]+remote[\\/]+(\d{1,8})/i.exec(hay) || /appid[_-]?(\d{3,8})/i.exec(hay);
  if (am) appid = am[1];
  if (appid && STEAM_APPID[appid]) {
    title = STEAM_APPID[appid];
    score += 0.62;
    reasons.push(`Steam 截图目录（appid ${appid} → ${title}）`);
  }

  if (!title) {
    for (const [re, t] of GAME_TITLES) {
      if (re.test(hay)) { title = t; score += 0.5; reasons.push(`文件名/路径包含「${t}」`); break; }
    }
  }

  const pathHint = /steam[\\/].*screenshots|760[\\/]+remote|videos[\\/]+captures|shadowplay|gamebar[\\/]|游戏截图|nvidia[\\/]/i.test(hay);
  if (pathHint) { score += 0.32; reasons.push('位于游戏/录屏截图目录'); }

  if (wide) score += 0.08;
  if (noCam) { score += 0.12; reasons.push('没有相机 EXIF'); }
  if (png) score += 0.05;

  const hud = f.borderEdge > f.centerEdge * 1.05 && f.borderEdge > 0.07;
  if (hud) { score += 0.16; reasons.push('四周分布 HUD / UI 元素'); }

  score += 0.10 * ramp(f.colorRichness, 0.45, 0.85);
  score += 0.10 * ramp(f.meanSat, 0.30, 0.62);
  score += 0.08 * ramp(f.contrast, 0.18, 0.32);
  score -= 0.40 * ramp(f.whiteRatio, 0.35, 0.65);

  // 没有标题/路径线索时，必须同时满足“横屏 + 无 EXIF + HUD”，避免把壁纸判成游戏
  if (!title && !pathHint) {
    if (!(wide && noCam && hud && f.colorRichness > 0.3)) score = 0;
  }

  return { score: clamp(score), title, reasons };
}

export function classify(f, meta = {}) {
  if (meta.kind === 'video') {
    return result('video', 0.99, ['视频文件（按扩展名 / MIME 识别）'], {}, null, null);
  }
  if (meta.animated) {
    return result('animation', 0.97, [`多帧动画${meta.frames ? ` · ${meta.frames} 帧` : ''}`], {}, null, null);
  }

  const exif = meta.exif || null;
  const name = meta.name || '';
  const noCam = !(exif && (exif.model || exif.make));
  const lens = (exif && exif.lens) || '';
  const iso = (exif && exif.iso) || 0;
  const focal = (exif && exif.focalLength) || 0;
  const fnum = (exif && exif.fNumber) || 0;
  const exposure = (exif && exif.exposure) || 0;
  const faceCount = typeof meta.faceCount === 'number' ? meta.faceCount : f.faceCount;
  const faceSkin = f.faceSkinRatio || 0;

  const scores = Object.create(null);
  const why = Object.create(null);
  const add = (k, v, reason) => {
    if (!(v > 0.004)) return;
    scores[k] = (scores[k] || 0) + v;
    if (reason) (why[k] || (why[k] = [])).push(reason);
  };
  const sub = (k, v) => {
    if (!(v > 0.004)) return;
    scores[k] = (scores[k] || 0) - v;
  };

  // —— 来源优先：游戏 ——
  const game = detectGame(f, meta);
  if (game.score >= 0.6) {
    const tag = gameContentTag(f, faceCount);
    return result('game', clamp(0.55 + game.score * 0.45), game.reasons.slice(0, 4), { game: game.score }, tag, game.title);
  }

  const hintShot = /screenshot|screen[ _-]?shot|截屏|截图|屏幕快照|snipaste|微信截图|qq截图/i.test(name);
  const hintDoc = /scan|scanned|document|receipt|invoice|发票|扫描|票据|合同|证件|身份证|户口/i.test(name);
  const hintPano = /pano|panorama|全景/i.test(name);
  const hintSelfie = /selfie|自拍|前置/i.test(name);
  const hintNight = /night|夜景|nightshot|nightsight/i.test(name);
  const hintFood = /food|meal|dish|美食|餐厅|早餐|午餐|晚餐/i.test(name);

  const screenAR = [16 / 9, 16 / 10, 9 / 16, 9 / 19.5, 3 / 2].some((r) => Math.abs(f.aspect - r) < 0.035)

  // —— 截图 ——
  add('screenshot', 0.28 * ramp(f.whiteRatio, 0.12, 0.55), `亮白界面占 ${pct(f.whiteRatio)}`);
  add('screenshot', 0.30 * ramp(f.strongEdge, 0.02, 0.11), `细密文字边缘 ${pct(f.strongEdge)}`);
  if (noCam) add('screenshot', 0.14, '没有相机 EXIF');
  if (screenAR) add('screenshot', 0.10, `屏幕比例 ${f.aspect.toFixed(2)}:1`);
  add('screenshot', 0.08 * inv(f.colorRichness, 0.2, 0.7), '配色接近 UI 而非照片');
  if (hintShot) add('screenshot', 0.55, '文件名标明截图');
  if (exif && (exif.model || exif.make)) sub('screenshot', 0.22);
  sub('screenshot', 0.35 * ramp(faceSkin, 0.12, 0.32));

  // —— 文档 ——
  add('document', 0.36 * ramp(f.whiteRatio, 0.30, 0.78), `大面积纸张白底 ${pct(f.whiteRatio)}`);
  add('document', 0.22 * inv(f.meanSat, 0.10, 0.34), '色彩接近黑白扫描件');
  add('document', 0.14 * ramp(f.strongEdge, 0.01, 0.07), '有文字行笔划');
  if (noCam) add('document', 0.14, '没有相机 EXIF');
  if (f.aspect > 0.60 && f.aspect < 0.80) add('document', 0.08, '接近 A4 / 证件比例');
  if (hintDoc) add('document', 0.42, '文件名与文档/票据相关');
  sub('document', 0.7 * ramp(faceSkin, 0.05, 0.18));

  // —— 内容 ——
  add('portrait', 0.40 * ramp(faceSkin, 0.004, 0.12), `人脸区域约占 ${pct(faceSkin)}`);
  if (faceCount >= 2) add('portrait', 0.34, `检测到 ${faceCount} 张人脸`);
  else if (faceCount === 1) add('portrait', 0.16, '检测到 1 张人脸候选');
  add('portrait', 0.12 * ramp(f.skinCenterShare, 0.35, 0.75), '人物位于画面中部');
  if (f.aspect < 1.05 && f.aspect > 0.55) add('portrait', 0.08, '竖幅构图');
  if (focal >= 40 && focal <= 150) add('portrait', 0.10, `中长焦 ${Math.round(focal)}mm`);
  if (fnum > 0 && fnum <= 2.4) add('portrait', 0.06, `大光圈 f/${fnum}`);
  if (hintSelfie) add('portrait', 0.30, '文件名标明自拍/前置');
  sub('portrait', 0.30 * ramp(faceSkin, 0.22, 0.50));

  add('food', 0.26 * ramp(f.warmRatio, 0.40, 0.75), `暖色占比 ${pct(f.warmRatio)}`);
  add('food', 0.24 * ramp(f.meanSat, 0.30, 0.62), `色彩饱和度 ${pct(f.meanSat)}`);
  add('food', 0.10 * ramp(f.centerSat, 0.30, 0.70), '中心主体颜色集中');
  add('food', 0.10 * ramp(f.strongEdge, 0.02, 0.09), '近景细节丰富');
  if (f.aspect > 1.05) add('food', 0.06, '横拍近景');
  if (hintFood) add('food', 0.35, '文件名与饮食相关');
  sub('food', 0.45 * ramp(faceSkin, 0.05, 0.18));
  sub('food', 0.75 * ramp(f.blueRatio, 0.08, 0.32));
  sub('food', 0.30 * ramp(f.greenRatio, 0.20, 0.45));

  add('landscape', 0.24 * ramp(f.blueRatio, 0.12, 0.42), `蓝色区域占 ${pct(f.blueRatio)}`);
  add('landscape', 0.22 * ramp(f.greenRatio, 0.10, 0.38), `绿色植被占 ${pct(f.greenRatio)}`);
  add('landscape', 0.14 * ramp(f.meanLum, 0.30, 0.62), '日间光照');
  add('landscape', 0.18 * ramp(f.topBlue, 0.15, 0.60), `上部分天空色 ${pct(f.topBlue)}`);
  if (f.aspect >= 1.25) add('landscape', 0.08, `宽幅 ${f.aspect.toFixed(2)}:1`);
  if (f.warmRatio > 0.45) {
    add('landscape', 0.20 * ramp(f.warmRatio, 0.45, 0.80) * ramp(f.blueRatio, 0.04, 0.22), '暖色植被与天空（秋景）');
  }
  sub('landscape', 0.60 * ramp(faceSkin, 0.04, 0.15));

  add('night', 0.42 * inv(f.meanLum, 0.12, 0.40), `平均亮度仅 ${pct(f.meanLum)}`);
  add('night', 0.22 * ramp(f.darkRatio, 0.30, 0.85), `暗部占 ${pct(f.darkRatio)}`);
  add('night', 0.10 * ramp(f.brightRatio, 0.004, 0.07), '有零星高光');
  if (iso >= 800) add('night', 0.14, `高感光 ISO ${iso}`);
  if (exposure > 0 && exposure <= 1 / 20) add('night', 0.06, '慢速快门');
  if (hintNight) add('night', 0.35, '文件名标明夜景');
  sub('night', 0.55 * ramp(f.whiteRatio, 0.20, 0.50));

  // —— 全景 ——
  if (f.aspect >= 1.95) {
    const pano = (0.52 + 0.40 * ramp(f.aspect, 1.95, 3.4)) * (1 - 0.75 * ramp(f.whiteRatio, 0.30, 0.60));
    add('panorama', pano, `超宽幅 ${f.aspect.toFixed(2)}:1`);
    if (hintPano) add('panorama', 0.30, '文件名标明全景');
  }

  const entries = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const top = entries.length ? entries[0][1] : 0;
  const second = entries.length > 1 ? entries[1][1] : 0;

  if (!entries.length || top < 0.34) {
    const confidence = clamp(0.5 - top * 0.4, 0.15, 0.42);
    return result('other', confidence, ['画面特征不明显，先放入未分类'], scores, null, null);
  }

  const albumId = entries[0][0];
  const confidence = clamp(0.22 + 0.62 * top + 1.0 * (top - second), 0.3, 0.97);
  const reasons = (why[albumId] || []).slice(0, 4);
  if (!reasons.length) reasons.push('按画面色彩、结构综合判断');
  return result(albumId, confidence, reasons, scores, contentTag(albumId, f, faceCount), null);
}

function contentTag(albumId, f, faceCount) {
  if (albumId === 'game') return gameContentTag(f, faceCount);
  return null;
}

function gameContentTag(f, faceCount) {
  if (faceCount >= 1 || f.faceSkinRatio > 0.04) return '人物';
  if ((f.blueRatio + f.greenRatio) > 0.38 && f.meanLum > 0.3) return '风景';
  if (f.warmRatio > 0.55 && f.meanSat > 0.4) return '美食';
  if (f.meanLum < 0.3) return '夜景';
  return null;
}

function result(albumId, confidence, reasons, scores, tag, gameTitle) {
  return { albumId, confidence, reasons, scores, contentTag: tag || null, gameTitle: gameTitle || null };
}
