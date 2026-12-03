const crypto = require("crypto");

/**
 * [LOGIC] Phát token chống giả mạo form (CSRF) và đưa vào view.
 *
 * CSRF (Cross-Site Request Forgery): trang web khác lợi dụng cookie đăng nhập
 * còn sống để gửi POST sang /admin hộ người dùng. Token trong cookie phải trùng
 * token trong form thì request mới được nhận.
 *
 * Mục đích       : mọi form Pug đọc res.locals.csrfToken để gửi kèm field _csrf.
 * Tham số        : req, res, next.
 * Giá trị trả về : không. Gọi next() sau khi gắn token.
 * Được gọi từ    : locals.middleware.js, cuối hàm, nên mọi trang /admin đều có token.
 * Gọi tới        : crypto.randomBytes khi cookie chưa tồn tại.
 *
 * [LƯU Ý] Cookie httpOnly nên JavaScript trên trang không đọc được.
 *         Form phải do server render sẵn giá trị. Fetch từ admin-shell gửi header
 *         x-csrf-token lấy từ thẻ meta csrf-token trong layouts/admin.pug.
 */
function attachCsrfToken(req, res, next) {
  let token = req.cookies && req.cookies.admin_csrf;
  if (!token) {
    // 24 byte ngẫu nhiên, ghi dạng hex. Không lấy từ dữ liệu người dùng nhập.
    token = crypto.randomBytes(24).toString("hex");
    res.cookie("admin_csrf", token, {
      httpOnly: true,
      sameSite: "lax",
      // path /admin: cookie này không đi kèm request sang /owner hay /api.
      path: "/admin",
    });
  }
  res.locals.csrfToken = token;
  next();
}

/**
 * [LOGIC] Chặn POST/PUT/PATCH/DELETE nếu token form không khớp cookie.
 *
 * Mục đích       : lớp này chạy trên /admin/auth và trên mọi route đã đăng nhập.
 * Tham số        : req, res, next.
 * Giá trị trả về : next() khi hợp lệ hoặc khi method chỉ đọc;
 *                  403 khi lệch hoặc thiếu token.
 * Được gọi từ    : routes/admin/index.route.js, hai chỗ
 *                  (nhánh /admin/auth và lớp authenticate phía sau).
 * Gọi tới        : không gọi DB.
 *
 * [HỌC] GET/HEAD/OPTIONS được bỏ qua vì chúng không ghi dữ liệu.
 *       So sánh dùng === trên hai chuỗi. Không có cửa sổ "token cũ vẫn dùng được":
 *       cookie một khi đã set thì giữ nguyên đến khi trình duyệt xóa.
 */
function verifyCsrfToken(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return next();
  }
  const cookie = req.cookies && req.cookies.admin_csrf;
  // Token có thể nằm trong body form, query, hoặc header do JS gửi.
  const sent =
    (req.body && req.body._csrf) || req.query._csrf || req.get("x-csrf-token");
  if (cookie && sent && cookie === sent) return next();
  return res.status(403).render("admin/pages/errors/403", {
    pageTitle: "Không có quyền",
  });
}

module.exports = { attachCsrfToken, verifyCsrfToken };
