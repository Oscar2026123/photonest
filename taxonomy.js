/*
 * taxonomy.js — 新的三层分类：内容分类 / 季节 / 类型
 * 内容分类是页面；类型是来源；季节按拍摄时间。
 * 旧数据（albumId）在这里统一映射；新分类之外的细节留给手动标签。
 */

export const CATEGORIES = [
  {
    id: 'people', name: '人像', color: '#ff7aa2', desc: '以人物为主',
    subs: [
      { id: 'single', name: '单人' },
      { id: 'group', name: '合影' },
      { id: 'child', name: '儿童' },
      { id: 'id', name: '证件照' },
    ],
  },
  {
    id: 'landscape', name: '风景', color: '#35c08a', desc: '山川、海景、天空、夜景',
    subs: [
      { id: 'mountain', name: '山川' },
      { id: 'sea', name: '海景' },
      { id: 'sky', name: '天空' },
      { id: 'night', name: '夜景' },
    ],
  },
  {
    id: 'architecture', name: '建筑', color: '#8fa7c8', desc: '城市、街景、室内',
    subs: [
      { id: 'city', name: '城市' },
      { id: 'street', name: '街景' },
      { id: 'indoor', name: '室内' },
    ],
  },
  {
    id: 'food', name: '美食', color: '#ffb020', desc: '菜品与餐厅',
    subs: [
      { id: 'dish', name: '菜品' },
      { id: 'restaurant', name: '餐厅' },
    ],
  },
  {
    id: 'nature', name: '动植物', color: '#6fcf97', desc: '动物与植物',
    subs: [
      { id: 'animal', name: '动物' },
      { id: 'plant', name: '植物' },
    ],
  },
  { id: 'other', name: '未归类', color: '#5b6473', desc: '暂时判断不出的内容', subs: [] },
];

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export const TYPES = [
  { id: 'real', name: '实拍', color: '#7c9cff', desc: '相机拍摄的照片', subs: [] },
  {
    id: 'screenshot', name: '截图', color: '#6f8dff', desc: '屏幕截图', subs: [
      { id: 'game', name: '游戏截图' },
      { id: 'chat', name: '聊天截图' },
      { id: 'web', name: '网页截图' },
    ],
  },
  { id: 'video', name: '视频', color: '#f0506e', desc: '普通视频', subs: [] },
  {
    id: 'screen', name: '屏幕录制', color: '#c084fc', desc: '录屏 / 录播', subs: [
      { id: 'game', name: '游戏录屏' },
      { id: 'teaching', name: '教学录屏' },
    ],
  },
  { id: 'document', name: '文档', color: '#94a3b8', desc: '扫描件、票据、白底文字', subs: [] },
  { id: 'ai', name: 'AI 疑似', color: '#ffb020', desc: '带 AI 标识的生成图', subs: [] },
  { id: 'other', name: '未归类', color: '#5b6473', desc: '暂时判断不出的类型', subs: [] },
];

export const TYPE_MAP = Object.fromEntries(TYPES.map((t) => [t.id, t]));

export const ALL_CATEGORY = { id: 'all', name: '全部', color: '#7c9cff', desc: '全部照片', subs: [] };
export const ALL_TYPE = { id: 'all', name: '全部', color: '#7c9cff', desc: '全部类型', subs: [] };

export function subsFor(categoryId) {
  return (CATEGORY_MAP[categoryId] || { subs: [] }).subs || [];
}

export function typeSubsFor(typeId) {
  return (TYPE_MAP[typeId] || { subs: [] }).subs || [];
}

export function categoryName(id) {
  return (CATEGORY_MAP[id] || (id === 'all' ? ALL_CATEGORY : CATEGORY_MAP.other)).name;
}

export function typeName(id) {
  return (TYPE_MAP[id] || (id === 'all' ? ALL_TYPE : TYPE_MAP.other)).name;
}

export function subName(categoryId, subId) {
  const sub = subsFor(categoryId).find((x) => x.id === subId);
  return sub ? sub.name : '';
}

export function typeSubName(typeId, subId) {
  const sub = typeSubsFor(typeId).find((x) => x.id === subId);
  return sub ? sub.name : '';
}

export function categoryHash(id) {
  return `#/${id || 'all'}`;
}

export function categoryFromHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '').trim();
  if (!raw || raw === 'all') return 'all';
  return CATEGORY_MAP[raw] ? raw : 'all';
}

const AI_SOFTWARE = /midjourney|stable[\s_-]*diffusion|sdxl|comfyui|dall[\s._-]?e|novelai|invokeai|krea|leonardo|firefly|ai\s*生成|ai绘画/i;
const SCREEN_REC = /screen[\s_-]*(recording|record)|屏幕录制|录屏|screencast|obs[\s_-]|quicktime|capture[\s_-]/i;
const CHAT_HINT = /微信|wechat|qq|聊天|chat|telegram|whatsapp|短信|message/i;
const WEB_HINT = /网页|web[\s_-]|browser|chrome|safari|edge|浏览器|网页截图/i;
const SHOT_HINT = /screenshot|screen[\s_-]?shot|截屏|截图|屏幕快照|snipaste|微信截图|qq截图/i;
const DOC_HINT = /scan|scanned|document|receipt|invoice|发票|扫描|票据|合同|证件|身份证|户口/i;

/** 旧的 albumId → 内容分类 */
export function legacyCategory(albumId) {
  if (albumId === 'portrait') return 'people';
  if (albumId === 'food') return 'food';
  if (albumId === 'landscape' || albumId === 'night' || albumId === 'panorama') return 'landscape';
  return 'other';
}

function contentFromTag(tag, p) {
  if (!tag) return null;
  if (tag === '人物') {
    const n = p.faceCount || 0;
    return { category: 'people', sub: n >= 2 ? 'group' : n === 1 ? 'single' : null };
  }
  if (tag === '风景') return { category: 'landscape', sub: null };
  if (tag === '美食') return { category: 'food', sub: 'dish' };
  if (tag === '夜景') return { category: 'landscape', sub: 'night' };
  return null;
}

/**
 * 由旧分类 + 元数据推导新分类。
 * 只做有把握的自动判断；建筑/动植物/儿童/证件照等留给手动。
 */
export function deriveTaxonomy(p = {}) {
  const album = p.albumId || 'other';
  const namePath = `${p.path || ''} ${p.name || ''}`;
  const exif = p.exif || null;
  const hasCamera = !!(exif && (exif.make || exif.model || exif.lens));
  const software = (exif && exif.software) || '';
  const isAI = AI_SOFTWARE.test(`${software} ${namePath}`);
  const isShot = SHOT_HINT.test(namePath);
  const isDoc = DOC_HINT.test(namePath);
  const isChat = CHAT_HINT.test(namePath);
  const isWeb = WEB_HINT.test(namePath);
  const isGame = !!p.gameTitle || /game|steam|原神|cs2|游戏/i.test(namePath);
  const isScreen = SCREEN_REC.test(namePath);
  const isIdPhoto = /证件照|证件|身份证|护照|签证|驾照|id[\s_-]?(photo|card)/i.test(namePath) && (p.faceCount || 0) >= 1;
  const f = p.features || {};
  const aspect = f.aspect || (p.width && p.height ? p.width / p.height : 0);
  const idLike = isIdPhoto || (
    (p.faceCount || 0) >= 1
    && aspect > 0.62 && aspect < 0.92
    && (f.bgUniformity || 0) > 0.55
    && (f.skinCenterShare || 0) > 0.32
    && ((f.bgWhiteRatio || 0) > 0.38 || (f.bgBlueRatio || 0) > 0.28)
  );

  let type = 'other';
  if (idLike) type = 'real';
  else if (p.kind === 'video') type = isScreen ? 'screen' : 'video';
  else if (p.animated) type = 'other';
  else if (isAI) type = 'ai';
  else if (album === 'document' || (isDoc && !isShot)) type = 'document';
  else if (album === 'screenshot' || album === 'game' || isShot) type = 'screenshot';
  else if (hasCamera) type = 'real';
  else if (['portrait', 'food', 'landscape', 'night', 'panorama'].includes(album)) type = 'real';

  let typeSub = null;
  if (type === 'screenshot') typeSub = isGame ? 'game' : isChat ? 'chat' : isWeb ? 'web' : null;
  if (type === 'screen') typeSub = isGame ? 'game' : /教学|课程|tutorial|course|lesson/i.test(namePath) ? 'teaching' : null;

  let category = 'other';
  let sub = null;
  if (idLike) {
    category = 'people';
    sub = 'id';
  } else if (album === 'portrait') {
    category = 'people';
    const n = p.faceCount || 0;
    sub = n >= 2 ? 'group' : n === 1 ? 'single' : null;
  } else if (album === 'food') {
    category = 'food';
    sub = 'dish';
  } else if (album === 'night') {
    category = 'landscape';
    sub = 'night';
  } else if (album === 'landscape') {
    category = 'landscape';
    if ((f.bottomBlue || 0) > 0.30 && (f.topBlue || 0) > 0.15) sub = 'sea';
    else if ((f.topBlue || 0) > 0.42 && (f.greenRatio || 0) < 0.16) sub = 'sky';
    else if ((f.greenRatio || 0) > 0.28 && (f.bottomGreen || 0) > 0.32) sub = 'mountain';
  } else if (album === 'panorama') {
    category = 'landscape';
    if ((p.features && p.features.blueRatio > 0.2) || /pano|海|sea|beach/i.test(namePath)) sub = 'sea';
  } else if (album === 'other' && type === 'real'
    && (f.verticalEdgeRatio || 0) > 0.58 && (f.edge || 0) > 0.11
    && (f.greenRatio || 0) < 0.16 && (f.whiteRatio || 0) < 0.30 && aspect > 1.02) {
    category = 'architecture';
  } else if (album === 'other' && type === 'real'
    && (f.greenRatio || 0) > 0.40 && (f.topBlue || 0) < 0.22 && (f.edge || 0) > 0.08) {
    category = 'nature';
    sub = 'plant';
  } else if (album === 'game' || album === 'screenshot') {
    const fromTag = contentFromTag(p.contentTag, p);
    if (fromTag) { category = fromTag.category; sub = fromTag.sub; }
  } else {
    const fromTag = contentFromTag(p.contentTag, p);
    if (fromTag) { category = fromTag.category; sub = fromTag.sub; }
  }

  // 类型是“截图/文档/视频”时，内容仍可能是人物/风景；但当前规则没有可靠内容判断，留在未归类。
  if (type === 'document' || type === 'video' || type === 'screen') {
    if (!p.contentTag) { category = 'other'; sub = null; }
  }

  return { category, subcategory: sub, type, typeSub };
}

/** 给旧记录补上新字段；不覆盖已存在的手动值 */
export function ensureTaxonomy(p) {
  const auto = deriveTaxonomy(p);
  if (!p.autoCategory) p.autoCategory = auto.category;
  if (!p.autoSubcategory) p.autoSubcategory = auto.subcategory;
  if (!p.autoType) p.autoType = auto.type;
  if (!p.autoTypeSub) p.autoTypeSub = auto.typeSub;

  const hasCurrent = p.category !== undefined && p.type !== undefined;
  if (!hasCurrent) {
    // 旧记录：按旧 albumId 补全
    p.category = auto.category;
    p.subcategory = auto.subcategory;
    p.type = auto.type;
    p.typeSub = auto.typeSub;
  } else {
    // 新记录：保留显式 null（表示“全部子类”），只补缺失字段
    if (!p.category) p.category = auto.category;
    if (!p.type) p.type = auto.type;
    if (p.subcategory === undefined) p.subcategory = null;
    if (p.typeSub === undefined) p.typeSub = null;
  }
  return p;
}

/** 自动分类结果写进 photo；保留旧 albumId 以兼容旧导出/旧代码 */
export function applyAutoTaxonomy(p) {
  const auto = deriveTaxonomy(p);
  p.autoCategory = auto.category;
  p.autoSubcategory = auto.subcategory;
  p.autoType = auto.type;
  p.autoTypeSub = auto.typeSub;
  p.category = auto.category;
  p.subcategory = auto.subcategory;
  p.type = auto.type;
  p.typeSub = auto.typeSub;
  return p;
}

/** 旧版 overrides 是 albumId 字符串；新版是对象 */
export function normalizeOverride(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    return { category: legacyCategory(value), subcategory: null, type: null, typeSub: null };
  }
  if (typeof value === 'object') {
    return {
      category: CATEGORY_MAP[value.category] ? value.category : null,
      subcategory: value.subcategory || null,
      type: TYPE_MAP[value.type] ? value.type : null,
      typeSub: value.typeSub || null,
    };
  }
  return null;
}

export function applyOverride(p, value) {
  const ov = normalizeOverride(value);
  if (!ov) return false;
  if (ov.category) p.category = ov.category;
  if (Object.prototype.hasOwnProperty.call(ov, 'subcategory')) p.subcategory = ov.subcategory || null;
  if (ov.type) p.type = ov.type;
  if (Object.prototype.hasOwnProperty.call(ov, 'typeSub')) p.typeSub = ov.typeSub || null;
  p.manual = true;
  return true;
}

export function taxonomyTags(p) {
  const tags = [];
  const cat = CATEGORY_MAP[p.category];
  if (cat) tags.push({ name: cat.name, color: cat.color });
  if (p.subcategory) {
    const n = subName(p.category, p.subcategory);
    if (n) tags.push({ name: n, color: cat ? cat.color : '#94a3b8' });
  }
  const t = TYPE_MAP[p.type];
  if (t) tags.push({ name: t.name, color: t.color });
  if (p.typeSub) {
    const n = typeSubName(p.type, p.typeSub);
    if (n) tags.push({ name: n, color: t ? t.color : '#94a3b8' });
  }
  return tags;
}
