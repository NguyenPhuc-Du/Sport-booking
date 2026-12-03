const { accessOf, can } = require("../../services/admin/rbac.service");
const { getMenuForUser } = require("../../services/admin/menu.service");

/**
 * [LOGIC] Nạp vai trò, danh sách quyền và cây menu cho request đã đăng nhập.
 *
 * Mục đích       : controller và view không tự hỏi "user này được làm gì".
 *                  Chúng đọc req.access và res.locals.menu / res.locals.can.
 * Tham số        : req.user — document user do authenticate.middleware.js gắn.
 * Giá trị trả về : không return dữ liệu. Gắn lên request rồi next().
 *                  Lỗi thì next(error) để error handler /admin render trang 500.
 * Được gọi từ    : routes/admin/index.route.js, ngay sau authenticate.
 * Gọi tới        : rbac.service.accessOf (có cache 60 giây, bên trong truy vấn
 *                  user_roles, roles, role_permissions, permissions),
 *                  menu.service.getMenuForUser (cache menu tới 10 phút,
 *                  rồi lọc theo quyền của user ngay trong RAM).
 *
 * [CACHE] Quyền nhớ theo user 60 giây. Menu gốc nhớ chung 5–10 phút.
 *         Đổi quyền gọi clearCache() ở role.service / user.service thì lần sau mới thấy menu mới.
 */
module.exports = async (req, res, next) => {
  try {
    const access = await accessOf(req.user._id);
    req.access = access;
    // [UI] Pug gọi can("mã-quyền") để ẩn nút. can chỉ là includes trên mảng đã nạp.
    const allowed = (code) => can(access.permissions, code);
    res.locals.can = allowed;
    res.locals.accessRole = access.role;
    // [UI] sider.pug lặp res.locals.menu. Mảng rỗng thì GET /admin trả 403
    // vì index.route.js không tìm thấy mục đầu tiên để redirect.
    res.locals.menu = await getMenuForUser(access.permissions);
    res.locals.currentPath = req.path;
    return next();
  } catch (error) {
    return next(error);
  }
};
