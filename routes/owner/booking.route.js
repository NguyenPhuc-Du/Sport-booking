const express = require("express");
const router = express.Router();
const controller = require("../../controllers/owner/booking.controller");
const validate = require("../../validates/owner/booking.validate");

router.get("/", controller.index);
router.get("/list", controller.list);
router.get("/list/export", controller.exportList);
router.get("/:code/pdf", controller.bookingPdf);
router.post("/create", validate.create, controller.create);
router.post("/check-in", validate.checkIn, controller.checkIn);
router.post("/cancel", validate.cancel, controller.cancel);

module.exports = router;
