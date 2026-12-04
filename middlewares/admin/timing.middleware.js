const { AsyncLocalStorage } = require("async_hooks");
const mongoose = require("mongoose");

/**
 * [HỌC] AsyncLocalStorage giữ một túi dữ liệu theo từng chuỗi async.
 * Request A và request B chạy xen kẽ trên cùng process vẫn có store.db riêng,
 * vì als.run gắn store vào ngữ cảnh của request đó.
 */
const als = new AsyncLocalStorage();

/**
 * [DB] Gắn listener đếm thời gian lệnh MongoDB. Chỉ chạy khi DEBUG_TIMING=1.
 *
 * Mục đích       : cộng dồn thời gian commandSucceeded / commandFailed vào
 *                  store của request đang chạy, để log total và db riêng.
 * Tham số        : không. Đọc mongoose.connection.
 * Giá trị trả về : không.
 * Được gọi từ    : cuối file, lúc module được require (khi index nạp route admin).
 * Gọi tới        : client.on("commandStarted" | "commandSucceeded" | "commandFailed").
 *
 * [LƯU Ý] Listener gắn một lần cho cả process (cờ client.__adTiming).
 *         monitorCommands trong config/database.js cũng phải bật, nếu không
 *         driver không phát các sự kiện command*.
 */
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
  // Pool có thể chưa sẵn sàng lúc file này được require, vì database.connect()
  // chạy song song. readyState === 1 thì gắn ngay; chưa thì đợi sự kiện connected.
  if (mongoose.connection.readyState === 1) attach();
  else mongoose.connection.once("connected", attach);
}

attachDbTimingListener();

/**
 * [LOGIC] Middleware đo thời gian mỗi request /admin.
 *
 * Mục đích       : khi tối ưu trang chậm, tách "chờ MongoDB" khỏi "chờ render Pug".
 * Tham số        : req, res, next.
 * Giá trị trả về : next() ngay nếu DEBUG_TIMING khác "1" (đường production không bị bọc).
 * Được gọi từ    : routes/admin/index.route.js, lớp đầu tiên của PATH /admin.
 * Gọi tới        : als.run, rồi next() bên trong ngữ cảnh đó.
 *                  Mọi Model.find phía sau trên cùng request mới cộng được vào store.db.
 */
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
    // Ghi đè res.end để header mang số đo ngay trước khi byte cuối được gửi.
    // Header phải set trước khi end, nên không gắn được trong sự kiện finish.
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
