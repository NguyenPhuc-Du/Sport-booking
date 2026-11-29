const mongoose = require("mongoose");
const Voucher = require("../../models/finance.model");
const Booking = require("../../models/booking.model");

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

async function restoreCodes(codes) {
  const unique = parseCodes(codes);
  if (!unique.length) return;
  await Voucher.updateMany(
    { code: { $in: unique }, used_count: { $gt: 0 } },
    { $inc: { used_count: -1 } },
  );
}

async function reserveVouchers(rawCodes) {
  const codes = parseCodes(rawCodes);
  const reserved = [];
  for (const code of codes) {
    const updated = await Voucher.findOneAndUpdate(
      {
        code,
        deleted: false,
        status: "active",
        $expr: { $lt: ["$used_count", "$quantity"] },
      },
      { $inc: { used_count: 1 } },
      { returnDocument: "after" },
    );
    if (!updated) {
      await restoreCodes(reserved);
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
  if (!booking || !booking.voucherCode) return;
  await restoreCodes(booking.voucherCode);
}

module.exports = {
  parseCodes,
  reserveVouchers,
  restoreCodes,
  releaseVouchers,
};
