const mongoose = require("mongoose");
const { voucherRepository: Voucher } = require("../../repositories/finance.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function parseCodes(input) {
  if (!input) return [];
  const list = Array.isArray(input) ? input : String(input).split(",");
  return [
    ...new Set(
      list
        .map((code) => String(code || "").trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

function normalizeVenueIds(venueIds) {
  return [
    ...new Set(
      (Array.isArray(venueIds) ? venueIds : venueIds ? [venueIds] : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  ];
}

function withVenueScope(filter, venueIds) {
  const ids = normalizeVenueIds(venueIds);
  if (!ids.length) return filter;
  return {
    ...filter,
    $or: [{ venue_ids: { $in: ids } }, { venue_id: { $in: ids } }],
  };
}

async function restoreCodes(codes, userId = null, venueIds = null) {
  const unique = parseCodes(codes);
  if (!unique.length) return;
  await Voucher.updateMany(
    withVenueScope({ code: { $in: unique }, used_count: { $gt: 0 } }, venueIds),
    { $inc: { used_count: -1 } },
  );
  if (userId) {
    await Voucher.updateMany(
      withVenueScope({ code: { $in: unique }, apply_scope: "account" }, venueIds),
      { $pull: { redeemed_user_ids: userId } },
    );
  }
}

async function reserveVouchers(rawCodes, userId = null, venueIds = null) {
  const codes = parseCodes(rawCodes);
  const reserved = [];
  for (const code of codes) {
    const now = new Date();
    const current = await Voucher.findOne(
      withVenueScope(
        {
          code,
          deleted: false,
          status: { $ne: "inactive" },
          start_date: { $lte: now },
          end_date: { $gte: now },
        },
        venueIds,
      ),
    ).lean();
    if (!current) {
      await restoreCodes(reserved, userId, venueIds);
      throw httpError(409, `Mã giảm giá ${code} không hợp lệ`);
    }
    if (current.apply_scope === "account") {
      if (!userId) {
        await restoreCodes(reserved, userId, venueIds);
        throw httpError(400, `Mã ${code} dành cho tài khoản — vui lòng đăng nhập`);
      }
      const redeemed = (current.redeemed_user_ids || []).map(String);
      if (redeemed.includes(String(userId))) {
        await restoreCodes(reserved, userId, venueIds);
        throw httpError(400, `Bạn đã sử dụng mã ${code} rồi`);
      }
    }

    const filter = withVenueScope(
      {
        code,
        deleted: false,
        status: { $ne: "inactive" },
        start_date: { $lte: now },
        end_date: { $gte: now },
        $expr: { $lt: ["$used_count", "$quantity"] },
      },
      venueIds,
    );
    const update = { $inc: { used_count: 1 } };
    if (current.apply_scope === "account" && userId) {
      filter.redeemed_user_ids = { $ne: userId };
      update.$addToSet = { redeemed_user_ids: userId };
    }

    const updated = await Voucher.findOneAndUpdate(filter, update, {
      returnDocument: "after",
    });
    if (!updated) {
      await restoreCodes(reserved, userId, venueIds);
      throw httpError(409, `Mã giảm giá ${code} vừa hết lượt sử dụng`);
    }
    reserved.push(code);
  }
  return reserved;
}

async function releaseVouchers(bookingId) {
  if (!bookingId || !mongoose.Types.ObjectId.isValid(bookingId)) return;
  const booking = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      voucherReserved: true,
      voucherReleased: { $ne: true },
    },
    { $set: { voucherReleased: true } },
    { returnDocument: "before" },
  );
  if (!booking) return;
  const codes = Array.isArray(booking.voucherCodes) && booking.voucherCodes.length
    ? booking.voucherCodes
    : booking.voucherCode;
  if (!codes) return;
  const venueIds = [
    booking.facilityId,
    ...((booking.items || []).map((item) => item.facilityId)),
  ];
  await restoreCodes(codes, booking.userId || null, venueIds);
}

module.exports = {
  parseCodes,
  reserveVouchers,
  restoreCodes,
  releaseVouchers,
};
