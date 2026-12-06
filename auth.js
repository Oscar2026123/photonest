/*
 * auth.js — 本地账户：用户名 / 密码（PBKDF2 哈希）存在 localStorage。
 * 这不是服务器账户，也不加密照片；它只是本机上的一个“相册锁”。
 */
const USERS_KEY = 'photonest.users.v1';
const SESSION_KEY = 'photonest.session.v1';
const ITERATIONS = 150000;

export function canUseAccounts() {
  return !!(globalThis.crypto && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(size = 16) {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function hashPassword(password, saltHex) {
  if (!canUseAccounts()) throw new Error('当前地址不支持安全账户（需要 HTTPS 或 localhost）');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function loadUsers() {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch (e) {
    return [];
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function publicUser(user) {
  return { id: user.id, username: user.username, createdAt: user.createdAt };
}

export function setSession(user) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: user.id, username: user.username, ts: Date.now() }));
}

export function logout() {
  localStorage.removeItem(SESSION_KEY);
}

export function currentSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    const user = loadUsers().find((u) => u.id === session.userId);
    return user ? publicUser(user) : null;
  } catch (e) {
    return null;
  }
}

function validateUsername(username) {
  const name = String(username || '').trim();
  if (name.length < 2) throw new Error('用户名至少 2 个字符');
  if (name.length > 20) throw new Error('用户名最多 20 个字符');
  if (/[\s\u0000-\u001f]/.test(name)) throw new Error('用户名不能包含空格或控制字符');
  return name;
}

function validatePassword(password) {
  if (String(password || '').length < 6) throw new Error('密码至少 6 位');
  if (String(password).length > 128) throw new Error('密码太长');
}

export async function register(username, password) {
  const name = validateUsername(username);
  validatePassword(password);
  if (!canUseAccounts()) throw new Error('当前地址不是 HTTPS，浏览器不允许安全创建账户；请用 HTTPS 地址，或访客试用');

  const users = loadUsers();
  const lower = name.toLowerCase();
  if (users.some((u) => u.nameLower === lower)) throw new Error('这个用户名已经存在');

  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const user = {
    id: `u_${randomHex(8)}`,
    username: name,
    nameLower: lower,
    salt,
    hash,
    iterations: ITERATIONS,
    createdAt: Date.now(),
  };
  users.push(user);
  saveUsers(users);
  setSession(user);
  return publicUser(user);
}

export async function login(username, password) {
  const name = String(username || '').trim();
  const users = loadUsers();
  const user = users.find((u) => u.nameLower === name.toLowerCase());
  if (!user) throw new Error('没有找到这个本地账户');
  if (!canUseAccounts()) throw new Error('当前地址不是 HTTPS，无法验证密码；请用 HTTPS 地址，或访客试用');
  const hash = await hashPassword(password, user.salt);
  if (hash !== user.hash) throw new Error('密码不正确');
  setSession(user);
  return publicUser(user);
}

export function accountCount() {
  return loadUsers().length;
}
