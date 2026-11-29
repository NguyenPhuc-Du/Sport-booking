/**
 * Kiểm tra form tạo quản trị viên trước khi ghi database.
 * Cho phép gán mọi vai trò quản trị hệ thống và vai trò tùy chỉnh (trừ OWNER, USER).
 */
function create(req, res, next) {
  const fullName = String(req.body.fullName || "").trim();
  const email = String(req.body.email || "").trim();
  const phone = String(req.body.phone || "").trim();
  const password = String(req.body.password || "");
  const role = String(req.body.role || "").trim().toUpperCase();

  if (!fullName || !email || !phone) {
    req.flash("error", "Nhập đủ họ tên, email và số điện thoại");
    return res.redirect("/admin/admins");
  }
  if (!role || ["OWNER", "USER"].includes(role) || !/^[A-Z][A-Z0-9_]{1,40}$/.test(role)) {
    req.flash("error", "Vui lòng chọn một vai trò quản trị hợp lệ");
    return res.redirect("/admin/admins");
  }
  if (password.length < 6) {
    req.flash("error", "Mật khẩu tối thiểu 6 ký tự");
    return res.redirect("/admin/admins");
  }
  req.body.role = role;
  return next();
}

module.exports = { create };
