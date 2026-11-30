function redirectWithError(req, res, message) {
  req.flash("error", message);
  const accountType = req.params.loai || "owners";
  return res.redirect(req.get("Referrer") || `/admin/accounts/${accountType}`);
}

function validateCreateAccount(req, res, next) {
  const fullName = String(req.body.fullName || "").trim();
  const email = String(req.body.email || "").trim();
  const phone = String(req.body.phone || "").trim();
  if (!fullName || !email || !phone) {
    return redirectWithError(req, res, "Nhập đủ họ tên, email và số điện thoại");
  }
  if (String(req.body.password || "").length < 8) {
    return redirectWithError(req, res, "Mật khẩu tối thiểu 8 ký tự");
  }
  return next();
}

function validateUpdateAccount(req, res, next) {
  if (!String(req.body.fullName || "").trim() || !String(req.body.email || "").trim()) {
    return redirectWithError(req, res, "Nhập đủ họ tên và email");
  }
  return next();
}

function validateResetPassword(req, res, next) {
  const password = String(req.body.password || "");
  if (password.length < 8) {
    return redirectWithError(req, res, "Mật khẩu mới tối thiểu 8 ký tự");
  }
  if (password !== String(req.body.confirm || "")) {
    return redirectWithError(req, res, "Mật khẩu nhập lại chưa khớp");
  }
  return next();
}

module.exports = {
  validateCreateAccount,
  validateUpdateAccount,
  validateResetPassword,
};
