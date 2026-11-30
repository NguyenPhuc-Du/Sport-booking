const Booking = require("../../models/booking.model");
const facilityService = require("./facility.service");
const drinkService = require("./drink.service");
const voucherStock = require("./voucher-stock.service");
const slotService = require("./slot.service");
const reviewService = require("./review.service");
const paymentService = require("./payment.service");

const HOLD_MS = 15 * 60 * 1000;
const FILTERS = new Set([
  "all",
  "upcoming",
  "completed",
  "cancelled",
  "pending_payment",
]);

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function publicBooking(doc, review = null) {
  const b = doc.toObject ? doc.toObject() : doc;
  const expiresMs = b.expiresAt ? new Date(b.expiresAt).getTime() : 0;
  const canRetryPayment =
    b.status === "pending_payment" && expiresMs > Date.now();
  return {
    code: b.code,
    status: b.status,
    statusLabel: b.statusLabel,
    facilityId: String(b.facilityId),
    facilityName: b.facilityName,
    courtId: String(b.courtId),
    courtName: b.courtName,
    date: b.date,
    time: b.time,
    courtPrice: b.courtPrice,
    discount: b.discount,
    drinks: (b.drinks || []).map((item) => ({
      drinkId: String(item.drinkId),
      name: item.name,
      price: item.price,
      qty: item.qty,
    })),
    drinkTotal: b.drinkTotal || 0,
    amount: b.amount,
    voucherCode: b.voucherCode,
    paymentMethod: b.paymentMethod,
    bookedAt: b.bookedAt,
    expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : null,
    canRetryPayment,
    refundAmount: b.refundAmount || 0,
    refundPercent: b.refundPercent || 0,
    refundStatus: b.refundStatus || "none",
    review: review
      ? { id: review.id, rating: review.rating, text: review.text }
      : null,
  };
}

function hoursOf(body) {
  const hours = Number(body.hours || 1);
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
    throw httpError(400, "Số khung giờ không hợp lệ");
  }
  return hours;
}

async function resolveSelection(body) {
  const pair = await facilityService.getVenueAndCourt(
    body.facilityId,
    body.courtId,
  );
  if (!pair) throw httpError(404, "Không tìm thấy cơ sở hoặc sân");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || "")) {
    throw httpError(400, "Ngày không hợp lệ");
  }

  const hours = hoursOf(body);
  const startMin = toMinutes(body.time);
  const [allSlots, drinkSnap] = await Promise.all([
    slotService.buildSlots(pair.venue, pair.court._id, body.date),
    drinkService.snapshotDrinks(pair.venue._id, body.drinks),
  ]);
  const slotByTime = new Map(allSlots.map((s) => [s.time, s]));
  const slots = [];
  for (let i = 0; i < hours; i += 1) {
    const time = slotService.fromMinutes(startMin + i * 60);
    const slot = slotByTime.get(time);
    if (!slot)
      throw httpError(400, "Khung giờ không tồn tại hoặc chưa có bảng giá");
    if (!slot.available)
      throw httpError(409, "Một trong các khung giờ đã được đặt hoặc đã qua");
    slots.push(slot);
  }

  const courtPrice = slots.reduce((sum, slot) => sum + slot.price, 0);
  const { drinks, drinkTotal } = drinkSnap;
  const start = slots[0].time;
  const end = slotService.fromMinutes(startMin + hours * 60);
  const quote = await slotService.quotePrice({
    courtPrice,
    drinks,
    drinkTotal,
    date: body.date,
    timeStart: start,
    voucherCode: body.voucherCode,
    voucherCodes: body.voucherCodes,
    venueId: pair.venue._id,
    courtId: pair.court._id,
    userId: body.userId || null,
  });
  return {
    venue: pair.venue,
    court: pair.court,
    slots,
    quote: {
      ...quote,
      drinks,
      drinkTotal,
    },
    start,
    end,
  };
}

async function quote(body, userId = null) {
  const { venue, court, quote: price, start, end } = await resolveSelection({
    ...body,
    userId,
  });
  return {
    facilityId: String(venue._id),
    facilityName: venue.name,
    courtId: String(court._id),
    courtName: court.name,
    date: body.date,
    time: `${start} - ${end}`,
    ...price,
  };
}

async function create({ userId, body, ipAddr }) {
  if ((body.paymentMethod || "vnpay") !== "vnpay") {
    throw httpError(400, "Chỉ hỗ trợ thanh toán VNPay");
  }

  // Idempotency guard: prevent duplicate bookings on double-tap or network retry
  const rawKey = String(body.idempotencyKey || "").trim();
  const idempotencyKey = rawKey.length >= 8 && rawKey.length <= 128 ? rawKey : null;
  if (idempotencyKey) {
    const existing = await Booking.findOne({ userId, idempotencyKey });
    if (existing) {
      if (
        existing.status === "pending_payment" &&
        existing.expiresAt &&
        new Date(existing.expiresAt).getTime() > Date.now()
      ) {
        const { paymentUrl } = await paymentService.createAttempt({
          booking: existing,
          ipAddr,
        });
        return { booking: publicBooking(existing), paymentUrl };
      }
      if (existing.status === "upcoming" || existing.status === "completed") {
        return { booking: publicBooking(existing), paymentUrl: null };
      }
    }
  }

  const { venue, court, quote, start, end } = await resolveSelection({
    ...body,
    userId,
  });
  const code = `SPZ${Date.now()}`;

  // Atomically reserve drinks and vouchers before persisting booking
  await drinkService.decrementStock(quote.drinks);
  let reservedCodes = [];
  try {
    reservedCodes = await voucherStock.reserveVouchers(quote.voucherCodes, userId);
  } catch (error) {
    await drinkService.restoreStock(quote.drinks);
    throw error;
  }

  let booking;
  try {
    booking = await Booking.create({
      userId,
      code,
      status: "pending_payment",
      statusLabel: "CHỜ THANH TOÁN",
      facilityId: venue._id,
      facilityName: venue.name,
      courtId: court._id,
      courtName: court.name,
      date: body.date,
      timeStart: start,
      timeEnd: end,
      time: `${start} - ${end}`,
      courtPrice: quote.courtPrice,
      discount: quote.discount,
      drinks: quote.drinks,
      drinkTotal: quote.drinkTotal,
      amount: quote.amount,
      voucherCode: quote.voucherCode,
      voucherReserved: reservedCodes.length > 0,
      idempotencyKey,
      paymentMethod: "vnpay",
      expiresAt: new Date(Date.now() + HOLD_MS),
      bookedAt: new Intl.DateTimeFormat("vi-VN").format(new Date()),
    });
  } catch (error) {
    await drinkService.restoreStock(quote.drinks);
    await voucherStock.restoreCodes(reservedCodes, userId);
    if (error.code === 11000) {
      throw httpError(409, "Khung giờ vừa được người khác đặt");
    }
    throw error;
  }

  const { paymentUrl } = await paymentService.createAttempt({ booking, ipAddr });

  try {
    const dash = require("../owner/dashboard.service");
    await dash.invalidateByFacilityId(booking.facilityId);
  } catch (_) {}

  return { booking: publicBooking(booking), paymentUrl };
}

async function retryPayment({ userId, code, ipAddr }) {
  await slotService.expireStablePending();
  const booking = await Booking.findOne({ userId, code });
  if (!booking) throw httpError(404, "Không tìm thấy đơn đặt sân");
  if (booking.status !== "pending_payment") {
    throw httpError(400, "Đơn này không còn ở trạng thái chờ thanh toán");
  }
  if (!booking.expiresAt || new Date(booking.expiresAt).getTime() <= Date.now()) {
    throw httpError(400, "Đơn đã hết hạn giữ chỗ 15 phút, vui lòng đặt lại");
  }

  const { paymentUrl } = await paymentService.createAttempt({ booking, ipAddr });
  return { booking: publicBooking(booking), paymentUrl };
}

async function list(userId, filter = "all") {
  if (!FILTERS.has(filter)) throw httpError(400, "Bộ lọc không hợp lệ");

  await slotService.expireStablePending();
  await slotService.completePastBookings({ userId });
  const all = await Booking.find({
    userId,
    status: { $ne: "pending_payment" },
  })
    .sort({ createdAt: -1 })
    .lean();
  const counts = {
    all: all.length,
    pendingPayment: 0,
    upcoming: all.filter((b) => b.status === "upcoming").length,
    completed: all.filter((b) => b.status === "completed").length,
    cancelled: all.filter((b) => b.status === "cancelled").length,
  };
  const bookings =
    filter === "all" ? all : all.filter((b) => b.status === filter);
  const reviewMap = await reviewService.mapByBookingCodes(
    bookings.map((b) => b.code),
  );
  return {
    filter,
    counts,
    bookings: bookings.map((b) =>
      publicBooking(b, reviewMap.get(b.code) || null),
    ),
  };
}

async function cancel(userId, code, ipAddr = "127.0.0.1") {
  await slotService.expireStablePending();
  const previous = await Booking.findOneAndUpdate(
    { userId, code, status: { $in: ["upcoming", "pending_payment"] } },
    { $set: { status: "cancelled", statusLabel: "ĐÃ HỦY" } },
    { returnDocument: "before" },
  ).lean();
  if (!previous) throw httpError(400, "Không thể hủy đơn này");

  await drinkService.releaseDrinks(previous._id);
  const refund = await paymentService.processRefund({
    booking: previous,
    cancelledBy: "user",
    ipAddr,
  });

  try {
    const dash = require("../owner/dashboard.service");
    await dash.invalidateByFacilityId(previous.facilityId);
  } catch (_) {}

  const updated = {
    ...previous,
    status: "cancelled",
    statusLabel: "ĐÃ HỦY",
    refundAmount: refund.amount,
    refundPercent: refund.percent,
    refundStatus: refund.status,
  };
  return {
    booking: publicBooking(updated),
    refund,
  };
}

module.exports = { quote, create, retryPayment, list, cancel };
