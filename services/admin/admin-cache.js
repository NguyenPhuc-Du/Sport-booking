/**
 * [CACHE] Bộ nhớ tạm của web quản trị. Nằm trong RAM của process Node,
 * mất khi restart server. Không ghi vào MongoDB.
 *
 * Cửa sổ thời gian (kiểm tra trong remember, mốc nạp là storedAt):
 *   - 0 đến 5 phút (CACHE_FRESH_MS): trả bản trong RAM, không gọi loader.
 *   - hơn 5 phút đến 10 phút (CACHE_MAX_MS): trả bản cũ ngay, tải bản mới ở nền.
 *   - hơn 10 phút: bỏ bản cũ, đợi loader (thường là truy vấn MongoDB).
 * Nhiều request cùng một khóa lúc đang tải thì chỉ một loader chạy (pending).
 *
 * Được gọi từ: authenticate, load-access (qua rbac và menu), user, account,
 * role, rate, commission, payment, analytics, platform-dashboard.
 * Làm mới ngay: clearCache() sau thêm/sửa/xóa hoặc đăng xuất.
 * Debounce ô tìm kiếm không nằm ở đây. Ô tìm trên trình duyệt nằm ở
 * public/admin/js/search-input.js.
 */

// [CACHE] 5 phút: trong cửa sổ này bản nhớ còn mới, không gọi loader.
const CACHE_FRESH_MS = 5 * 60 * 1000;
// [CACHE] 10 phút: trần. Quá mốc này bắt buộc chạy lại hàm lấy dữ liệu.
const CACHE_MAX_MS = 10 * 60 * 1000;
// [CACHE] Trần mà dashboard, menu, thanh toán, hoa hồng, vai trò truyền vào remember.
const SESSION_TTL_MS = CACHE_MAX_MS;
// [CACHE] Trần số khóa. Vượt thì xóa khóa lâu chưa được đọc (xem trim và touch).
const MAX_ENTRIES = 50;

// [CACHE] Map giữ thứ tự chèn: đầu mảng là cũ nhất, cuối là vừa dùng.
// [HỌC] Map khác object thường ở chỗ khóa có thứ tự và không đụng prototype.
const store = new Map();
// [CACHE] Khóa đang có một Promise tải dở. Request thứ hai nhận cùng Promise.
const pending = new Map();
// [CACHE] Khóa đang được tải nền. Set chỉ cần biết "có mặt hay không".
const refreshing = new Set();
// [CACHE] Đời của bộ nhớ. clearCache tăng số này để khóa cũ không còn khớp fullKey.
let generation = 1;

/**
 * [CACHE] Ghép đời hiện tại vào khóa logic.
 * Mục đích: "menu" của đời 1 và đời 2 không đụng nhau sau clearCache.
 * Tham số: key — chuỗi do service đặt, ví dụ "menu", "user:<id>:<tv>".
 * Trả về: "<generation>:<key>".
 * Được gọi từ: remember, getCachedAt, forget.
 */
function fullKey(key) {
  return `${generation}:${key}`;
}

/**
 * [CACHE] Đẩy khóa vừa đọc xuống cuối Map (LRU: Least Recently Used,
 * giữ bản vừa dùng, bỏ bản lâu không ai đọc).
 * Map không có hàm "đưa lên cuối", nên xóa rồi chèn lại chính là cách đổi thứ tự.
 * Tham số: key — khóa đã gồm generation.
 * Được gọi từ: remember, khi bản nhớ còn trong hạn.
 */
function touch(key) {
  const hit = store.get(key);
  if (!hit) return;
  store.delete(key);
  store.set(key, hit);
}

/**
 * [CACHE] Giữ store không quá MAX_ENTRIES bằng cách xóa khóa đầu Map
 * (lâu nhất chưa được touch).
 * Được gọi từ: save, mỗi lần ghi một bản mới.
 * [LƯU Ý] 50 khóa là ít. Nhiều admin đăng nhập (mỗi người một khóa user:id:tv)
 * có thể đẩy mất bản dashboard hoặc menu.
 */
function trim() {
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    store.delete(oldest);
  }
}

/**
 * [CACHE] Ghi giá trị kèm mốc thời gian nạp.
 * storedAt là mốc mà remember dùng để tính tuổi bản nhớ.
 * Tham số: key đã gồm generation, value là dữ liệu bất kỳ (user, menu, báo cáo).
 * Được gọi từ: loadOnce khi tải xong, refreshInBackground khi tải nền xong.
 */
function save(key, value) {
  store.set(key, { value, storedAt: Date.now() });
  trim();
}

/**
 * [CACHE] Một khóa chỉ có một lần tải (single-flight).
 * Mục đích: 20 request đồng thời cùng khóa chỉ chạy loader một lần.
 * Loader thường là hàm async bên trong có Model.find hoặc aggregate.
 * Tham số: key đầy đủ, loader không tham số.
 * Trả về: Promise của value.
 * Được gọi từ: remember, khi chưa có bản hoặc bản đã quá CACHE_MAX_MS.
 * [LƯU Ý] clearCache không hủy Promise đang bay. Khi xong, save ghi vào khóa
 * đời cũ. fullKey mới không đọc khóa đó, nhưng ô nhớ vẫn chiếm chỗ đến khi trim.
 */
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
      // Xóa pending trước khi ném lỗi, nếu không khóa này kẹt ở trạng thái "đang tải".
      pending.delete(key);
      throw err;
    });
  pending.set(key, job);
  return job;
}

/**
 * [CACHE] Làm mới nền. Request hiện tại không đợi.
 * Mục đích: trong phút 5–10 người dùng nhận bản cũ, MongoDB chạy song song.
 * Lỗi loader bị nuốt để một lần tải nền hỏng không làm hỏng response đang trả.
 * Được gọi từ: remember, nhánh tuổi nằm giữa freshMs và maxMs.
 */
function refreshInBackground(key, loader) {
  if (refreshing.has(key) || pending.has(key)) return;
  refreshing.add(key);
  Promise.resolve()
    .then(loader)
    .then((value) => save(key, value))
    .catch(() => {})
    .finally(() => refreshing.delete(key));
}

/**
 * [CACHE] Hàm service gọi khi muốn nhớ một kết quả.
 *
 * Tham số:
 *   key          — khóa logic, chưa gồm generation.
 *   ttlMs        — trần tuổi caller muốn, bị cắt không vượt 10 phút.
 *                  authenticate truyền 60000 nên cửa sổ tươi = cửa sổ tối đa = 1 phút,
 *                  không có giai đoạn trả bản cũ.
 *                  Service truyền SESSION_TTL_MS thì đủ 5 phút tươi + 5 phút cũ.
 *   loader       — hàm lấy dữ liệu mới. Chỉ chạy khi cần.
 *   forceRefresh — true thì xóa đúng một khóa rồi tải lại.
 * Trả về: Promise của value.
 * Được gọi từ: các service admin liệt kê ở đầu file.
 * Gọi tới: touch, refreshInBackground, loadOnce.
 */
function remember(key, ttlMs, loader, forceRefresh) {
  const maxMs = Math.min(Number(ttlMs) || CACHE_MAX_MS, CACHE_MAX_MS);
  const freshMs = Math.min(CACHE_FRESH_MS, maxMs);
  const id = fullKey(key);
  // [LOGIC] Một số chỗ truyền true sau khi sửa đúng một mảng dữ liệu,
  // thay vì xóa cả kho bằng clearCache.
  if (forceRefresh) store.delete(id);
  const hit = store.get(id);
  // Chưa có bản thì age là Infinity, mọi so sánh <= đều sai, rơi xuống loadOnce.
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

/**
 * [CACHE] Đọc mốc storedAt để giao diện hiện "số liệu lúc hh:mm".
 * Tham số: key logic. Trả về số miligiây, hoặc null nếu chưa từng nạp.
 * Được gọi từ: analytics.service.js, payment.service.js.
 */
function getCachedAt(key) {
  const hit = store.get(fullKey(key));
  return hit ? hit.storedAt : null;
}

/**
 * [CACHE] Xóa mọi khóa của đời hiện tại mà phần logic bắt đầu bằng prefix.
 * Khu admin sau khi ghi thường gọi clearCache (xóa sạch) thay vì forget.
 * [LƯU Ý] startsWith không đòi dấu phân tách. prefix "payment" cũng khớp "paymentX".
 */
function forget(prefix) {
  const head = fullKey(prefix);
  for (const key of store.keys()) {
    if (key.startsWith(head)) store.delete(key);
  }
}

/**
 * [CACHE] Xóa toàn bộ nhớ ngay.
 * Mục đích: sau đăng xuất, đổi quyền, sửa hoa hồng, sửa user, ghi sổ cái.
 * Tăng generation trước khi clear để loader đang bay ghi vào khóa đời cũ,
 * không đè bản đời mới.
 * Được gọi từ: auth.controller (đăng xuất), user, account, role, commission,
 * rate, ledger, và vài service owner/app khi dữ liệu làm dashboard admin đổi.
 */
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
