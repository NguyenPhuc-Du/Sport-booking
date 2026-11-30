const { AsyncLocalStorage } = require("async_hooks");
const mongoose = require("mongoose");

const als = new AsyncLocalStorage();

function attachDbTimingListener() {
  if (process.env.DEBUG_TIMING !== "1") return;
  const attach = () => {
    const client = mongoose.connection.getClient();
    if (!client || client.__adTiming) return;
    client.__adTiming = true;
    const recordDuration = (event) => {
      const store = als.getStore();
      if (!store) return;
      const began = store.starts.get(event.requestId);
      if (!began) return;
      store.db += Date.now() - began;
      store.starts.delete(event.requestId);
    };
    client.on("commandStarted", (event) => {
      const store = als.getStore();
      if (store) store.starts.set(event.requestId, Date.now());
    });
    client.on("commandSucceeded", recordDuration);
    client.on("commandFailed", recordDuration);
  };
  if (mongoose.connection.readyState === 1) attach();
  else mongoose.connection.once("connected", attach);
}

attachDbTimingListener();

function requestTimingMiddleware(req, res, next) {
  if (process.env.DEBUG_TIMING !== "1") return next();
  const store = { db: 0, starts: new Map() };
  const began = Date.now();
  als.run(store, () => {
    res.on("finish", () => {
      const total = Date.now() - began;
      console.log(`[timing] ${req.method} ${req.originalUrl} total=${total}ms db=${store.db}ms`);
    });
    res.setHeader("X-Response-Ms", "0");
    const end = res.end;
    res.end = function patched(...args) {
      res.setHeader("X-Response-Ms", String(Date.now() - began));
      res.setHeader("X-Db-Ms", String(store.db));
      return end.apply(this, args);
    };
    next();
  });
}

module.exports = requestTimingMiddleware;
