/**
 * [LOGIC] Nhà máy middleware: mỗi route khai báo một mã quyền cần có.
 *
 * Mục đích       : chặn đúng một thao tác (xem danh sách, xuất Excel, sửa vai trò, ...)
 *                  sau khi load-access đã gắn req.access.permissions.
 * Tham số        : permission — chuỗi mã quyền, ví dụ "commission:payments".
 *                  Mã này phải trùng requiredPermission của menu và collection permissions.
 * Giá trị trả về : hàm middleware (req, res, next) để đưa vào router.
 * Được gọi từ    : từng file routes/admin/*.route.js, ví dụ payment.route.js.
 * Gọi tới        : không gọi service. Chỉ đọc mảng quyền đã nạp sẵn trên request.
 *
 * [HỌC] require-admin.middleware.js chỉ hỏi "có ít nhất một quyền console không".
 *       authorize hỏi "có đúng mã này không". Một người vào được /admin vẫn có thể
 *       bị 403 ở từng route.
 */
function authorize(permission) {
  return (req, res, next) => {
    // [LOGIC] includes so khớp đúng chuỗi. Không có phân cấp quyền cha-con ở bước này.
    const allowed = req.access && req.access.permissions.includes(permission);
    if (allowed) return next();
    // [UI] Trình duyệt nhận trang 403. Fetch/API nhận JSON vì Accept không ưu tiên HTML.
    if (req.accepts("html")) {
      return res.status(403).render("admin/pages/errors/403", {
        pageTitle: "Không có quyền",
      });
    }
    return res
      .status(403)
      .json({ message: "Bạn không có quyền thực hiện thao tác này" });
  };
}

module.exports = authorize;
