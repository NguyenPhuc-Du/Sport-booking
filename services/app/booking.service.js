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

function mapDrinkLines(list) {
  return (list || []).map((item) => ({
    drinkId: String(item.drinkId),
    name: item.name,
    price: item.price,
    qty: item.qty,
  }));
}

function mapVoucherDiscounts(list) {
  return (list || []).map((v) => ({
    code: v.code,
    applyScope: v.applyScope,
    discount: Number(v.discount) || 0,
  }));
}

function publicBooking(doc, review = null) {
  const b = doc.toObject ? doc.toObject() : doc;
  const expiresMs = b.expiresAt ? new Date(b.expiresAt).getTime() : 0;
  const canRetryPayment =
    b.status === "pending_payment" && expiresMs > Date.now();
  const items = Array.isArray(b.items)
    ? b.items.map((item) => ({
        facilityId: String(item.facilityId),
        facilityName: item.facilityName,
        courtId: String(item.courtId),
        courtName: item.courtName,
        date: item.date,
        time: item.time,
        timeStart: item.timeStart,
        timeEnd: item.timeEnd,
        hours: item.hours || 1,
        courtPrice: item.courtPrice || 0,
        discount: item.discount || 0,
        drinks: mapDrinkLines(item.drinks),
        drinkTotal: item.drinkTotal || 0,
        voucherCodes: item.voucherCodes || [],
        voucherDiscounts: mapVoucherDiscounts(item.voucherDiscounts),
      }))
    : [];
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
    subtotal: b.subtotal != null ? b.subtotal : b.courtPrice + (b.drinkTotal || 0),
    drinks: mapDrinkLines(b.drinks),
    drinkTotal: b.drinkTotal || 0,
    amount: b.amount,
    voucherCode: b.voucherCode,
    voucherCodes: b.voucherCodes || (b.voucherCode ? String(b.voucherCode).split(",").filter(Boolean) : []),
    voucherDiscounts: mapVoucherDiscounts(b.voucherDiscounts),
    items,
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

function normalizeVoucherList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(",");
  return [
    ...new Set(
      list
        .map((c) => String(c || "").trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

/**
 * Backward compatible: no items → wrap flat body as 1 item.
 * Multi: voucherCodes cấp đơn (gộp toàn bộ sân) — 1 mã/loại;
 * được stack sân (+ đồ uống) + tài khoản; hoá đơn đứng một mình.
 */
function normalizeItems(body) {
  if (Array.isArray(body.items) && body.items.length) {
    if (body.items.length > 20) {
      throw httpError(400, "Tối đa 20 sân trong một đơn");
    }
    return {
      items: body.items,
      voucherCodes: normalizeVoucherList(body.voucherCodes || body.voucherCode),
      multi: true,
    };
  }
  return {
    items: [
      {
        facilityId: body.facilityId,
        courtId: body.courtId,
        date: body.date,
        time: body.time,
        hours: body.hours,
        drinks: body.drinks,
        voucherCode: body.voucherCode,
        voucherCodes: body.voucherCodes,
      },
    ],
    voucherCodes: normalizeVoucherList(body.voucherCodes || body.voucherCode),
    multi: false,
  };
}

async function resolveItemCore(item) {
  const pair = await facilityService.getVenueAndCourt(
    item.facilityId,
    item.courtId,
  );
  if (!pair) throw httpError(404, "Không tìm thấy cơ sở hoặc sân");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date || "")) {
    throw httpError(400, "Ngày không hợp lệ");
  }
  if (!item.time || !/^\d{2}:\d{2}$/.test(String(item.time).slice(0, 5))) {
    throw httpError(400, "Khung giờ không hợp lệ");
  }

  const hours = hoursOf(item);
  const startMin = toMinutes(String(item.time).slice(0, 5));
  const [allSlots, drinkSnap] = await Promise.all([
    slotService.buildSlots(pair.venue, pair.court._id, item.date),
    drinkService.snapshotDrinks(pair.venue._id, item.drinks),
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
  return {
    venue: pair.venue,
    court: pair.court,
    slots,
    drinks,
    drinkTotal,
    courtPrice,
    start,
    end,
    hours,
    date: item.date,
  };
}

async function resolveMultiQuote(body, userId = null) {
  const { items: rawItems, voucherCodes, multi } = normalizeItems(body);

  const seenSlots = new Set();
  const resolved = [];
  for (const raw of rawItems) {
    const core = await resolveItemCore({
      ...raw,
      drinks: multi ? raw.drinks : raw.drinks,
    });
    for (let i = 0; i < core.hours; i += 1) {
      const t = slotService.fromMinutes(toMinutes(core.start) + i * 60);
      const key = `${core.court._id}|${core.date}|${t}`;
      if (seenSlots.has(key)) {
        throw httpError(400, "Không thể đặt trùng khung giờ cùng sân trong một đơn");
      }
      seenSlots.add(key);
    }
    resolved.push(core);
  }

  const first = resolved[0];
  const courtPrice = resolved.reduce((s, r) => s + r.courtPrice, 0);
  const drinkTotal = resolved.reduce((s, r) => s + r.drinkTotal, 0);
  const allDrinks = resolved.flatMap((r) => r.drinks);
  const subtotal = courtPrice + drinkTotal;
  const venueIds = [...new Set(resolved.map((r) => r.venue._id))];
  const courtIds = resolved.map((r) => r.court._id);
  const slotHints = resolved.map((r) => ({
    date: r.date,
    timeStart: r.start,
    courtId: r.court._id,
    courtPrice: r.courtPrice,
  }));

  const codes = multi
    ? voucherCodes
    : normalizeVoucherList(
        rawItems[0].voucherCodes || rawItems[0].voucherCode || body.voucherCodes || body.voucherCode,
      );

  const price = await slotService.quotePrice({
    courtPrice,
    drinks: allDrinks,
    drinkTotal,
    date: first.date,
    timeStart: first.start,
    voucherCodes: codes,
    venueId: first.venue._id,
    venueIds,
    courtId: first.court._id,
    courtIds,
    slotHints,
    userId,
  });

  const items = resolved.map((r) => ({
    facilityId: r.venue._id,
    facilityName: r.venue.name,
    courtId: r.court._id,
    courtName: r.court.name,
    date: r.date,
    timeStart: r.start,
    timeEnd: r.end,
    time: `${r.start} - ${r.end}`,
    hours: r.hours,
    courtPrice: r.courtPrice,
    discount: 0,
    drinks: r.drinks,
    drinkTotal: r.drinkTotal,
    voucherCodes: [],
    voucherDiscounts: [],
  }));

  return {
    multi,
    first,
    items,
    allDrinks,
    quote: {
      courtPrice,
      drinkTotal,
      drinks: allDrinks,
      discount: price.discount,
      subtotal: price.subtotal != null ? price.subtotal : subtotal,
      amount: price.amount,
      voucherCode: price.voucherCode,
      voucherCodes: price.voucherCodes || [],
      voucherDiscounts: price.voucherDiscounts || [],
      items: items.map((item) => ({
        facilityId: String(item.facilityId),
        facilityName: item.facilityName,
        courtId: String(item.courtId),
        courtName: item.courtName,
        date: item.date,
        time: item.time,
        hours: item.hours,
        courtPrice: item.courtPrice,
        discount: item.discount,
        drinks: mapDrinkLines(item.drinks),
        drinkTotal: item.drinkTotal,
        voucherCodes: item.voucherCodes,
        voucherDiscounts: mapVoucherDiscounts(item.voucherDiscounts),
      })),
    },
  };
}

async function quote(body, userId = null) {
  const { first, quote: price } = await resolveMultiQuote(body, userId);
  return {
    facilityId: String(first.venue._id),
    facilityName: first.venue.name,
    courtId: String(first.court._id),
    courtName: first.court.name,
    date: first.date,
    time: `${first.start} - ${first.end}`,
    ...price,
  };
}

async function create({ userId, body, ipAddr }) {
  const method = body.paymentMethod || "vnpay";
  if (method !== "vnpay" && method !== "voucher") {
    throw httpError(400, "Chỉ hỗ trợ thanh toán VNPay");
  }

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

  const { first, items, allDrinks, quote: price } = await resolveMultiQuote(
    { ...body, userId },
    userId,
  );
  const code = `SPZ${Date.now()}`;

  await drinkService.decrementStock(allDrinks);
  let reservedCodes = [];
  const reserveVenueIds = [
    ...new Set(
      [first.venue._id, ...items.map((item) => item.facilityId)].map(String).filter(Boolean),
    ),
  ];
  try {
    reservedCodes = await voucherStock.reserveVouchers(
      price.voucherCodes,
      userId,
      reserveVenueIds,
    );
  } catch (error) {
    await drinkService.restoreStock(allDrinks);
    throw error;
  }

  const isFree = Number(price.amount) <= 0;
  let booking;
  try {
    booking = await Booking.create({
      userId,
      code,
      status: isFree ? "upcoming" : "pending_payment",
      statusLabel: isFree ? "SẮP DIỄN RA" : "CHỜ THANH TOÁN",
      facilityId: first.venue._id,
      facilityName: first.venue.name,
      courtId: first.court._id,
      courtName: first.court.name,
      date: first.date,
      timeStart: first.start,
      timeEnd: first.end,
      time: `${first.start} - ${first.end}`,
      courtPrice: price.courtPrice,
      discount: price.discount,
      subtotal: price.subtotal,
      drinks: allDrinks,
      drinkTotal: price.drinkTotal,
      amount: price.amount,
      voucherCode: price.voucherCode,
      voucherCodes: price.voucherCodes,
      voucherDiscounts: price.voucherDiscounts,
      items,
      voucherReserved: reservedCodes.length > 0,
      idempotencyKey,
      paymentMethod: isFree ? "voucher" : "vnpay",
      expiresAt: isFree ? null : new Date(Date.now() + HOLD_MS),
      paidAt: isFree ? new Date() : null,
      bookedAt: new Intl.DateTimeFormat("vi-VN").format(new Date()),
    });
  } catch (error) {
    await drinkService.restoreStock(allDrinks);
    await voucherStock.restoreCodes(reservedCodes, userId, reserveVenueIds);
    if (error.code === 11000) {
      throw httpError(409, "Khung giờ vừa được người khác đặt");
    }
    throw error;
  }

  // Đơn 0đ (voucher 100%): xác nhận luôn, không qua VNPay — tránh fail ngân hàng mà vẫn giữ voucher
  if (isFree) {
    try {
      await paymentService.recordFreeBooking(booking);
    } catch (error) {
      console.error("recordFreeBooking error:", error);
    }
    await invalidateBookingFacilities(items);
    return { booking: publicBooking(booking), paymentUrl: null };
  }

  let paymentUrl;
  try {
    ({ paymentUrl } = await paymentService.createAttempt({ booking, ipAddr }));
  } catch (error) {
    await Booking.updateOne(
      { _id: booking._id, status: "pending_payment" },
      {
        $set: {
          status: "cancelled",
          statusLabel: "THANH TOÁN THẤT BẠI",
          cancelledAt: new Date(),
          cancelledBy: "system",
          cancelReason: "Không tạo được link thanh toán",
        },
      },
    );
    await drinkService.releaseDrinks(booking._id);
    await voucherStock.releaseVouchers(booking._id);
    throw error;
  }

  await invalidateBookingFacilities(items);
  return { booking: publicBooking(booking), paymentUrl };
}

async function invalidateBookingFacilities(items) {
  try {
    const dash = require("../owner/dashboard.service");
    const facilityIds = [
      ...new Set((items || []).map((i) => String(i.facilityId))),
    ];
    await Promise.all(
      facilityIds.map((id) => dash.invalidateByFacilityId(id).catch(() => {})),
    );
  } catch (_) {}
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
  // Chỉ hoàn voucher khi chưa thanh toán thành công (đang giữ chỗ)
  if (previous.status === "pending_payment") {
    await voucherStock.releaseVouchers(previous._id);
  }
  const refund = await paymentService.processRefund({
    booking: previous,
    cancelledBy: "user",
    ipAddr,
  });

  try {
    const dash = require("../owner/dashboard.service");
    const facilityIds = new Set([String(previous.facilityId)]);
    (previous.items || []).forEach((i) => facilityIds.add(String(i.facilityId)));
    await Promise.all(
      [...facilityIds].map((id) => dash.invalidateByFacilityId(id).catch(() => {})),
    );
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
