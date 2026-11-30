const mongoose = require("mongoose");
const Booking = require("../../models/booking.model");
const Court = require("../../models/court.model");
const PriceRule = require("../../models/price-rule.model");
const User = require("../../models/user.model");
const facilityService = require("./facility.service");
const { nowInVietnam, expireStablePending, quotePrice } = require("../app/slot.service");
const {
  advanceDateMax, listUsableVouchers, assertVoucherScopes, consumeVoucherUses, releaseVoucherUses,
} = require("./walkin-voucher.service");
const cache = require("../../helpers/memory-cache");
const ledger = require("../admin/ledger.service");
const paginationHelper = require("../../helpers/pagination");
const {
  isValidIsoDate: isoDate,
  formatIsoDate: labelDate,
  formatMoney,
} = require("../../helpers/format");
const {
  escapeRegex,
  objectIds,
  applyRange,
  applyAmountRange,
  applyVenue,
  sumAmount,
} = require("../../helpers/query-filter");
const { mergeAdvanced, pickSort, advFilterFields } = require("../../helpers/owner-advanced-filter");

const BOOKING_ADV_TYPES = {
  code: "chu",
  guestName: "chu",
  guestPhone: "chu",
  courtName: "chu",
  facilityName: "chu",
  amount: "so",
  date: "ngay",
  createdAt: "ngay",
};

const BOOKING_SORT = {
  code: "code",
  guestName: "guestName",
  amount: "amount",
  date: "date",
  createdAt: "createdAt",
};

const PRICE_TTL = 60 * 1000;
const DATE_MIN = "2026-10-20";
const HOURS = Array.from({ length: 16 }, (_, index) => String(index + 6).padStart(2, "0"));
const ACTIVE = ["pending_payment", "upcoming", "completed"];
const STATUS_LABEL = {
  pending_payment: "Chờ thanh toán",
  upcoming: "Đã đặt lịch",
  completed: "Đã check-in",
  cancelled: "Đã hủy",
};
const LIST_FIELDS = "code guestName guestPhone facilityName courtName timeStart timeEnd date amount status userId courtPrice discount drinkTotal voucherCode drinks";

function fail(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}
function need(ok, message) {
  if (!ok) throw fail(message);
}
function customerOf(booking) {
  const user = booking.userId && typeof booking.userId === "object" ? booking.userId : {};
  const raw = booking.guestPhone || user.phone || "";
  const digits = String(raw).replace(/\D/g, "");
  return {
    name: booking.guestName || user.fullName || "",
    phone: digits.length === 10 ? `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}` : String(raw),
  };
}
function venuesOf(ownerId) {
  return facilityService.getAllVenueByOwnerId(ownerId);
}
function venueIds(venues) {
  return venues.map((venue) => venue._id);
}
async function courtsOf(venues) {
  const names = new Map(venues.map((venue) => [String(venue._id), venue.name]));
  const courts = await facilityService.getCourtsByVenueIds(venueIds(venues));
  return courts
    .map((court) => ({ ...court, venueName: names.get(String(court.venue_id)) || "" }))
    .sort((a, b) => String(a.venueName).localeCompare(String(b.venueName), "vi")
      || String(a.name || "").localeCompare(String(b.name || ""), "vi"));
}

function resolveDate(queryDate) {
  const today = nowInVietnam().date;
  const horizon = advanceDateMax(today);
  const dateMax = horizon < DATE_MIN ? DATE_MIN : horizon;
  let date = isoDate(queryDate) || (today < DATE_MIN ? DATE_MIN : today);
  if (date < DATE_MIN) date = DATE_MIN;
  if (date > dateMax) date = dateMax;
  return { date, dateMin: DATE_MIN, dateMax };
}

function walkInLimits(date) {
  const now = nowInVietnam();
  const blocked = { allowed: false, startMin: "06:00", endMin: "07:00" };
  if (date < now.date) return { ...blocked, reason: "Không thể đặt sân trong quá khứ" };
  if (date > advanceDateMax(now.date)) return { ...blocked, reason: "Chỉ được đặt trước trong vòng 1 tháng" };
  if (date > now.date) return { allowed: true, startMin: "06:00", endMin: "07:00", reason: "" };
  const [hourText, minuteText] = String(now.time || "00:00").split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const startHour = !Number.isInteger(hour) || !Number.isInteger(minute) || hour < 6 ? 6 : hour + 1;
  if (startHour > 21) return { ...blocked, reason: "Đã hết khung giờ có thể đặt trong hôm nay" };
  return {
    allowed: true,
    startMin: `${String(startHour).padStart(2, "0")}:00`,
    endMin: `${String(startHour + 1).padStart(2, "0")}:00`,
    reason: "",
  };
}

function hoursCovered(timeStart, timeEnd) {
  const start = Number(String(timeStart || "").slice(0, 2));
  const end = Number(String(timeEnd || "").slice(0, 2));
  if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) {
    const hour = String(timeStart || "").slice(0, 2);
    return HOURS.includes(hour) ? [hour] : [];
  }
  return HOURS.filter((hour) => Number(hour) >= start && Number(hour) < end);
}

async function getTimelineRows(ownerId, date) {
  await expireStablePending();
  const venues = await venuesOf(ownerId);
  const courts = await courtsOf(venues);
  const bookings = await Booking.find({
    facilityId: { $in: venueIds(venues) },
    courtId: { $in: courts.map((court) => court._id) },
    date,
    status: { $in: ACTIVE },
  }).populate("userId", "fullName phone")
    .select("courtId courtName timeStart timeEnd date code userId guestName guestPhone amount status")
    .lean();

  const slotsByCourt = {};
  const seen = new Set();
  let tongTien = 0;
  for (const booking of bookings) {
    if (!seen.has(booking.code)) {
      seen.add(booking.code);
      tongTien += Number(booking.amount) || 0;
    }
    const customer = customerOf(booking);
    const tail = String(booking.code || "").slice(-4);
    const slot = {
      name: customer.name || "Đã có người đặt",
      id: booking.code,
      shortId: tail ? `#${tail}` : "",
      phone: customer.phone,
      court: booking.courtName || "",
      time: `${booking.timeStart} - ${booking.timeEnd} (${booking.date})`,
      date: booking.date,
      start: booking.timeStart,
      amount: formatMoney(booking.amount),
      status: booking.status,
    };
    const key = String(booking.courtId);
    slotsByCourt[key] = slotsByCourt[key] || {};
    for (const hour of hoursCovered(booking.timeStart, booking.timeEnd)) {
      if (!slotsByCourt[key][hour]) slotsByCourt[key][hour] = slot;
    }
  }

  const rows = courts.map((court) => ({
    id: String(court._id),
    venueId: String(court.venue_id || ""),
    name: court.name,
    venue: court.venueName,
    status: court.status === "active" ? "open" : "maintenance",
    slots: slotsByCourt[String(court._id)] || {},
  }));
  const hasCourt = new Set(courts.map((court) => String(court.venue_id)));
  for (const venue of venues) {
    if (!hasCourt.has(String(venue._id))) rows.push({ name: venue.name, venue: "", status: "empty", slots: {} });
  }
  rows.sort((a, b) => String(a.venue || a.name).localeCompare(String(b.venue || b.name), "vi")
    || String(a.name).localeCompare(String(b.name), "vi"));
  return { rows, thongKe: { soDon: seen.size, tongTien } };
}

async function listFilter(ownerId, query) {
  const venues = await venuesOf(ownerId);
  const find = {};
  const filter = {
    keyword: String(query.keyword || "").trim().slice(0, 80),
    venueId: applyVenue(find, "facilityId", venueIds(venues), query.venueId),
    status: "",
    dateFrom: "",
    dateTo: "",
  };
  const status = String(query.status || "");
  if (Object.prototype.hasOwnProperty.call(STATUS_LABEL, status)) {
    find.status = status;
    filter.status = status;
  }
  let dateFrom = isoDate(query.dateFrom);
  let dateTo = isoDate(query.dateTo);
  if (dateFrom && dateTo && dateFrom > dateTo) [dateFrom, dateTo] = [dateTo, dateFrom];
  applyRange(find, "date", dateFrom, dateTo);
  filter.dateFrom = dateFrom;
  filter.dateTo = dateTo;
  Object.assign(filter, applyAmountRange(find, query));
  if (filter.keyword) {
    const regex = new RegExp(escapeRegex(filter.keyword), "i");
    const digits = filter.keyword.replace(/\D/g, "");
    const phone = digits ? new RegExp(escapeRegex(digits)) : null;
    const or = [{ code: regex }, { guestName: regex }, { courtName: regex }, { facilityName: regex }];
    if (phone) or.push({ guestPhone: phone });
    const users = await User.find({ $or: phone ? [{ fullName: regex }, { phone }] : [{ fullName: regex }] })
      .select("_id").limit(50).lean();
    if (users.length) or.push({ userId: { $in: users.map((user) => user._id) } });
    find.$or = or;
  }
  const scopedFind = mergeAdvanced(find, query, BOOKING_ADV_TYPES);
  Object.assign(filter, advFilterFields(query));
  return { venues, find: scopedFind, filter };
}

function toRow(booking) {
  const customer = customerOf(booking);
  const time = `${booking.timeStart} - ${booking.timeEnd}`;
  const date = labelDate(booking.date);
  const courtPrice = Number(booking.courtPrice || 0);
  const drinkTotal = Number(booking.drinkTotal || 0);
  const discount = Number(booking.discount || 0);
  const subtotal = courtPrice + drinkTotal;
  return {
    code: booking.code,
    name: customer.name,
    phone: customer.phone,
    venue: booking.facilityName || "",
    court: booking.courtName || "",
    date,
    time,
    timeLabel: `${time} (${date})`,
    courtPrice: formatMoney(courtPrice),
    drinkTotal: drinkTotal ? formatMoney(drinkTotal) : "",
    discount: formatMoney(discount),
    subtotal: formatMoney(subtotal),
    voucherCode: booking.voucherCode || "",
    amount: formatMoney(booking.amount),
    amountNumber: Number(booking.amount) || 0,
    status: booking.status,
    statusLabel: STATUS_LABEL[booking.status] || booking.status,
  };
}

function loadRows(find, pagination, query = {}) {
  const sort = pickSort(query, BOOKING_SORT, { date: -1, timeStart: -1, courtName: 1 });
  let q = Booking.find(find).populate("userId", "fullName phone").select(LIST_FIELDS).sort(sort);
  if (pagination) q = q.skip(pagination.skipPage).limit(pagination.limitPage);
  return q.lean();
}

async function listAllBookings(ownerId, query = {}) {
  const { venues, find, filter } = await listFilter(ownerId, query);
  const tong = await sumAmount(Booking, find, "soDon");
  const pagination = paginationHelper({ limitPage: 8 }, query, tong.soDon);
  const docs = tong.soDon ? await loadRows(find, pagination, query) : [];
  return {
    bookings: docs.map(toRow),
    venues: venues.map((venue) => ({ _id: venue._id, name: venue.name })),
    filter,
    pagination,
    total: tong.soDon,
    tongTien: tong.tongTien,
    soDon: tong.soDon,
  };
}

async function listBookingsForExport(ownerId, query = {}) {
  const { find } = await listFilter(ownerId, query);
  return (await loadRows(find, null, query)).map(toRow);
}

async function findOwnedByCode(ownerId, code) {
  const codeText = String(code || "").trim();
  if (!codeText) return null;
  const booking = await Booking.findOne({
    code: codeText,
    facilityId: { $in: objectIds(venueIds(await venuesOf(ownerId))) },
  }).populate("userId", "fullName phone").lean();
  if (!booking) return null;
  const customer = customerOf(booking);
  booking.customerName = customer.name;
  booking.customerPhone = customer.phone;
  return booking;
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

async function listCourtPrices(ownerId, date) {
  const courts = await courtsOf(await venuesOf(ownerId));
  const courtIds = courts.filter((court) => court.status === "active").map((court) => court._id);
  const dayType = dayTypeOf(date);
  const rules = await loadRules(
    `price:owner:${ownerId}:${date}`,
    dayType,
    { court: { $in: courtIds } },
    "court timeStart timeEnd pricePerHour",
  );
  return rules.map((rule) => ({
    courtId: String(rule.court),
    timeStart: rule.timeStart,
    timeEnd: rule.timeEnd,
    pricePerHour: rule.pricePerHour,
  }));
}

function listWalkInVouchers(ownerId) {
  return venuesOf(ownerId).then((venues) => listUsableVouchers(venueIds(venues)));
}

function readWalkIn(body) {
  const courtId = String(body.court || "").trim();
  need(mongoose.Types.ObjectId.isValid(courtId), "Vui lòng chọn sân");
  const posted = String(body.date || "");
  const { date, dateMax } = resolveDate(posted);
  if (posted !== date) {
    const iso = isoDate(posted);
    if (iso && posted > dateMax) throw fail("Chỉ được đặt trước trong vòng 1 tháng");
    if (iso && posted < date) throw fail("Không thể đặt sân trong quá khứ");
    throw fail("Ngày đặt không hợp lệ");
  }
  const startMatch = String(body.timeStart || "").trim().match(/^(\d{2}):(\d{2})/);
  const endMatch = String(body.timeEnd || "").trim().match(/^(\d{2}):(\d{2})/);
  const timeStart = startMatch ? `${startMatch[1]}:${startMatch[2]}` : "";
  const timeEnd = endMatch ? `${endMatch[1]}:${endMatch[2]}` : "";
  need(/^(0[6-9]|1\d|2[01]):00$/.test(timeStart), "Giờ bắt đầu không hợp lệ");
  need(/^(0[7-9]|1\d|2[0-2]):00$/.test(timeEnd) && timeEnd > timeStart, "Giờ kết thúc phải sau giờ bắt đầu");
  const limits = walkInLimits(date);
  if (!limits.allowed) throw fail(limits.reason);
  if (timeStart < limits.startMin) {
    throw fail(`Khung ${timeStart} đã qua giờ. Chỉ được đặt từ ${limits.startMin} trở đi`);
  }
  const customer = String(body.customer || "").trim();
  const phone = String(body.phone || "").replace(/\D/g, "");
  need(customer, "Vui lòng nhập tên khách");
  need(/^0\d{9}$/.test(phone), "Số điện thoại phải gồm 10 số và bắt đầu bằng 0");
  return {
    courtId, date, timeStart, timeEnd, customer, phone,
    paymentMethod: body.paymentMethod === "cash" ? "cash" : "vnpay",
    voucherCodes: [...new Set(
      ["voucherCourt", "voucherOrder"].map((field) => String(body[field] || "").trim().toUpperCase()).filter(Boolean),
    )],
  };
}

async function createWalkIn(ownerId, body) {
  const input = readWalkIn(body);
  const venues = await venuesOf(ownerId);
  const court = await Court.findOne({
    _id: input.courtId,
    venue_id: { $in: venueIds(venues) },
    deleted: { $ne: true },
    status: "active",
  }).lean();
  need(court, "Sân không tồn tại hoặc đang bảo trì");

  const dayType = dayTypeOf(input.date);
  const courtPrice = quoteRange(
    await loadRules(`price:${court._id}:${dayType}`, dayType, { court: court._id }, "timeStart timeEnd pricePerHour"),
    input.timeStart,
    input.timeEnd,
  );
  need(courtPrice != null, "Khung giờ chưa có bảng giá");
  await assertVoucherScopes(input.voucherCodes, ["court", "order", "account"], "Đặt sân tại quầy chỉ áp dụng voucher tiền sân, hoá đơn hoặc tài khoản");
  const quote = await quotePrice({
    courtPrice, drinks: [], drinkTotal: 0, date: input.date, timeStart: input.timeStart,
    venueId: court.venue_id, voucherCodes: input.voucherCodes,
  });

  await expireStablePending();
  const overlap = await Booking.findOne({
    courtId: court._id,
    date: input.date,
    status: { $in: ACTIVE },
    timeStart: { $lt: input.timeEnd },
    timeEnd: { $gt: input.timeStart },
  }).select("_id").lean();
  need(!overlap, "Khung giờ này đã có người đặt");

  const user = await User.findOne({ phone: input.phone }).select("_id").lean();
  const venue = venues.find((item) => String(item._id) === String(court.venue_id));
  const consumed = await consumeVoucherUses(quote.voucherCodes);
  try {
    const booking = await Booking.create({
      ...(user ? { userId: user._id } : {}),
      guestName: input.customer,
      guestPhone: input.phone,
      code: `SPZ${Date.now()}`,
      status: "upcoming",
      statusLabel: "SẮP DIỄN RA",
      facilityId: court.venue_id,
      facilityName: venue ? venue.name : "",
      courtId: court._id,
      courtName: court.name,
      date: input.date,
      timeStart: input.timeStart,
      timeEnd: input.timeEnd,
      time: `${input.timeStart} - ${input.timeEnd}`,
      courtPrice,
      discount: quote.discount,
      amount: quote.amount,
      voucherCode: quote.voucherCode || "",
      paymentMethod: input.paymentMethod,
      paidAt: new Date(),
      bookedAt: new Intl.DateTimeFormat("vi-VN").format(new Date()),
    });
    try {
      await ledger.recordPaidBooking(booking);
    } catch (error) {
      console.error(error);
    }
    try {
      require("./dashboard.service").invalidateOwnerDashboard(ownerId);
    } catch (_) { }
    return booking;
  } catch (error) {
    await releaseVoucherUses(consumed);
    if (error.code === 11000) throw fail("Khung giờ này đã có người đặt");
    throw error;
  }
}

async function checkIn(ownerId, code) {
  const ids = venueIds(await venuesOf(ownerId));
  const booking = await Booking.findOne({
    code,
    facilityId: { $in: ids },
    status: { $in: ["pending_payment", "upcoming"] },
  }).lean();
  if (!booking) return { matchedCount: 0, modifiedCount: 0 };

  const now = nowInVietnam();
  const startTime = String(booking.timeStart || "00:00").slice(0, 5);
  if (
    booking.date > now.date ||
    (booking.date === now.date && startTime > now.time)
  ) {
    throw fail(
      `Chưa tới thời gian của lịch đặt (${startTime} ngày ${labelDate(booking.date)}), chưa thể Check-in`,
    );
  }

  const result = await Booking.updateOne(
    { _id: booking._id, status: { $in: ["pending_payment", "upcoming"] } },
    { $set: { status: "completed", statusLabel: "HOÀN THÀNH" } },
  );
  if (result.modifiedCount > 0) {
    try {
      require("./dashboard.service").invalidateOwnerDashboard(ownerId);
      require("../admin/admin-cache").clearCache();
    } catch (_) { }
  }
  return result;
}

async function cancel(ownerId, code) {
  const ids = venueIds(await venuesOf(ownerId));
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
      await releaseVoucherUses(
        String(booking.voucherCode)
          .split(",")
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean),
      );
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
  try {
    require("./dashboard.service").invalidateOwnerDashboard(ownerId);
  } catch (_) { }
  return { matchedCount: 1, modifiedCount: 1 };
}

module.exports = {
  HOURS,
  STATUS_LABEL,
  resolveDate,
  walkInLimits,
  getTimelineRows,
  listAllBookings,
  listBookingsForExport,
  findOwnedByCode,
  listCourtPrices,
  listWalkInVouchers,
  createWalkIn,
  checkIn,
  cancel,
};
