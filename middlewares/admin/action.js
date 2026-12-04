const asyncHandler = require("../../helpers/async-handler");
const { ServiceError } = require("../../services/admin/auth.service");

/**
 * [UI] Đổi lỗi nghiệp vụ thành một câu tiếng Việt để flash lên trang.
 * ServiceError: lỗi cố ý từ service (dữ liệu không hợp lệ, không đủ quyền nghiệp vụ).
 * ValidationError: Mongoose từ chối document vì sai schema, chưa ghi DB.
 * Lỗi khác (mất mạng, throw lạ) không đưa message gốc ra màn hình, tránh lộ chi tiết hệ thống.
 * Được gọi từ: action(), nhánh catch.
 */
function errorText(error) {
  if (error instanceof ServiceError) return error.message;
  if (error && error.name === "ValidationError") {
    return "Dữ liệu không khớp cấu trúc tài khoản, chưa được ghi";
  }
  return "Thao tác thất bại";
}

/**
 * [UI] Chọn URL redirect sau khi ghi xong hoặc ghi lỗi.
 * where là hàm thì nhận (req, result) để route quyết định theo dữ liệu vừa tạo
 * (ví dụ nhảy tới trang chi tiết của id mới).
 * where là chuỗi thì dùng thẳng. Không truyền thì quay về trang vừa gửi form
 * (Referrer), cuối cùng mới rơi về /admin/users.
 * Được gọi từ: action().
 */
function destination(req, where, result) {
  if (typeof where === "function") return where(req, result);
  return where || req.get("Referrer") || "/admin/users";
}

/**
 * [LOGIC] Khuôn POST "làm việc rồi quay lại trang", dùng cho thao tác ghi ngắn.
 *
 * Mục đích       : controller không lặp try/catch, flash, redirect cho từng nút
 *                  khóa tài khoản, đổi vai trò, lưu cấu hình.
 * Tham số        :
 *   work    — hàm async (req) => result. Bên trong gọi service. Ném ServiceError khi từ chối.
 *   options — { success, to, failTo }.
 *             success: chuỗi hoặc hàm (req, result) => chuỗi, đưa vào flash "success".
 *             to: nơi đi khi thành công.
 *             failTo: nơi đi khi lỗi. Thiếu thì dùng to.
 * Giá trị trả về : middleware Express đã bọc asyncHandler.
 * Được gọi từ    : các controller admin khi khai báo handler dạng action(work, options).
 * Gọi tới        : work (service), req.flash, res.redirect, asyncHandler.
 *
 * [HỌC] Flash sống trong session một lần redirect. View đọc ở request kế tiếp
 *       rồi express-flash xóa. Người dùng thấy thông báo đúng sau khi trình duyệt tải lại trang.
 */
function action(work, options) {
  const opts = options || {};
  return asyncHandler(async (req, res) => {
    try {
      const result = await work(req);
      const success =
        typeof opts.success === "function" ? opts.success(req, result) : opts.success;
      if (success) req.flash("success", success);
      return res.redirect(destination(req, opts.to, result));
    } catch (error) {
      req.flash("error", errorText(error));
      return res.redirect(destination(req, opts.failTo || opts.to));
    }
  });
}

module.exports = { action };
