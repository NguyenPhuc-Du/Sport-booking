/**
 * ĐƯỜNG ĐI DỮ LIỆU: bộ nhớ tạm của web quản trị.
 * Dữ liệu nằm trong RAM của tiến trình Node, mất khi F5 làm mới server hoặc đăng xuất.
 * 5 phút đầu trả bản đã lưu. Từ phút 5 đến phút 10 vẫn trả bản cũ và tải mới ở nền.
 * Hết 10 phút thì bỏ bản cũ và tải lại. Cùng một khóa đang tải thì chỉ chạy một lần.
 */

const CACHE_FRESH_MS = 5 * 60 * 1000;
const CACHE_MAX_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = CACHE_MAX_MS;
const MAX_ENTRIES = 50;

const store = new Map();
const pending = new Map();
const refreshing = new Set();
let generation = 1;

function fullKey(key) {
  return `${generation}:${key}`;
}

function touch(key) {
  const hit = store.get(key);
  if (!hit) return;
  store.delete(key);
  store.set(key, hit);
}

function trim() {
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    store.delete(oldest);
  }
}

function save(key, value) {
  store.set(key, { value, storedAt: Date.now() });
  trim();
}

function loadOnce(key, loader) {
  if (pending.has(key)) return pending.get(key);
  const job = Promise.resolve()
    .then(loader)
    .then((value) => {
      save(key, value);
      pending.delete(key);
      return value;
    })
    .catch((err) => {
      pending.delete(key);
      throw err;
    });
  pending.set(key, job);
  return job;
}

function refreshInBackground(key, loader) {
  if (refreshing.has(key) || pending.has(key)) return;
  refreshing.add(key);
  Promise.resolve()
    .then(loader)
    .then((value) => save(key, value))
    .catch(() => {})
    .finally(() => refreshing.delete(key));
}

function remember(key, ttlMs, loader, forceRefresh) {
  const maxMs = Math.min(Number(ttlMs) || CACHE_MAX_MS, CACHE_MAX_MS);
  const freshMs = Math.min(CACHE_FRESH_MS, maxMs);
  const id = fullKey(key);
  if (forceRefresh) store.delete(id);
  const hit = store.get(id);
  const age = hit ? Date.now() - hit.storedAt : Infinity;
  if (hit && age <= freshMs) {
    touch(id);
    return Promise.resolve(hit.value);
  }
  if (hit && age <= maxMs) {
    touch(id);
    refreshInBackground(id, loader);
    return Promise.resolve(hit.value);
  }
  return loadOnce(id, loader);
}

function getCachedAt(key) {
  const hit = store.get(fullKey(key));
  return hit ? hit.storedAt : null;
}

function forget(prefix) {
  const head = fullKey(prefix);
  for (const key of store.keys()) {
    if (key.startsWith(head)) store.delete(key);
  }
}

function clearCache() {
  generation += 1;
  store.clear();
  pending.clear();
  refreshing.clear();
}

module.exports = {
  CACHE_FRESH_MS,
  CACHE_MAX_MS,
  SESSION_TTL_MS,
  remember,
  getCachedAt,
  forget,
  clearCache,
};
