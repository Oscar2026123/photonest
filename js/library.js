/*
 * library.js — 把照片存进浏览器 IndexedDB。
 * 按用户隔离；每条记录同时保存原图 Blob、缩略图 Blob 和分析结果。
 */
import { ensureTaxonomy } from './taxonomy.js';

const DB_NAME = 'photonest-library';
const DB_VERSION = 1;
const STORE = 'photos';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('当前浏览器不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('无法打开本机相册数据库'));
  });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('数据库事务失败'));
    tx.onabort = () => reject(tx.error || new Error('数据库事务被中止'));
  });
}

export async function savePhoto(userId, photo) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  const record = {
    id: `${userId}:${photo.key}`,
    userId,
    key: photo.key,
    name: photo.name,
    path: photo.path,
    size: photo.file ? photo.file.size : photo.size,
    kind: photo.kind,
    date: photo.date,
    width: photo.width,
    height: photo.height,
    albumId: photo.albumId,
    autoAlbumId: photo.autoAlbumId || photo.albumId,
    category: photo.category || 'other',
    subcategory: photo.subcategory || null,
    type: photo.type || 'other',
    typeSub: photo.typeSub || null,
    autoCategory: photo.autoCategory || photo.category || 'other',
    autoSubcategory: photo.autoSubcategory || null,
    autoType: photo.autoType || photo.type || 'other',
    autoTypeSub: photo.autoTypeSub || null,
    manual: !!photo.manual,
    deletedAt: photo.deletedAt || null,
    confidence: photo.confidence,
    reasons: photo.reasons || [],
    scores: photo.scores || {},
    contentTag: photo.contentTag || null,
    gameTitle: photo.gameTitle || null,
    faceCount: photo.faceCount || 0,
    season: photo.season || null,
    people: photo.people || 'none',
    burst: !!photo.burst,
    animated: !!photo.animated,
    frames: photo.frames || 0,
    exif: photo.exif || null,
    features: photo.features || null,
    blob: photo.file,
    thumbBlob: photo.thumbBlob || null,
    savedAt: Date.now(),
  };
  tx.objectStore(STORE).put(record);
  await txDone(tx);
  return record;
}

export async function loadPhotos(userId) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readonly');
  const index = tx.objectStore(STORE).index('userId');
  const req = index.getAll(userId);
  const records = await new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error || new Error('读取本机相册失败'));
  });
  records.sort((a, b) => (b.date || 0) - (a.date || 0));
  return records;
}

export async function deletePhoto(userId, key) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(`${userId}:${key}`);
  await txDone(tx);
}

export async function deleteAllPhotos(userId) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  const done = txDone(tx);
  const index = tx.objectStore(STORE).index('userId');
  const req = index.openCursor(IDBKeyRange.only(userId));
  await new Promise((resolve, reject) => {
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => reject(req.error);
  });
  await done;
}

export async function countPhotos(userId) {
  const records = await loadPhotos(userId);
  return records.length;
}

export function recordToPhoto(record) {
  const { blob, thumbBlob, userId, ...rest } = record;
  const file = new File([blob], record.name, {
    type: (blob && blob.type) || 'application/octet-stream',
    lastModified: record.date || Date.now(),
  });
  return ensureTaxonomy({
    ...rest,
    id: `p${Math.random().toString(36).slice(2, 9)}`,
    file,
    thumbBlob: thumbBlob || null,
    thumbUrl: thumbBlob ? URL.createObjectURL(thumbBlob) : null,
    fullUrl: null,
    size: file.size,
    saved: true,
    saveError: false,
    error: null,
    manual: !!record.manual,
    burst: !!record.burst,
    animated: !!record.animated,
    reasons: record.reasons || [],
    scores: record.scores || {},
    features: record.features || null,
  });
}
