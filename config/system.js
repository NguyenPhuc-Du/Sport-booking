/**
 * [LOGIC] Cấu hình đường dẫn gốc của hai khu web.
 *
 * Mục đích       : tránh viết cứng "/admin" rải khắp route và view.
 * Tham số        : không có. File chỉ export một object.
 * Giá trị trả về : { prefixOwner, prefixAdmin }.
 * Được gọi từ    : routes/admin/index.route.js, middlewares/admin/locals.middleware.js.
 * Gọi tới        : không gọi hàm khác.
 *
 * [HỌC] Đổi prefixAdmin ở đây là mọi route quản trị và link trong Pug đổi theo,
 *       vì view đọc res.locals.prefixAdmin do locals.middleware gắn từ object này.
 */
module.exports = {
  prefixOwner: "/owner",
  // [UI] Mọi trang quản trị nằm dưới /admin. Đăng nhập là /admin/auth/...
  prefixAdmin: "/admin",
};
