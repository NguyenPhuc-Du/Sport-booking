const cache = require("./memory-cache");

const FIVE_MINUTES_MS = 5 * 60 * 1000;

function rememberOwnerCache(key, loader) {
  return cache.remember(key, FIVE_MINUTES_MS, loader);
}

function clearOwnerCache(prefix) {
  cache.forget(prefix);
}

module.exports = {
  FIVE_MINUTES_MS,
  rememberOwnerCache,
  clearOwnerCache,
};
