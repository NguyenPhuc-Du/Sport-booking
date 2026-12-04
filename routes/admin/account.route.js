const express = require("express");
const multer = require("multer");
const controller = require("../../controllers/admin/account.controller");
const authorize = require("../../middlewares/admin/authorize.middleware");
const validate = require("../../validates/admin/admin-user.validate");

const validateAccount = require("../../validates/admin/account.validate");

const router = express.Router();
const uploadMemory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

function registerAccountTypeRoutes(accountType) {
  const base = `/${accountType}`;
  router.get(base, authorize("user:view"), controller[accountType === "owners" ? "owners" : "customers"]);
  router.get(`${base}/new`, authorize("user:create"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.form(req, res, next);
  });
  router.post(base, authorize("user:create"), (req, res, next) => {
    req.params.accountType = accountType;
    return validateAccount.validateCreateAccount(req, res, () => controller.createAccount(req, res, next));
  });
  router.get(`${base}/xuat-excel`, authorize("user:view"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.exportExcel(req, res, next);
  });
  router.get(`${base}/xuat-pdf`, authorize("user:view"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.exportPdf(req, res, next);
  });
  router.get(`${base}/mau-excel`, authorize("user:create"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.downloadExcelTemplate(req, res, next);
  });
  router.post(`${base}/nhap-excel`, authorize("user:create"), uploadMemory.single("tep"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.importExcel(req, res, next);
  });
  router.post(`${base}/hang-loat`, (req, res, next) => {
    const permissions = (req.access && req.access.permissions) || [];
    if (!permissions.includes("user:lock") && !permissions.includes("user:update")) {
      return res.status(403).render("admin/pages/errors/403", { pageTitle: "Không có quyền" });
    }
    req.params.accountType = accountType;
    return controller.bulkAction(req, res, next);
  });
  router.get(`${base}/:id`, authorize("user:view"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.detail(req, res, next);
  });
  router.get(`${base}/:id/edit`, authorize("user:update"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.form(req, res, next);
  });
  router.post(`${base}/:id`, authorize("user:update"), (req, res, next) => {
    req.params.accountType = accountType;
    return validateAccount.validateUpdateAccount(req, res, () => controller.updateAccount(req, res, next));
  });
  router.post(`${base}/:id/status`, authorize("user:lock"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.updateAccountStatus(req, res, next);
  });
  router.post(`${base}/:id/password`, authorize("user:reset_password"), (req, res, next) => {
    req.params.accountType = accountType;
    return validateAccount.validateResetPassword(req, res, () => controller.resetAccountPassword(req, res, next));
  });
  router.post(`${base}/:id/delete`, authorize("user:update"), (req, res, next) => {
    req.params.accountType = accountType;
    return controller.deleteAccount(req, res, next);
  });
}

registerAccountTypeRoutes("owners");
registerAccountTypeRoutes("customers");

const admins = express.Router();
admins.get("/", authorize("admin:view"), controller.admins);
admins.post("/", authorize("user:create"), validate.create, controller.createAdmin);
admins.post("/:id/edit", authorize("user:update"), controller.updateAdmin);
admins.post("/:id/role", authorize("user:change_role"), controller.changeAdminRole);
admins.post("/:id/status", authorize("user:lock"), controller.toggleAdminStatus);
admins.post("/:id/password", authorize("user:reset_password"), validateAccount.validateResetPassword, controller.resetAdminPassword);
admins.post("/:id/delete", authorize("system:override"), controller.removeAdmin);

const profile = express.Router();
profile.get("/", authorize("account:profile"), controller.profile);
profile.post("/", authorize("account:profile"), controller.saveProfile);
profile.post("/password", authorize("account:profile"), controller.changePassword);

module.exports = router;
module.exports.admins = admins;
module.exports.profile = profile;
