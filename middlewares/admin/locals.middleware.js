const systemConfig = require("../../config/system");
const { attachCsrfToken } = require("./csrf.middleware");
const { getRoleLabel, getStatusLabel } = require("../../helpers/status-label");

/**
 * [UI] Gắn biến dùng chung cho mọi view Pug khu admin, kể cả trang đăng nhập.
 *
 * Mục đích       : layout, form và nhãn trạng thái không cần require config
 *                  hay helper. Express tự đưa res.locals vào template.
 * Tham số        : req, res, next.
 * Giá trị trả về : không. Kết thúc bằng attachCsrfToken, hàm đó mới gọi next().
 * Được gọi từ    : routes/admin/index.route.js, lớp app.use(PATH, timing, localsAdmin).
 *                  Chạy TRƯỚC kiểm tra đăng nhập, nên trang /admin/auth cũng có prefixAdmin.
 * Gọi tới        : attachCsrfToken (phát cookie admin_csrf nếu chưa có).
 *
 * [LƯU Ý] menu khởi tạo mảng rỗng. load-access.middleware.js ghi đè bằng menu thật
 *         sau khi biết quyền. Trang login không đi qua load-access nên sidebar không có mục.
 */
module.exports = (req, res, next) => {
  // [UI] prefixAdmin = "/admin". Link trong Pug viết prefixAdmin + "/payments".
  res.locals.prefixAdmin = systemConfig.prefixAdmin;
  res.locals.prefixOwner = systemConfig.prefixOwner;
  res.locals.panelRole = "admin";
  res.locals.panelHome = systemConfig.prefixAdmin + "/dashboard";
  res.locals.menu = [];
  // [UI] Hai tên cho cùng một hàm nhãn: tên tiếng Anh và tên tiếng Việt.
  // View cũ và view mới cùng gọi được, không cần sửa Pug khi đổi tên helper.
  res.locals.getRoleLabel = getRoleLabel;
  res.locals.getStatusLabel = getStatusLabel;
  res.locals.nhanVaiTro = getRoleLabel;
  res.locals.nhanTrangThai = getStatusLabel;
  attachCsrfToken(req, res, next);
};
