const mongoose = require("mongoose");
const { priceRuleRepository: PriceRule } = require("../../repositories/price-rule.repository");
const facilityService = require("../../services/owner/facility.service");

async function checkDuplicatedTime({
  courtIds,
  dayType,
  timeStart,
  timeEnd,
  excludeId,
}) {
  const dayTypes =
    dayType === "all" ? ["weekday", "weekend", "all"] : [dayType, "all"];
  const query = {
    court: { $in: courtIds },
    status: "active",
    dayType: { $in: dayTypes },
    timeStart: { $lt: timeEnd },
    timeEnd: { $gt: timeStart },
  };
  if (excludeId) query._id = { $ne: excludeId };
  return PriceRule.findOne(query).select("_id").lean();
}

function validatePriceRule({ isEdit } = {}) {
  return async (req, res, next) => {
    const ownerId = res.locals.user.id;
    const { dayType, court } = req.body;

    if (!(req.body.name || "").trim()) {
      req.flash("error", "Vui lòng không bỏ trống tên khung giá");
      return res.redirect(req.get("Referrer"));
    }

    if (!req.body.venueId || !mongoose.Types.ObjectId.isValid(req.body.venueId)) {
      req.flash("error", "Cơ sở không tồn tại");
      return res.redirect(req.get("Referrer"));
    }

    const venues = await facilityService.getAllVenueByOwnerId(ownerId);
    const isRightVenue = venues.find(
      (item) => String(item._id) === String(req.body.venueId),
    );

    if (!isRightVenue) {
      req.flash("error", "Cơ sở không tồn tại");
      return res.redirect(req.get("Referrer"));
    }

    const allCourts = await facilityService.getCourtsByVenueIds(
      venues.map((v) => v._id),
    );
    const venueCourts = allCourts.filter(
      (item) => String(item.venue_id) === String(isRightVenue._id),
    );

    let courtIds = [];
    let excludeId;

    if (isEdit) {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        req.flash("error", "Bảng giá không tồn tại");
        return res.redirect(req.get("Referrer"));
      }

      const priceRule = await PriceRule.findById(req.params.id)
        .select("court")
        .lean();
      const ownsCurrent =
        priceRule &&
        allCourts.some((item) => String(item._id) === String(priceRule.court));

      if (!priceRule || !ownsCurrent) {
        req.flash("error", "Bảng giá không tồn tại");
        return res.redirect(req.get("Referrer"));
      }

      excludeId = priceRule._id;
    }
    if (court) {
      if (!mongoose.Types.ObjectId.isValid(court)) {
        req.flash("error", "Sân con không tồn tại");
        return res.redirect(req.get("Referrer"));
      }

      const isBelongToVenue = venueCourts.find(
        (item) => String(item._id) === String(court),
      );

      if (!isBelongToVenue) {
        req.flash("error", "Sân con không tồn tại");
        return res.redirect(req.get("Referrer"));
      }

      courtIds = [isBelongToVenue._id];
    } else if (isEdit) {
      req.flash("error", "Vui lòng chọn sân");
      return res.redirect(req.get("Referrer"));
    } else {
      if (!venueCourts.length) {
        req.flash("error", "Cơ sở chưa có sân");
        return res.redirect(req.get("Referrer"));
      }

      courtIds = venueCourts.map((item) => item._id);
    }

    if (!["all", "weekday", "weekend"].includes(dayType)) {
      req.flash("error", "Ngày áp dụng không hợp lệ");
      return res.redirect(req.get("Referrer"));
    }

    const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
    const timeStart = (req.body.timeStart || "").trim();
    const timeEnd = (req.body.timeEnd || "").trim();

    if (!HHMM.test(timeStart) || !HHMM.test(timeEnd)) {
      req.flash("error", "Giờ không đúng định dạng");
      return res.redirect(req.get("Referrer"));
    }

    if (timeStart >= timeEnd) {
      req.flash("error", "Giờ bắt đầu phải nhỏ hơn giờ kết thúc");
      return res.redirect(req.get("Referrer"));
    }

    const pricePerHour = Number(req.body.pricePerHour);
    if (!Number.isFinite(pricePerHour) || pricePerHour < 0) {
      req.flash("error", "Giá thuê không hợp lệ");
      return res.redirect(req.get("Referrer"));
    }

    const duplicated = await checkDuplicatedTime({
      courtIds,
      dayType,
      timeStart,
      timeEnd,
      excludeId,
    });
    if (duplicated) {
      req.flash("error", "Khung giờ này đã có bảng giá");
      return res.redirect(req.get("Referrer"));
    }
    next();
  };
}
module.exports.createPost = validatePriceRule();
module.exports.editPatch = validatePriceRule({ isEdit: true });