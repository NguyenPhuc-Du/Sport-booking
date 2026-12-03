/**
 * [LOGIC] Cổng vào console quản trị, chạy sau load-access.
 *
 * Mục đích       : chủ sân (OWNER) và khách (USER) có thể có cookie hợp lệ
 *                  nhưng không có quyền console. Mảng permissions rỗng thì dừng tại đây,
 *                  không cho rơi xuống dashboard hay thanh toán.
 * Tham số        : req, res, next — middleware Express chuẩn.
 *                  Đọc req.access.permissions do load-access.middleware.js gắn.
 * Giá trị trả về : next() khi có ít nhất một quyền; nếu không thì render 403.
 * Được gọi từ    : routes/admin/index.route.js, lớp app.use(PATH, authenticate, loadAccess, requireConsole, ...).
 * Gọi tới        : không gọi DB. Quyết định dựa trên dữ liệu đã nạp trong request.
 *
 * [LƯU Ý] Hàm không kiểm tra tên vai trò. Ai được gán ít nhất một permission
 *         trong user_roles / role_permissions đều đi qua cửa này.
 */
module.exports = (req, res, next) => {
  const permissions = req.access && req.access.permissions;
  if (permissions && permissions.length) return next();
  return res.status(403).render("admin/pages/errors/403", {
    pageTitle: "Không có quyền",
  });
};
