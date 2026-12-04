const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const {
  consumeVoucherUses,
  releaseVoucherUses,
} = require("./walkin-voucher.service");
const ledger = require("../admin/ledger.service");
const {
  ACTIVE,
  fail,
  ownedVenueIds,
  invalidateCaches,
} = require("./booking-shared");

function bookingCode(index) {
  return `SPZ${Date.now()}${String(index).padStart(2, "0")}`;
}

function splitDiscount(prices, discount) {
  let left = Math.min(
    Math.max(Number(discount) || 0, 0),
    prices.reduce((sum, price) => sum + price, 0),
  );
  return prices.map((price) => {
    const share = Math.min(price, left);
    left -= share;
    return { discount: share, amount: price - share };
  });
}

async function createWalkIn(ownerId, input) {
  const prepared = input.prepared || [];
  const shares = splitDiscount(
    prepared.map((item) => item.courtPrice),
    input.discount,
  );
  const billCode = prepared.length > 1 ? `SPB${Date.now()}` : "";
  const voucherCode = input.voucherCode || "";
  const voucherCodes = input.voucherCodes || [];

  const created = [];
  const consumed = [];
  const voucherVenueIds = [
    ...new Set(
      prepared.map((item) => String(item.court.venue_id || "")).filter(Boolean),
    ),
  ];
  try {
    if (voucherCodes.length) {
      consumed.push(
        ...(await consumeVoucherUses(
          voucherCodes,
          input.userId || null,
          voucherVenueIds,
        )),
      );
    }
    for (let index = 0; index < prepared.length; index += 1) {
      const item = prepared[index];
      const booking = await Booking.create({
        ...(input.userId ? { userId: input.userId } : {}),
        guestName: input.customer,
        guestPhone: input.phone,
        code: bookingCode(index),
        billCode,
        status: "upcoming",
        statusLabel: "SẮP DIỄN RA",
        facilityId: item.court.venue_id,
        facilityName: item.venue ? item.venue.name : "",
        courtId: item.court._id,
        courtName: item.court.name,
        date: input.date,
        timeStart: item.slot.timeStart,
        timeEnd: item.slot.timeEnd,
        time: `${item.slot.timeStart} - ${item.slot.timeEnd}`,
        courtPrice: item.courtPrice,
        discount: shares[index].discount,
        amount: shares[index].amount,
        voucherCode,
        paymentMethod: input.paymentMethod,
        paidAt: new Date(),
        bookedAt: new Intl.DateTimeFormat("vi-VN").format(new Date()),
      });
      created.push(booking);
    }
  } catch (error) {
    await releaseVoucherUses(consumed, voucherVenueIds);
    if (created.length) {
      await Booking.deleteMany({
        _id: { $in: created.map((booking) => booking._id) },
      });
    }
    if (error.code === 11000) throw fail("Khung giờ này đã có người đặt");
    throw error;
  }

  for (const booking of created) {
    try {
      await ledger.recordPaidBooking(booking);
    } catch (error) {
      console.error(error);
    }
  }
  invalidateCaches(ownerId);
  return created;
}

async function checkIn(ownerId, code) {
  const ids = await ownedVenueIds(ownerId);
  const booking = await Booking.findOne({
    code,
    facilityId: { $in: ids },
    status: { $in: ["pending_payment", "upcoming"] },
  })
    .select("_id")
    .lean();
  if (!booking) return { matchedCount: 0, modifiedCount: 0 };

  const result = await Booking.updateOne(
    { _id: booking._id, status: { $in: ["pending_payment", "upcoming"] } },
    { $set: { status: "completed", statusLabel: "HOÀN THÀNH" } },
  );
  if (result.modifiedCount > 0) invalidateCaches(ownerId, true);
  return result;
}

async function cancel(ownerId, code) {
  const ids = await ownedVenueIds(ownerId);
  const booking = await Booking.findOneAndUpdate(
    { code, facilityId: { $in: ids }, status: { $in: ACTIVE } },
    { $set: { status: "cancelled", statusLabel: "ĐÃ HỦY" } },
    { returnDocument: "before" },
  );
  if (!booking) return { matchedCount: 0 };

  try {
    const drinkService = require("../app/drink.service");
    await drinkService.releaseDrinks(booking._id);
  } catch (error) {
    console.error(error);
  }
  try {
    if (!booking.voucherReserved && booking.voucherCode) {
      const stillUsing = booking.billCode
        ? await Booking.countDocuments({
            billCode: booking.billCode,
            _id: { $ne: booking._id },
            status: { $in: ACTIVE },
            voucherCode: booking.voucherCode,
          })
        : 0;
      if (!stillUsing) {
        await releaseVoucherUses(
          String(booking.voucherCode)
            .split(",")
            .map((c) => c.trim().toUpperCase())
            .filter(Boolean),
          [booking.facilityId],
        );
      }
    }
    const paymentService = require("../app/payment.service");
    await paymentService.processRefund({
      booking,
      cancelledBy: "owner",
      reason: "Hoàn 100% — cơ sở hủy đơn",
    });
  } catch (error) {
    console.error(error);
  }
  invalidateCaches(ownerId);
  return { matchedCount: 1, modifiedCount: 1 };
}

module.exports = {
  createWalkIn,
  checkIn,
  cancel,
};
