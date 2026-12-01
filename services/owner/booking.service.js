const mongoose = require("mongoose");
const Booking = require("../../models/booking.model");
const Court = require("../../models/court.model");
const PriceRule = require("../../models/price-rule.model");
const User = require("../../models/user.model");
const facilityService = require("./facility.service");
const { nowInVietnam, expireStablePending, quotePrice } = require("../app/slot.service");
const {
  advanceDateMax, listUsableVouchers, assertVoucherScopes,
  pickBillVoucher, consumeVoucherUses, releaseVoucherUses,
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
const ACTIVE = ["pending_payment", "upcoming", "completed"];
const STATUS_LABEL = {
  pending_payment: "Chờ thanh toán",
  upcoming: "Đã đặt lịch",
  completed: "Đã check-in",
  cancelled: "Đã hủy",
};
const LIST_FIELDS = "code billCode guestName guestPhone facilityName courtName timeStart timeEnd date amount status userId courtPrice discount drinkTotal voucherCode drinks items createdAt";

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

function bookingLinesForDate(booking, date) {
  if (Array.isArray(booking.items) && booking.items.length) {
    return booking.items
      .filter((item) => !date || item.date === date)
      .map((item) => ({
        courtId: item.courtId,
        courtName: item.courtName || booking.courtName || "",
        facilityName: item.facilityName || booking.facilityName || "",
        timeStart: item.timeStart,
        timeEnd: item.timeEnd,
        date: item.date || booking.date,
      }));
  }
  if (date && booking.date !== date) return [];
  return [
    {
      courtId: booking.courtId,
      courtName: booking.courtName || "",
      facilityName: booking.facilityName || "",
      timeStart: booking.timeStart,
      timeEnd: booking.timeEnd,
      date: booking.date,
    },
  ];
}

async function getTimelineRows(ownerId, date) {
  await expireStablePending();
  const venues = await venuesOf(ownerId);
  const courts = await courtsOf(venues);
  const courtIdSet = new Set(courts.map((court) => String(court._id)));
  const venueIdList = venueIds(venues);
  const bookings = await Booking.find({
    date,
    status: { $in: ACTIVE },
    $or: [
      { facilityId: { $in: venueIdList }, courtId: { $in: courts.map((c) => c._id) } },
      { "items.facilityId": { $in: venueIdList }, "items.date": date },
    ],
  }).populate("userId", "fullName phone")
    .select("courtId courtName facilityName timeStart timeEnd date code billCode userId guestName guestPhone amount status items")
    .lean();

  const slotsByCourt = {};
  const groups = new Map();
  let tongTien = 0;
  for (const booking of bookings) {
    const key = booking.billCode || booking.code;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(booking);
    tongTien += Number(booking.amount) || 0;
  }
  for (const booking of bookings) {
    const customer = customerOf(booking);
    const group = groups.get(booking.billCode || booking.code) || [booking];
    const billTotal = group.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const lines = bookingLinesForDate(booking, date).filter((line) =>
      courtIdSet.has(String(line.courtId)),
    );
    const billCount = Math.max(lines.length, group.length);
    const courtLabel =
      lines.length > 1
        ? lines.map((line) => line.courtName).filter(Boolean).join(" · ")
        : lines[0]?.courtName || booking.courtName || "";
    const timeLabel =
      lines.length > 1
        ? lines
            .map((line) => `${line.courtName || "Sân"}: ${line.timeStart} - ${line.timeEnd}`)
            .join(" | ")
        : `${booking.timeStart} - ${booking.timeEnd} (${booking.date})`;
    const tail = String(booking.billCode || booking.code || "").slice(-4);
    for (const line of lines) {
      const slot = {
        name: customer.name || "Đã có người đặt",
        id: booking.code,
        billCode: booking.billCode || booking.code,
        billCount,
        billAmount: formatMoney(billTotal),
        shortId: tail ? `#${tail}` : "",
        phone: customer.phone,
        court: courtLabel,
        time: timeLabel,
        date: line.date || booking.date,
        start: line.timeStart,
        amount: formatMoney(booking.amount),
        status: booking.status,
      };
      const key = String(line.courtId);
      slotsByCourt[key] = slotsByCourt[key] || {};
      for (const hour of hoursCovered(line.timeStart, line.timeEnd)) {
        if (!slotsByCourt[key][hour]) slotsByCourt[key][hour] = slot;
      }
    }
  }

  const windows = new Map(venues.map((venue) => [String(venue._id), venueWindow(venue)]));
  const rows = courts.map((court) => {
    const window = windows.get(String(court.venue_id)) || venueWindow(null);
    return {
      id: String(court._id),
      venueId: String(court.venue_id || ""),
      name: court.name,
      venue: court.venueName,
      openTime: window.openTime,
      closeTime: window.closeTime,
      status: court.status === "active" ? "open" : "maintenance",
      slots: slotsByCourt[String(court._id)] || {},
    };
  });
  const hasCourt = new Set(courts.map((court) => String(court.venue_id)));
  for (const venue of venues) {
    if (hasCourt.has(String(venue._id))) continue;
    const window = windows.get(String(venue._id)) || venueWindow(venue);
    rows.push({
      name: venue.name,
      venue: "",
      status: "empty",
      slots: {},
      openTime: window.openTime,
      closeTime: window.closeTime,
    });
  }
  rows.sort((a, b) => String(a.venue || a.name).localeCompare(String(b.venue || b.name), "vi")
    || String(a.name).localeCompare(String(b.name), "vi"));
  return { rows, thongKe: { soDon: groups.size, tongTien } };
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
    const or = [{ code: regex }, { billCode: regex }, { guestName: regex }, { courtName: regex }, { facilityName: regex }];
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
  const lines = bookingLinesForDate(booking);
  const multi = lines.length > 1;
  const time = multi
    ? lines.map((line) => `${line.courtName || "Sân"}: ${line.timeStart} - ${line.timeEnd}`).join(" · ")
    : `${booking.timeStart} - ${booking.timeEnd}`;
  const date = multi
    ? [...new Set(lines.map((line) => labelDate(line.date)))].join(" · ")
    : labelDate(booking.date);
  const court = multi
    ? lines.map((line) => line.courtName).filter(Boolean).join(" · ")
    : booking.courtName || "";
  const venue = multi
    ? [...new Set(lines.map((line) => line.facilityName).filter(Boolean))].join(" · ")
    : booking.facilityName || "";
  const courtPrice = Number(booking.courtPrice || 0);
  const drinkTotal = Number(booking.drinkTotal || 0);
  const discount = Number(booking.discount || 0);
  const subtotal = courtPrice + drinkTotal;
  return {
    code: booking.code,
    billCode: booking.billCode || booking.code,
    name: customer.name,
    phone: customer.phone,
    venue,
    court,
    date,
    time,
    timeLabel: `${time} (${date})`,
    itemCount: lines.length,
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

function toBill(rows) {
  const headDoc = rows[0];
  const head = toRow(headDoc);
  const mergedItems =
    rows.length === 1 && Array.isArray(headDoc.items) && headDoc.items.length > 1
      ? headDoc.items
      : null;

  const lines = mergedItems
    ? mergedItems
        .slice()
        .sort(
          (a, b) =>
            String(a.date || "").localeCompare(String(b.date || "")) ||
            String(a.timeStart || "").localeCompare(String(b.timeStart || "")) ||
            String(a.courtName || "").localeCompare(String(b.courtName || ""), "vi"),
        )
        .map((item) => ({
          code: headDoc.code,
          court: item.courtName || "",
          venue: item.facilityName || "",
          date: labelDate(item.date || headDoc.date),
          time: `${item.timeStart || ""} - ${item.timeEnd || ""}`.trim(),
          courtPrice: formatMoney(item.courtPrice || 0),
          status: headDoc.status,
          statusLabel: STATUS_LABEL[headDoc.status] || headDoc.status,
        }))
    : rows
        .slice()
        .sort(
          (a, b) =>
            String(a.date).localeCompare(String(b.date)) ||
            String(a.timeStart).localeCompare(String(b.timeStart)) ||
            String(a.courtName || "").localeCompare(String(b.courtName || ""), "vi"),
        )
        .map((row) => {
          const item = toRow(row);
          return {
            code: item.code,
            court: item.court,
            venue: item.venue,
            date: item.date,
            time: item.time,
            courtPrice: item.courtPrice,
            status: item.status,
            statusLabel: item.statusLabel,
          };
        });

  const courtPrice = rows.reduce((sum, row) => sum + (Number(row.courtPrice) || 0), 0);
  const drinkTotal = rows.reduce((sum, row) => sum + (Number(row.drinkTotal) || 0), 0);
  const discount = rows.reduce((sum, row) => sum + (Number(row.discount) || 0), 0);
  const amount = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const venues = [...new Set(lines.map((line) => line.venue).filter(Boolean))];
  const statuses = [...new Set(lines.map((line) => line.status))];
  const status = statuses.length === 1 ? statuses[0] : "mixed";
  const dates = [...new Set(lines.map((line) => line.date))];
  const voucher = rows.map((row) => row.voucherCode).find(Boolean) || "";
  return {
    code: rows.find((row) => row.billCode)?.billCode || head.code,
    pdfCode: head.code,
    name: head.name,
    phone: head.phone,
    venue: venues.join(", "),
    court: lines.length > 1 ? `${lines.length} sân` : head.court,
    date: dates.length === 1 ? dates[0] : `${dates[0]} – ${dates[dates.length - 1]}`,
    time: lines.length > 1 ? `${lines.length} khung giờ` : head.time,
    lines,
    lineCount: lines.length,
    courtPrice: formatMoney(courtPrice),
    drinkTotal: drinkTotal ? formatMoney(drinkTotal) : "",
    discount: formatMoney(discount),
    voucherCode: voucher,
    amount: formatMoney(amount),
    amountNumber: amount,
    status,
    statusLabel: status === "mixed" ? "Nhiều trạng thái" : (STATUS_LABEL[status] || status),
    sortAt: Math.max(...rows.map((row) => new Date(row.createdAt || 0).getTime())),
    sortDate: rows.map((row) => row.date || "").sort().pop() || "",
  };
}

function sortBills(bills, query) {
  const dir = query.dir === "asc" ? 1 : -1;
  const key = String(query.sort || "");
  const value = (bill) => {
    if (key === "amount") return bill.amountNumber;
    if (key === "guestName") return bill.name || "";
    if (key === "code") return bill.code || "";
    if (key === "date") return bill.sortDate || "";
    return bill.sortAt || 0;
  };
  return bills.sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (left < right) return -1 * dir;
    if (left > right) return 1 * dir;
    return String(b.code).localeCompare(String(a.code));
  });
}

async function listAllBookings(ownerId, query = {}) {
  const { venues, find, filter } = await listFilter(ownerId, query);
  const amount = find.amount;
  const scoped = { ...find };
  delete scoped.amount;
  const matched = await Booking.find(scoped).select("code billCode").lean();
  const billCodes = [...new Set(matched.map((doc) => doc.billCode).filter(Boolean))];
  const loneCodes = matched.filter((doc) => !doc.billCode).map((doc) => doc.code);
  const or = [];
  if (billCodes.length) or.push({ billCode: { $in: billCodes } });
  if (loneCodes.length) or.push({ code: { $in: loneCodes } });
  const docs = or.length
    ? await Booking.find({
      facilityId: { $in: objectIds(venueIds(venues)) },
      $or: or,
    }).populate("userId", "fullName phone").select(LIST_FIELDS).lean()
    : [];
  const groups = new Map();
  docs.forEach((doc) => {
    const key = doc.billCode || doc.code;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(doc);
  });
  let bills = sortBills([...groups.values()].map(toBill), query);
  if (amount) {
    bills = bills.filter((bill) => (
      (amount.$gte == null || bill.amountNumber >= amount.$gte)
      && (amount.$lte == null || bill.amountNumber <= amount.$lte)
    ));
  }
  const tongTien = bills.reduce((sum, bill) => sum + bill.amountNumber, 0);
  const pagination = paginationHelper({ limitPage: 8 }, query, bills.length);
  return {
    bookings: bills.slice(pagination.skipPage, pagination.skipPage + pagination.limitPage),
    venues: venues.map((venue) => ({ _id: venue._id, name: venue.name })),
    filter,
    pagination,
    total: bills.length,
    tongTien,
    soDon: bills.length,
  };
}

async function listBookingsForExport(ownerId, query = {}) {
  const { find } = await listFilter(ownerId, query);
  return (await loadRows(find, null, query)).map(toRow);
}

async function findBill(ownerId, code) {
  const booking = await findOwnedByCode(ownerId, code);
  if (!booking) return [];
  if (!booking.billCode) return [booking];
  const rows = await Booking.find({
    billCode: booking.billCode,
    facilityId: { $in: objectIds(venueIds(await venuesOf(ownerId))) },
    status: { $ne: "cancelled" },
  }).populate("userId", "fullName phone").sort({ facilityName: 1, courtName: 1, timeStart: 1 }).lean();
  return rows.length ? rows : [booking];
}

async function findOwnedByCode(ownerId, code) {
  const codeText = String(code || "").trim();
  if (!codeText) return null;
  const ownedVenues = objectIds(venueIds(await venuesOf(ownerId)));
  const booking = await Booking.findOne({
    code: codeText,
    $or: [
      { facilityId: { $in: ownedVenues } },
      { "items.facilityId": { $in: ownedVenues } },
    ],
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
  return { courtId, timeStart, timeEnd, voucherCode: String((raw && raw.voucherCode) || "").trim().toUpperCase() };
}

function readWalkIn(body) {
  const posted = String(body.date || "");
  const { date, dateMax } = resolveDate(posted);
  if (posted !== date) {
    const iso = isoDate(posted);
    if (iso && posted > dateMax) throw fail("Chỉ được đặt trước trong vòng 1 tháng");
    if (iso && posted < date) throw fail("Không thể đặt sân trong quá khứ");
    throw fail("Ngày đặt không hợp lệ");
  }
  const limits = walkInLimits(date);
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
    seen.add(slot.courtId);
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
    slots, date, customer, phone,
    paymentMethod: body.paymentMethod === "cash" ? "cash" : "vnpay",
    voucherCodes,
    perSlotVouchers: slotCodes.length > 0,
  };
}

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

async function createWalkIn(ownerId, body) {
  const input = readWalkIn(body);
  const venues = await venuesOf(ownerId);
  const ownedVenueIds = venueIds(venues);
  await assertVoucherScopes(
    input.voucherCodes,
    ["court", "order"],
    "Đặt sân tại quầy chỉ áp dụng voucher tiền sân hoặc hoá đơn",
  );

  const user = await User.findOne({ phone: input.phone }).select("_id").lean();
  const dayType = dayTypeOf(input.date);
  await expireStablePending();

  const prepared = [];
  for (const slot of input.slots) {
    const court = await Court.findOne({
      _id: slot.courtId,
      venue_id: { $in: ownedVenueIds },
      deleted: { $ne: true },
      status: "active",
    }).lean();
    need(court, "Sân không tồn tại hoặc đang bảo trì");

    const courtPrice = quoteRange(
      await loadRules(`price:${court._id}:${dayType}`, dayType, { court: court._id }, "timeStart timeEnd pricePerHour"),
      slot.timeStart,
      slot.timeEnd,
    );
    need(courtPrice != null, `Sân ${court.name} chưa có bảng giá cho khung giờ đã chọn`);

    const overlap = await Booking.findOne({
      status: { $in: ACTIVE },
      $or: [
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
      ],
    }).select("_id").lean();
    need(!overlap, `Sân ${court.name} đã có người đặt trong khung giờ này`);

    const venue = venues.find((item) => String(item._id) === String(court.venue_id));
    const window = venueWindow(venue);
    need(
      slot.timeStart >= window.openTime && slot.timeEnd <= window.closeTime,
      `Sân ${court.name} chỉ đặt trong giờ mở cửa ${window.openTime}–${window.closeTime}`,
    );
    prepared.push({ slot, court, venue, courtPrice });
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
  const shares = splitDiscount(prepared.map((item) => item.courtPrice), discount);
  const billCode = prepared.length > 1 ? `SPB${Date.now()}` : "";

  const created = [];
  const consumed = [];
  const voucherVenueIds = [
    ...new Set(prepared.map((item) => String(item.court.venue_id || "")).filter(Boolean)),
  ];
  try {
    if (voucherCodes.length) {
      consumed.push(
        ...await consumeVoucherUses(
          voucherCodes,
          user ? user._id : null,
          voucherVenueIds,
        ),
      );
    }
    for (let index = 0; index < prepared.length; index += 1) {
      const item = prepared[index];
      const booking = await Booking.create({
        ...(user ? { userId: user._id } : {}),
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
      await Booking.deleteMany({ _id: { $in: created.map((booking) => booking._id) } });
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
  try {
    require("./dashboard.service").invalidateOwnerDashboard(ownerId);
  } catch (_) { }
  return created;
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
  findBill,
  listCourtPrices,
  listWalkInVouchers,
  createWalkIn,
  checkIn,
  cancel,
};
