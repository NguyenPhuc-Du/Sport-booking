const store = new Map();
let generation = 1;

// 8-minute cache session for admin search & analytics queries
const SESSION_TTL_MS = 8 * 60 * 1000;

function clearCache() {
  generation += 1;
  store.clear();
}

function remember(key, ttlMs, loader, forceRefresh) {
  const fullKey = `${generation}:${key}`;
  const hit = store.get(fullKey);
  if (!forceRefresh && hit && hit.exp > Date.now()) {
    return Promise.resolve(hit.value);
  }
  return Promise.resolve()
    .then(loader)
    .then((value) => {
      store.set(fullKey, { value, exp: Date.now() + ttlMs, cachedAt: Date.now() });
      return value;
    });
}

function getCachedAt(key) {
  const hit = store.get(`${generation}:${key}`);
  return hit ? hit.cachedAt : null;
}

module.exports = {
  SESSION_TTL_MS,
  clearCache,
  remember,
  getCachedAt,
};
