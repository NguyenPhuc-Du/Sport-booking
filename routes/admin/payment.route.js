const express = require("express");
const controller = require("../../controllers/admin/payment.controller");
const authorize = require("../../middlewares/admin/authorize.middleware");

const router = express.Router();
router.get("/", authorize("commission:payments"), controller.index);
router.get("/xuat-excel", authorize("commission:payments"), controller.exportExcel);
router.get("/:id/pdf", authorize("commission:payments"), controller.exportPdf);

module.exports = router;
