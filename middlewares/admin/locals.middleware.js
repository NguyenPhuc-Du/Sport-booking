const systemConfig = require("../../config/system");
const { attachCsrfToken } = require("./csrf.middleware");
const { getRoleLabel, getStatusLabel } = require("../../helpers/status-label");

module.exports = (req, res, next) => {
  res.locals.prefixAdmin = systemConfig.prefixAdmin;
  res.locals.prefixOwner = systemConfig.prefixOwner;
  res.locals.panelRole = "admin";
  res.locals.panelHome = systemConfig.prefixAdmin + "/dashboard";
  res.locals.menu = [];
  res.locals.getRoleLabel = getRoleLabel;
  res.locals.getStatusLabel = getStatusLabel;
  res.locals.nhanVaiTro = getRoleLabel;
  res.locals.nhanTrangThai = getStatusLabel;
  attachCsrfToken(req, res, next);
};
