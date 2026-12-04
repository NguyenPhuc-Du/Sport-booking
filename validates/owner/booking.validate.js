const mongoose = require("mongoose");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { courtRepository: Court } = require("../../repositories/facility.repository");
const { priceRuleRepository: PriceRule } = require("../../repositories/price-rule.repository");
const { userRepository: User } = require("../../repositories/user.repository");
const facilityService = require("../../services/owner/facility.service");
const bookingService = require("../../services/owner/booking.service");
const { nowInVietnam, expireStablePending, quotePrice } = require("../../services/app/slot.service");
const { assertVoucherScopes, pickBillVoucher } = require("../../services/owner/walkin-voucher.service");
const cache = require("../../helpers/memory-cache");
const systemConfig = require("../../config/system");
const { isValidIsoDate, formatIsoDate } = require("../../helpers/format");

const PRICE_TTL = 60 * 1000;
const ACTIVE = ["pending_payment", "upcoming", "completed"];
const CHECKIN_STATUS = ["pending_payment", "upcoming"];

function fail(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function need(ok, message) {
  if (!ok) throw fail(message);
}

function back(req, res) {
  const date = isValidIsoDate(req.body && req.body.date);
  const base = `${systemConfig.prefixOwner}/bookings`;
  return res.redirect(date ? `${base}?date=${date}` : base);
}

function reject(req, res, error, fallback) {
  req.flash("error", (error && error.message) || fallback || "Đặt sân thất bại");
  return back(req, res);
}

function clockText(value, fallback) {
  const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return fallback;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function venueWindow(venue) {
  return {
    openTime: clockText(venue && venue.open_time, "06:00"),
    closeTime: clockText(venue && venue.close_time, "22:00"),
  };
}

function minutes(hhmm) {
  const [hour, minute] = String(hhmm || "0:0").split(":").map(Number);
  return hour * 60 + minute;
}

function dayTypeOf(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? "weekend" : "weekday";
}

function quoteRange(rules, timeStart, timeEnd) {
  const start = minutes(timeStart);
  const end = minutes(timeEnd);
  if (!(end > start)) return null;
  let total = 0;
  for (let at = start; at < end; at += 60) {
    const rule = rules.find((item) => at >= minutes(item.timeStart) && at < minutes(item.timeEnd));
    if (!rule) return null;
    total += Number(rule.pricePerHour) || 0;
  }
  return total;
}

function loadRules(key, dayType, filter, fields) {
  return cache.remember(key, PRICE_TTL, () => PriceRule.find({
    ...filter,
    status: "active",
    dayType: { $in: [dayType, "all"] },
  }).select(fields).lean());
}

function readClock(value, kind) {
  const match = String(value || "").trim().match(/^(\d{2}):(\d{2})/);
  const clock = match ? `${match[1]}:${match[2]}` : "";
  if (kind === "start") {
    need(/^(0[6-9]|1\d|2[01]):00$/.test(clock), "Giờ bắt đầu không hợp lệ");
  } else {
    need(/^(0[7-9]|1\d|2[0-2]):00$/.test(clock), "Giờ kết thúc không hợp lệ");
  }
  return clock;
}

function readSlot(raw, limits) {
  const courtId = String((raw && (raw.court || raw.courtId)) || "").trim();
  need(mongoose.Types.ObjectId.isValid(courtId), "Vui lòng chọn sân");
  const timeStart = readClock(raw && raw.timeStart, "start");
  const timeEnd = readClock(raw && raw.timeEnd, "end");
  need(timeEnd > timeStart, "Giờ kết thúc phải sau giờ bắt đầu");
  if (timeStart < limits.startMin) {
    throw fail(`Khung ${timeStart} đã qua giờ. Chỉ được đặt từ ${limits.startMin} trở đi`);
  }
  return {
    courtId,
    timeStart,
    timeEnd,
    voucherCode: String((raw && raw.voucherCode) || "").trim().toUpperCase(),
  };
}

function readWalkIn(body) {
  const posted = String(body.date || "");
  const { date, dateMax } = bookingService.resolveDate(posted);
  if (posted !== date) {
    const iso = isValidIsoDate(posted);
    if (iso && posted > dateMax) throw fail("Chỉ được đặt trước trong vòng 1 tháng");
    if (iso && posted < date) throw fail("Không thể đặt sân trong quá khứ");
    throw fail("Ngày đặt không hợp lệ");
  }
  const limits = bookingService.walkInLimits(date);
  if (!limits.allowed) throw fail(limits.reason);

  let rawSlots = null;
  if (body.slots != null && String(body.slots).trim() !== "") {
    try {
      rawSlots = typeof body.slots === "string" ? JSON.parse(body.slots) : body.slots;
    } catch (error) {
      throw fail("Danh sách sân không hợp lệ");
    }
    need(Array.isArray(rawSlots) && rawSlots.length, "Vui lòng chọn ít nhất một sân");
  } else {
    rawSlots = [{ court: body.court, timeStart: body.timeStart, timeEnd: body.timeEnd }];
  }
  need(rawSlots.length <= 20, "Mỗi lần chỉ đặt tối đa 20 sân");
  const slots = rawSlots.map((slot) => readSlot(slot, limits));
  const seen = new Set();
  slots.forEach((slot) => {
    need(!seen.has(slot.courtId), "Mỗi sân chỉ đặt một khoảng giờ trong cùng một lần");
  });

  const customer = String(body.customer || "").trim();
  const phone = String(body.phone || "").replace(/\D/g, "");
  need(customer, "Vui lòng nhập tên khách");
  need(/^0\d{9}$/.test(phone), "Số điện thoại phải gồm 10 số và bắt đầu bằng 0");
  const slotCodes = slots.map((slot) => slot.voucherCode).filter(Boolean);
  const voucherCodes = slotCodes.length
    ? [...new Set(slotCodes)]
    : [...new Set(
      ["voucherCourt", "voucherOrder"]
        .map((field) => String(body[field] || "").trim().toUpperCase())
        .filter(Boolean),
    )];
  return {
    slots,
    date,
    customer,
    phone,
    paymentMethod: body.paymentMethod === "cash" ? "cash" : "vnpay",
    voucherCodes,
  };
}

async function prepareWalkIn(ownerId, body) {
  const input = readWalkIn(body);
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const ownedVenueIds = venues.map((venue) => venue._id);
  await assertVoucherScopes(
    input.voucherCodes,
    ["court", "order"],
    "Đặt sân tại quầy chỉ áp dụng voucher tiền sân hoặc hoá đơn",
  );

  const user = await User.findOne({ phone: input.phone }).select("_id").lean();
  const dayType = dayTypeOf(input.date);
  await expireStablePending();

  const uniqueCourtIds = [...new Set(input.slots.map((slot) => String(slot.courtId)))];
  const [courts, rulesPerCourt] = await Promise.all([
    Court.find({
      _id: { $in: uniqueCourtIds },
      venue_id: { $in: ownedVenueIds },
      deleted: { $ne: true },
      status: "active",
    }).lean(),
    Promise.all(
      uniqueCourtIds.map((courtId) =>
        loadRules(
          `price:${courtId}:${dayType}`,
          dayType,
          { court: courtId },
          "timeStart timeEnd pricePerHour",
        ),
      ),
    ),
  ]);
  const courtMap = new Map(courts.map((c) => [String(c._id), c]));
  const rulesMap = new Map(uniqueCourtIds.map((id, idx) => [id, rulesPerCourt[idx]]));
  const venueMap = new Map(venues.map((v) => [String(v._id), v]));

  const overlapClauses = [];
  const prepared = [];
  for (const slot of input.slots) {
    const court = courtMap.get(String(slot.courtId));
    need(court, "Sân không tồn tại hoặc đang bảo trì");

    const courtPrice = quoteRange(rulesMap.get(String(court._id)), slot.timeStart, slot.timeEnd);
    need(courtPrice != null, `Sân ${court.name} chưa có bảng giá cho khung giờ đã chọn`);

    const venue = venueMap.get(String(court.venue_id));
    const window = venueWindow(venue);
    need(
      slot.timeStart >= window.openTime && slot.timeEnd <= window.closeTime,
      `Sân ${court.name} chỉ đặt trong giờ mở cửa ${window.openTime}–${window.closeTime}`,
    );

    overlapClauses.push(
      {
        courtId: court._id,
        date: input.date,
        timeStart: { $lt: slot.timeEnd },
        timeEnd: { $gt: slot.timeStart },
      },
      {
        items: {
          $elemMatch: {
            courtId: court._id,
            date: input.date,
            timeStart: { $lt: slot.timeEnd },
            timeEnd: { $gt: slot.timeStart },
          },
        },
      },
    );
    prepared.push({ slot, court, venue, courtPrice });
  }

  if (overlapClauses.length) {
    const overlap = await Booking.findOne({
      status: { $in: ACTIVE },
      $or: overlapClauses,
    }).select("courtName").lean();
    need(!overlap, `Sân ${overlap?.courtName || ""} đã có người đặt trong khung giờ này`.trim());
  }

  const contexts = prepared.map((item) => ({
    venueId: item.court.venue_id,
    courtId: item.court._id,
    date: input.date,
    timeStart: item.slot.timeStart,
    amount: item.courtPrice,
  }));
  const total = prepared.reduce((sum, item) => sum + item.courtPrice, 0);
  const picked = await pickBillVoucher(input.voucherCodes, contexts);
  let discount = 0;
  let voucherCode = "";
  let voucherCodes = [];
  if (picked) {
    const quote = await quotePrice({
      courtPrice: total,
      drinks: [],
      drinkTotal: 0,
      date: input.date,
      timeStart: picked.match.timeStart,
      venueId: picked.match.venueId,
      venueIds: [...new Set(contexts.map((row) => row.venueId).filter(Boolean))],
      courtId: picked.match.courtId,
      courtIds: contexts.map((row) => row.courtId),
      slotHints: contexts.map((row) => ({
        date: row.date,
        timeStart: row.timeStart,
        courtId: row.courtId,
        courtPrice: row.amount,
      })),
      userId: user ? user._id : null,
      voucherCodes: picked.codes || [picked.voucher.code],
    });
    discount = Number(quote.discount) || 0;
    voucherCode = quote.voucherCode || (picked.codes || []).join(",") || picked.voucher.code;
    voucherCodes = quote.voucherCodes || picked.codes || [picked.voucher.code];
  }

  return {
    date: input.date,
    customer: input.customer,
    phone: input.phone,
    paymentMethod: input.paymentMethod,
    prepared,
    discount,
    voucherCode,
    voucherCodes,
    userId: user ? user._id : null,
  };
}

async function ownedBooking(ownerId, code, statuses) {
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  return Booking.findOne({
    code,
    facilityId: { $in: venues.map((venue) => venue._id) },
    status: { $in: statuses },
  }).select("date timeStart status").lean();
}

module.exports.create = async (req, res, next) => {
  try {
    req.walkIn = await prepareWalkIn(res.locals.user.id, req.body);
    next();
  } catch (error) {
    return reject(req, res, error, "Đặt sân thất bại");
  }
};

module.exports.checkIn = async (req, res, next) => {
  try {
    const code = String(req.body.code || "").trim();
    if (!code) return reject(req, res, fail("Không check-in được đơn này"));

    const booking = await ownedBooking(res.locals.user.id, code, CHECKIN_STATUS);
    if (!booking) return reject(req, res, fail("Không check-in được đơn này"));

    const now = nowInVietnam();
    const startTime = String(booking.timeStart || "00:00").slice(0, 5);
    if (booking.date > now.date || (booking.date === now.date && startTime > now.time)) {
      return reject(
        req,
        res,
        fail(`Chưa tới thời gian của lịch đặt (${startTime} ngày ${formatIsoDate(booking.date)}), chưa thể Check-in`),
      );
    }

    req.body.code = code;
    next();
  } catch (error) {
    return reject(req, res, error, "Check-in thất bại");
  }
};

module.exports.cancel = async (req, res, next) => {
  try {
    const code = String(req.body.code || "").trim();
    if (!code) return reject(req, res, fail("Không thể hủy đơn đặt sân này"));

    const booking = await ownedBooking(res.locals.user.id, code, ACTIVE);
    if (!booking) return reject(req, res, fail("Không thể hủy đơn đặt sân này"));

    req.body.code = code;
    next();
  } catch (error) {
    return reject(req, res, error, "Hủy đơn thất bại");
  }
};
