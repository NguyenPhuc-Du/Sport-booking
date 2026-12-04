const jwt = require("jsonwebtoken");
const { userRepository: User } = require("../../repositories/user.repository");
const { remember } = require("../../services/admin/admin-cache");

// [LOGIC] Cookie chỉ tồn tại cho path /admin. Khu owner dùng cookie khác.
const COOKIE = "admin_access_token";

/**
 * [LOGIC] Xóa cookie đăng nhập admin khi token hỏng hoặc user không còn hiệu lực.
 * Tham số: res. path phải trùng lúc set cookie, nếu không trình duyệt không xóa.
 * Được gọi từ: middleware export bên dưới, các nhánh từ chối.
 */
function clear(res) {
  res.clearCookie(COOKIE, { path: "/admin" });
}

/**
 * [UI] Trả 401 theo kiểu client đang hỏi.
 * Trình duyệt (Accept có html) thấy trang "Cần đăng nhập".
 * Fetch nhận JSON để JS tự xử lý, không nhận nhầm một trang HTML.
 * Được gọi từ: middleware export bên dưới.
 */
function send401(req, res) {
  if (req.accepts("html")) {
    return res.status(401).render("admin/pages/auth/unauthorized", {
      pageTitle: "Cần đăng nhập",
    });
  }
  return res.status(401).json({ message: "Bạn cần đăng nhập" });
}

/**
 * [LOGIC] Xác thực mọi request /admin trừ nhánh /admin/auth.
 *
 * Mục đích       : biết req.user là ai trước khi nạp quyền và mở controller.
 * Tham số        : req.cookies.admin_access_token — JWT ký bằng JWT_SECRET.
 * Giá trị trả về : next() khi user active và token_version còn khớp;
 *                  401 khi thiếu cookie, chữ ký sai, user khóa, hoặc token đã bị thu hồi.
 * Được gọi từ    : routes/admin/index.route.js, đứng trước loadAccess và requireConsole.
 * Gọi tới        : jwt.verify, admin-cache.remember, User.findById.
 *
 * [CACHE] Khóa là user:<id>:<tv>, tv lấy từ JWT, sống tối đa 60 giây.
 *         Bản user trong RAM vẫn mang token_version cũ cho đến khi hết 60 giây
 *         hoặc có clearCache(). So sánh version ở dưới đọc bản đó, nên thu hồi
 *         phiên chỉ có hiệu lực ngay nếu service sửa user đã gọi clearCache.
 */
module.exports = async (req, res, next) => {
  const token = req.cookies[COOKIE];
  if (!token || typeof token !== "string") return send401(req, res);

  try {
    // [LOGIC] verify vừa kiểm chữ ký vừa kiểm hạn. Ném lỗi nếu token bị sửa hoặc hết hạn.
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    /* ===== [DB] TRUY VẤN: Lấy user cho phiên đăng nhập admin =====
     * Mục đích      : lấy document user (trừ password_hash) để gắn req.user
     *                 và kiểm status + token_version.
     * Dòng RUN      : User.findById bên trong loader của remember, chỉ chạy khi
     *                 cache hết hạn hoặc chưa có khóa. remember trả Promise.resolve
     *                 nếu bản trong RAM còn trong 60 giây.
     * Chuỗi kết nối : Trình duyệt gửi cookie admin_access_token
     *     -> routes/admin/index.route.js (lớp authenticate)
     *     -> middleware này
     *     -> remember trong services/admin/admin-cache.js
     *     -> User.findById
     *     -> pool đã mở bởi config/database.js (MONGODB_URL)
     *     -> req.user + res.locals.user
     *     -> load-access.middleware.js
     * Tham số       : decoded.id lấy từ token đã verify, không nối chuỗi truy vấn.
     *                 Mongoose tự gửi ObjectId. select("-password_hash") bỏ cột mật khẩu
     *                 để hash không lọt vào view qua res.locals.user.
     * Kết quả trả về: plain object (lean), hoặc null nếu id không còn.
     * Tần suất chạy : mỗi request /admin đã đăng nhập, nhưng DB chỉ chạm khi
     *                 khóa user:<id>:<tv> quá 60 giây.
     * Chi phí       : tìm theo _id, nhẹ, nên có index mặc định của MongoDB.
     *                 Không JOIN. Phiên bản SQL tương đương:
     *                 SELECT * EXCEPT password_hash FROM users WHERE _id = ?
     */
    const user = await remember(`user:${decoded.id}:${decoded.tv || 0}`, 60000, () =>
      User.findById(decoded.id).select("-password_hash").lean(),
    );
    // [LOGIC] token_version trong DB tăng khi thu hồi phiên. Token cũ mang tv cũ bị loại.
    const version = Number(user && user.token_version) || 0;
    const tokenVersion = Number(decoded.tv) || 0;
    if (!user || user.status !== "active" || tokenVersion !== version) {
      clear(res);
      return send401(req, res);
    }
    // [LOGIC] Controller đọc req.user. Pug đọc res.locals.user (header hiện tên).
    req.user = user;
    res.locals.user = user;
    return next();
  } catch (error) {
    // jwt.verify ném lỗi khi sai chữ ký hoặc hết hạn. Xóa cookie để trình duyệt không gửi lại mã hỏng.
    clear(res);
    return send401(req, res);
  }
};
