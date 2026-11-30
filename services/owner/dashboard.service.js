const mongoose = require("mongoose");
const Booking = require("../../models/booking.model");
const Sale = require("../../models/sale.model");
const User = require("../../models/user.model");
const Venue = require("../../models/facilities.model");
const facilityService = require("./facility.service");
const paginationHelper = require("../../helpers/pagination");
const cache = require("../../helpers/memory-cache");
const { nowInVietnam } = require("../app/slot.service");
const { formatMoney, toVietnamIsoDate: vietnamDateKey } = require("../../helpers/format");
const { asObjectIds, facilityMatch, escapeRegex } = require("../../helpers/query-filter");

const DASH_TTL = 75 * 1000;

const BOOKING_DASH_FIELDS =
  "code status paymentMethod guestName guestPhone facilityName courtName courtId facilityId date timeStart timeEnd courtPrice discount drinkTotal voucherCode drinks amount paidAt createdAt userId";

function invalidateOwnerDashboard(ownerId) {
  if (!ownerId) return;
  cache.forget(`owner:dash:${ownerId}`);
  cache.forget(`owner:report:${ownerId}`);
}

async function invalidateByFacilityId(facilityId) {
  if (!facilityId) return;
  const venue = await Venue.findById(facilityId).select("owner_id").lean();
  if (venue?.owner_id) invalidateOwnerDashboard(venue.owner_id);
}

const ACTIVE_STATUSES = ["pending_payment", "upcoming", "completed", "confirmed"];
const PAID_STATUSES = ["upcoming", "completed", "confirmed"];
const HOURS = ["06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21"];
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const STATUS_VIEW = {
  upcoming: { status: "approved", statusLabel: "Đã duyệt" },
  pending_payment: { status: "pending", statusLabel: "Chờ thanh toán" },
  completed: { status: "done", statusLabel: "Hoàn thành" },
  cancelled: { status: "cancelled", statusLabel: "Đã hủy" },
  confirmed: { status: "approved", statusLabel: "Đã duyệt" },
};
const LIST_STATUSES = ["pending_payment", "upcoming", "completed", "cancelled"];
function addDays(dateStr, days) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}
function padDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function eachDate(from, to) {
  const dates = [];
  let current = from;
  while (current <= to) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}
function weekdayLabel(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}
function customerName(booking) {
  const user = booking.userId || {};
  const guest = String(booking.guestName || "").trim();
  const fullName = String(user.fullName || "").trim();
  const isStaff = user.role === "OWNER" || user.role === "ADMIN";
  if (isStaff) return guest || fullName || "Khách";
  return fullName || guest || "Khách";
}
function customerPhone(booking) {
  const user = booking.userId || {};
  return String(booking.guestPhone || user.phone || "").trim();
}
function mapBookingRow(booking) {
  const view = STATUS_VIEW[booking.status] || STATUS_VIEW.pending_payment;
  const drinks = (booking.drinks || []).map((line) => ({
    name: line.name || "",
    price: Number(line.price || 0),
    qty: Number(line.qty || 0),
    lineTotal: Number(line.price || 0) * Number(line.qty || 0),
  }));
  return {
    code: booking.code,
    pay: String(booking.paymentMethod || "vnpay").toUpperCase(),
    paymentMethod: booking.paymentMethod || "vnpay",
    customer: customerName(booking),
    phone: customerPhone(booking),
    venue: booking.facilityName || "Cơ sở",
    court: booking.courtName || "Sân",
    time: formatBookingTime(booking),
    date: booking.date || "",
    timeStart: booking.timeStart || "",
    timeEnd: booking.timeEnd || "",
    slot: `${booking.timeStart || ""}-${booking.timeEnd || ""}`,
    courtPrice: formatMoney(Number(booking.courtPrice || 0)),
    courtPriceNumber: Number(booking.courtPrice || 0),
    discount: formatMoney(Number(booking.discount || 0)),
    discountNumber: Number(booking.discount || 0),
    drinkTotal: Number(booking.drinkTotal || 0) ? formatMoney(Number(booking.drinkTotal || 0)) : "",
    drinkTotalNumber: Number(booking.drinkTotal || 0),
    subtotal: formatMoney(Number(booking.courtPrice || 0) + Number(booking.drinkTotal || 0)),
    voucherCode: booking.voucherCode || "",
    drinks,
    amount: formatMoney(booking.amount),
    paidAt: booking.paidAt || null,
    createdAt: booking.createdAt || null,
    status: view.status,
    statusLabel: view.statusLabel,
  };
}
function formatBookingTime(booking) {
  const [, month, day] = String(booking.date || "").split("-");
  return `${day}/${month} · ${booking.timeStart || ""}-${booking.timeEnd || ""}`;
}
function hourOf(value) {
  return Number(String(value || "00:00").slice(0, 2));
}
function bookingHours(booking) {
  const start = hourOf(booking.timeStart);
  const end = hourOf(booking.timeEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return end - start;
}
function bookingHourList(booking) {
  const start = hourOf(booking.timeStart);
  const count = bookingHours(booking);
  return Array.from({ length: count }, (_, index) => start + index);
}
function isPaid(booking) {
  return PAID_STATUSES.includes(booking.status);
}
function sumPaid(bookings) {
  return bookings.filter(isPaid).reduce((total, booking) => total + Number(booking.amount || 0), 0);
}
function sumSales(sales) {
  return (sales || []).reduce((total, sale) => total + Number(sale.amount || 0), 0);
}
function changeNote(current, previous, suffix) {
  if (previous === 0 && current === 0) {
    return { note: "Chưa có dữ liệu kỳ trước", noteClass: "note-orange" };
  }
  if (previous === 0) {
    return { note: `Kỳ trước chưa có dữ liệu${suffix}`, noteClass: "note-green" };
  }
  const percent = ((current - previous) / previous) * 100;
  const sign = percent >= 0 ? "+" : "";
  return {
    note: `${sign}${percent.toFixed(1)}% so với kỳ trước`,
    noteClass: percent >= 0 ? "note-green" : "note-orange",
  };
}
//--------------------------------
//box thống kê (day month quarter)
function resolveRange(rangeKey) {
  const today = nowInVietnam().date;
  const [year, month] = today.split("-").map(Number);
  const range = ["7d", "month", "quarter", "year"].includes(rangeKey) ? rangeKey : "7d";

  if (range === "month") {
    return {
      range,
      from: addDays(today, -29),
      to: today,
      label: "30 ngày gần nhất",
      statLabel: "THÁNG",
      chartSub: "Đơn vị: triệu đồng · từng ngày trong 30 ngày gần nhất",
    };
  }

  if (range === "quarter") {
    const startMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const endMonth = startMonth + 2;
    const quarter = Math.floor((month - 1) / 3) + 1;
    return {
      range,
      from: padDate(year, startMonth, 1),
      to: padDate(year, endMonth, daysInMonth(year, endMonth)),
      label: `quý ${quarter}/${year}`,
      statLabel: "QUÝ",
      chartSub: "Đơn vị: triệu đồng · từng tháng trong quý",
    };
  }

  if (range === "year") {
    return {
      range,
      from: padDate(year, 1, 1),
      to: padDate(year, 12, 31),
      label: `năm ${year}`,
      statLabel: "NĂM",
      chartSub: `Đơn vị: triệu đồng · từng tháng trong năm ${year}`,
    };
  }

  return {
    range: "7d",
    from: addDays(today, -6),
    to: today,
    label: "7 ngày qua",
    statLabel: "TUẦN",
    chartSub: "Đơn vị: triệu đồng · từng ngày trong 7 ngày qua",
  };
}
//bộ lọc theo ngày (ngày quý năm)
function previousRange(range, from) {
//bộ lọc theo tháng (ngày quý năm)
  if (range === "month") {
  return { from: addDays(from, -30), to: addDays(from, -1) };
}
//bộ lọc theo quý (ngày quý năm)
if (range === "quarter") {
  const [year, month] = from.split("-").map(Number);
  const prevMonth = month - 3;
  if (prevMonth > 0) {
    return { from: padDate(year, prevMonth, 1), to: addDays(from, -1) };
  }
  return { from: padDate(year - 1, 10, 1), to: padDate(year - 1, 12, 31) };
}
if (range === "year") {
  const year = Number(String(from).slice(0, 4)) || new Date().getFullYear();
  return { from: padDate(year - 1, 1, 1), to: padDate(year - 1, 12, 31) };
}
return { from: addDays(from, -7), to: addDays(from, -1) };
}
//tên cơ sở
function venueNameOf(venues) {
if (!venues.length) return "Chưa có cơ sở";
if (venues.length === 1) return venues[0].name;
return `${venues.length} cơ sở`;
}
//load đơn đặt sân
async function loadBookings(venueIds, from, to) {
  const ids = asObjectIds(venueIds);
  if (!ids.length) return [];
  const fromDate = new Date(`${from}T00:00:00+07:00`);
  const toDate = new Date(`${to}T23:59:59.999+07:00`);
  return Booking.find({
    facilityId: facilityMatch(ids),
    status: { $in: ACTIVE_STATUSES },
    $or: [
      { date: { $gte: from, $lte: to } },
      { paidAt: { $gte: fromDate, $lte: toDate } },
      { createdAt: { $gte: fromDate, $lte: toDate } },
    ],
  })
    .select(BOOKING_DASH_FIELDS)
    .populate("userId", "fullName role phone")
    .sort({ createdAt: -1 })
    .lean();
}
//load sân
async function loadCourtsForVenues(venueIds, venues) {
  const ids = asObjectIds(venueIds);
  if (!ids.length) return [];
  const [courts, types] = await Promise.all([
    facilityService.getCourtsByVenueIds(ids),
    facilityService.getAllCourtTypes(),
  ]);
  const typeMap = new Map(types.map((type) => [String(type._id), type.name]));
  const venueMap = new Map(venues.map((venue) => [String(venue._id), venue.name]));
  return courts.map((court) => ({
    ...court,
    court_type_id: { name: typeMap.get(String(court.court_type_id)) || "Khác" },
    venue_id: { name: venueMap.get(String(court.venue_id)) || "Cơ sở" },
  }));
}
//load đơn bán đồ uống
async function loadDrinkSales(venueIds, from, to) {
  const ids = asObjectIds(venueIds);
  if (!ids.length) return [];
  return Sale.find({
    venueId: facilityMatch(ids),
    status: "paid",
    paidAt: {
      $gte: new Date(`${from}T00:00:00+07:00`),
      $lte: new Date(`${to}T23:59:59.999+07:00`),
    },
  })
    .select("amount paidAt")
    .lean();
}
//từng box trên trang
function buildStats({
  bookings,
  previous,
  drinkSales,
  previousDrinkSales,
  todayBookings,
  fillPct,
  goldenPct,
  newCustomers,
  returnRate,
  statLabel,
}) {
    const revenue = sumPaid(bookings) + sumSales(drinkSales);
    const previousRevenue = sumPaid(previous) + sumSales(previousDrinkSales);
    const revenueNote = changeNote(revenue, previousRevenue, "");
    const bookingNote = changeNote(bookings.length, previous.length, "");
    const todayNote =
      todayBookings > 0 ? `+${todayBookings} đơn mới hôm nay` : "Chưa có đơn mới hôm nay";
    return [
      {
        label: `DOANH THU ${statLabel}`,
        value: formatMoney(revenue),
        note: revenueNote.note,
        noteClass: revenueNote.noteClass,
      },
      {
        label: "TỔNG LƯỢT ĐẶT",
        value: `${bookings.length} lượt`,
        note: todayBookings > 0 ? todayNote : bookingNote.note,
        noteClass: todayBookings > 0 ? "note-orange" : bookingNote.noteClass,
      },
      {
        label: "TỶ LỆ LẤP ĐẦY SÂN",
        value: `${fillPct}%`,
        note: `Giờ vàng (17h-22h) đạt ${goldenPct}%`,
        noteClass: "note-orange",
      },
      {
        label: "KHÁCH HÀNG MỚI",
        value: `${newCustomers} người`,
        note: `Tỷ lệ quay lại ${returnRate}%`,
        noteClass: "note-green",
      },
    ];
  }
  //từng box trên trang
  function collectCourtStats(courts, bookings, dayCount) {
    const capacity = Math.max(1, HOURS.length * Math.max(1, dayCount));
    const byCourt = new Map();
    for (const court of courts) {
      const venue = court.venue_id && court.venue_id.name ? court.venue_id : null;
      byCourt.set(String(court._id), {
        id: String(court._id),
        name: court.name,
        sport: court.court_type_id?.name || "Khác",
        venue: venue?.name || "Cơ sở",
        bookings: 0,
        revenue: 0,
        hours: 0,
        orders: [],
      });
    }
    for (const booking of bookings) {
      const key = String(booking.courtId);
      if (!byCourt.has(key)) {
        byCourt.set(key, {
          id: key,
          name: booking.courtName || "Sân",
          sport: "Khác",
          venue: booking.facilityName || "Cơ sở",
          bookings: 0,
          revenue: 0,
          hours: 0,
          orders: [],
        });
      }
      const row = byCourt.get(key);
      const view = STATUS_VIEW[booking.status] || STATUS_VIEW.pending_payment;
      const paid = isPaid(booking);
      row.bookings += 1;
      row.hours += bookingHours(booking);
      if (paid) row.revenue += Number(booking.amount || 0);
      row.orders.push({
        code: booking.code,
        customer: customerName(booking),
        phone: customerPhone(booking),
        time: formatBookingTime(booking),
        sort: `${booking.date || ""} ${booking.timeStart || ""}`,
        amount: formatMoney(booking.amount),
        status: view.status,
        statusLabel: view.statusLabel,
        paid,
      });
    }
    for (const row of byCourt.values()) {
      row.orders.sort((a, b) => String(b.sort).localeCompare(String(a.sort)));
    }
    return [...byCourt.values()]
      .sort((a, b) => b.revenue - a.revenue || b.bookings - a.bookings || a.name.localeCompare(b.name, "vi"))
      .map((row) => ({
        ...row,
        fill: Math.min(100, Math.round((row.hours / capacity) * 100)),
      }));
  }
  //top sân
  function buildTopCourts(courts, bookings, dayCount) {
    return collectCourtStats(courts, bookings, dayCount)
      .filter((row) => row.bookings > 0 || row.revenue > 0)
      .slice(0, 4)
      .map((row, index) => ({
        rank: index + 1,
        id: row.id,
        name: row.name,
        sport: row.sport,
        bookings: row.bookings,
        revenue: formatMoney(row.revenue),
        revenueValue: row.revenue,
        fill: row.fill,
      }));
  }
  function buildLatestBookings(bookings) {
    return bookings.slice(0, 4).map(mapBookingRow);
  }
function nextMonthKey(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  if (month === 12) return `${year + 1}-01`;
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

function buildAmountSeries(entries, from, to, range) {
  if (range === "quarter" || range === "year") {
    const months = [];
    for (let cursor = from.slice(0, 7); cursor <= to.slice(0, 7); cursor = nextMonthKey(cursor)) {
      months.push(cursor);
    }
    const paid = new Map(months.map((month) => [month, 0]));
    for (const entry of entries) {
      const key = String(entry.date || "").slice(0, 7);
      if (paid.has(key)) paid.set(key, paid.get(key) + Number(entry.amount || 0));
    }
    return months.map((month) => {
      const raw = Math.round(paid.get(month) || 0);
      const monthNum = Number(month.slice(5, 7));
      return {
        day: range === "year" ? `T${monthNum}` : `Tháng ${monthNum}`,
        dateLabel: month,
        raw,
        value: Number((raw / 1_000_000).toFixed(2)),
      };
    });
  }

  const dates = eachDate(from, to);
  const paidByDate = new Map(dates.map((date) => [date, 0]));
  for (const entry of entries) {
    if (!paidByDate.has(entry.date)) continue;
    paidByDate.set(entry.date, paidByDate.get(entry.date) + Number(entry.amount || 0));
  }
  return dates.map((date) => {
    const raw = Math.round(paidByDate.get(date) || 0);
    return {
      day: range === "month" ? String(Number(date.slice(8, 10))) : weekdayLabel(date),
      dateLabel: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
      month: range === "month" ? Number(date.slice(5, 7)) : 0,
      raw,
      value: Number((raw / 1_000_000).toFixed(2)),
    };
  });
}
//ngày hiệu lực đơn đặt sân
function bookingEffectiveDate(booking, from, to) {
  if (booking.date && booking.date >= from && booking.date <= to) {
    return booking.date;
  }
  const ts = booking.paidAt || booking.createdAt;
  if (ts) {
    const key = vietnamDateKey(ts);
    if (key >= from && key <= to) return key;
  }
  return booking.date || "";
}
//biểu đồ doanh thu
function buildChartData(bookings, sales, from, to, range) {
  const bookingEntries = (bookings || []).filter(isPaid).map((booking) => ({
    date: bookingEffectiveDate(booking, from, to),
    amount: Number(booking.amount || 0),
  }));
  const saleEntries = (sales || []).map((sale) => ({
    date: vietnamDateKey(sale.paidAt),
    amount: Number(sale.amount || 0),
  }));
  return buildAmountSeries(
    [...bookingEntries, ...saleEntries],
    from,
    to,
    range,
  );
}
//biểu đồ bán đồ uống
function buildDrinkChart(sales, bookings, from, to, range) {
  const saleEntries = (sales || []).map((sale) => ({
    date: vietnamDateKey(sale.paidAt),
    amount: Number(sale.amount || 0),
  }));
  const bookingDrinkEntries = (bookings || [])
    .filter((b) => isPaid(b) && Number(b.drinkTotal || 0) > 0)
    .map((b) => ({
      date: bookingEffectiveDate(b, from, to),
      amount: Number(b.drinkTotal || 0),
    }));
  const entries = [...saleEntries, ...bookingDrinkEntries];
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  return {
    total: formatMoney(total),
    orders: saleEntries.length + bookingDrinkEntries.length,
    chartData: buildAmountSeries(entries, from, to, range),
  };
}
//tỷ lệ lấp đầy sân
function peakFill(bookings, peak, activeCourts, dayCount) {
    const hours = peak.end - peak.start;
    const capacity = Math.max(1, activeCourts * hours * Math.max(1, dayCount));
    let used = 0;
    for (const booking of bookings) {
      used += bookingHourList(booking).filter((hour) => hour >= peak.start && hour < peak.end).length;
    }
    return Math.min(100, Math.round((used / capacity) * 100));
  }
  //biểu đồ tỷ lệ lấp đầy sân
  function buildPeakData(bookings, activeCourts, dayCount) {
    return PEAKS.map((peak) => ({
      label: peak.label,
      pct: peakFill(bookings, peak, activeCourts, dayCount),
      color: peak.color,
    }));
  }
  return Math.min(100, Math.round((used / capacity) * 100));
}

async function customerStats(venueIds, bookings, from) {
    const currentIds = [
      ...new Set(
        bookings
          .map((booking) => (booking.userId?._id || booking.userId || "").toString())
          .filter(Boolean),
      ),
    ];
    if (!venueIds.length || !currentIds.length) {
      return { newCustomers: 0, returnRate: 0 };
    }
    const previousIds = await Booking.distinct("userId", {
      facilityId: facilityMatch(venueIds),
      date: { $lt: from },
      status: { $in: PAID_STATUSES },
    });
    const previousSet = new Set(previousIds.map(String));
    const returning = currentIds.filter((id) => previousSet.has(id)).length;
    return {
      newCustomers: currentIds.length - returning,
      returnRate: Math.round((returning / currentIds.length) * 100),
    };
  }
//tổng quan
async function computeOverview(ownerId, rangeKey) {
  const { range, from, to, label, statLabel, chartSub } = resolveRange(rangeKey);
  const prev = previousRange(range, from);
  const today = nowInVietnam().date;
  const dayCount = eachDate(from, to).length;
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venueIds = asObjectIds(venues.map((venue) => venue._id));
  const [courts, bookings, previous, drinkSales, previousDrinkSales] = await Promise.all([
    loadCourtsForVenues(venueIds, venues),
    loadBookings(venueIds, from, to),
    loadBookings(venueIds, prev.from, prev.to),
    loadDrinkSales(venueIds, from, to),
    loadDrinkSales(venueIds, prev.from, prev.to),
  ]);
  const activeCourts = courts.filter((court) => court.status === "active").length;
  const fillPct = peakFill(bookings, { start: 6, end: 22 }, activeCourts, dayCount);
  const goldenPct = peakFill(bookings, { start: 17, end: 22 }, activeCourts, dayCount);
  const { newCustomers, returnRate } = await customerStats(venueIds, bookings, from);
  const todayBookings = bookings.filter(
    (booking) =>
      booking.date === today ||
      (booking.createdAt && vietnamDateKey(booking.createdAt) === today),
  ).length;
  const topCourts = buildTopCourts(courts, bookings, dayCount);
    return {
      range,
      rangeLabel: label,
      chartSub,
      venueName: venueNameOf(venues),
      stats: buildStats({
        bookings,
        previous,
        drinkSales,
        previousDrinkSales,
        todayBookings,
        fillPct,
        goldenPct,
        newCustomers,
        returnRate,
        statLabel,
      }),
      topCourts,
      latestBookings: buildLatestBookings(bookings),
      chartData: buildChartData(bookings, drinkSales, from, to, range),
      drinkChart: buildDrinkChart(drinkSales, bookings, from, to, range),
    };
  }
//tất cả đơn đặt sân
async function listAllBookings(ownerId, query = {}) {
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venueIds = asObjectIds(venues.map((venue) => venue._id));
  const status = LIST_STATUSES.includes(query.status) ? query.status : "";
  const keyword = String(query.q || "").trim();
  const venueId = String(query.venueId || "");
  const selectedVenue =
    venueId && venueIds.some((id) => String(id) === venueId) ? venueId : "";

  const filter = {
    facilityId: selectedVenue ? facilityMatch([selectedVenue]) : facilityMatch(venueIds),
  };
  if (status) filter.status = status;

  if (keyword) {
    const regex = new RegExp(escapeRegex(keyword), "i");
    const matchedUsers = await User.find({ fullName: regex }).select("_id").lean();
    filter.$or = [
      { code: regex },
      { guestName: regex },
      { guestPhone: regex },
      { courtName: regex },
      { facilityName: regex },
      { userId: { $in: matchedUsers.map((user) => user._id) } },
    ];
  }

  const [count, grouped] = venueIds.length
    ? await Promise.all([
        Booking.countDocuments(filter),
        Booking.aggregate([
          { $match: { facilityId: facilityMatch(venueIds) } },
          { $group: { _id: "$status", n: { $sum: 1 } } },
        ]),
      ])
    : [0, []];
  const pagination = paginationHelper({ limitPage: 12 }, query, count);
  const docs = count
    ? await Booking.find(filter)
        .select(BOOKING_DASH_FIELDS)
        .populate("userId", "fullName role phone")
        .sort({ date: -1, createdAt: -1 })
        .skip(pagination.skipPage)
        .limit(pagination.limitPage)
        .lean()
    : [];
  const counts = { all: 0 };
  for (const key of LIST_STATUSES) counts[key] = 0;
  for (const row of grouped) {
    counts.all += row.n;
    if (row._id === "confirmed") counts.upcoming += row.n;
    else if (counts[row._id] !== undefined) counts[row._id] = row.n;
  }

  return {
    bookings: docs.map(mapBookingRow),
    pagination,
    filter: { status, q: keyword, venueId: selectedVenue },
    counts,
    venues: venues.map((venue) => ({ _id: String(venue._id), name: venue.name })),
  };
}
//thống kê sân theo doanh thu
async function computeCourtRevenue(ownerId, query = {}) {
  const { range, from, to, label } = resolveRange(query.range);
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venueIds = asObjectIds(venues.map((venue) => venue._id));
  const venueId = String(query.venueId || "");
  const selectedVenue = venueId && venueIds.some((id) => String(id) === venueId) ? venueId : "";
  const keyword = String(query.q || "").trim();
  const scopedIds = selectedVenue ? asObjectIds([selectedVenue]) : venueIds;
  const scopedVenues = selectedVenue
    ? venues.filter((venue) => String(venue._id) === selectedVenue)
    : venues;
  const dayCount = eachDate(from, to).length;

  const [courts, bookings] = await Promise.all([
    loadCourtsForVenues(scopedIds, scopedVenues),
    loadBookings(scopedIds, from, to),
  ]);

  const needle = keyword.toLowerCase();
  const ranked = collectCourtStats(courts, bookings, dayCount).filter((row) => {
    if (!needle) return true;
    return `${row.name} ${row.sport} ${row.venue}`.toLowerCase().includes(needle);
  });
  const pagination = paginationHelper({ limitPage: 12 }, query, ranked.length);
  const pageRows = ranked.slice(pagination.skipPage, pagination.skipPage + pagination.limitPage);
  const totalRevenue = ranked.reduce((total, row) => total + row.revenue, 0);
  const totalBookings = ranked.reduce((total, row) => total + row.bookings, 0);

  return {
    courts: pageRows.map((row, index) => ({
      id: row.id,
      rank: pagination.skipPage + index + 1,
      name: row.name,
      sport: row.sport,
      venue: row.venue,
      bookings: row.bookings,
      revenue: formatMoney(row.revenue),
      fill: row.fill,
      orders: (row.orders || []).map(({ sort, ...order }) => order),
    })),
    summary: {
      courtCount: ranked.length,
      bookings: totalBookings,
      revenue: formatMoney(totalRevenue),
    },
    pagination,
    filter: { range, q: keyword, venueId: selectedVenue },
    rangeLabel: label,
    venues: venues.map((venue) => ({ _id: String(venue._id), name: venue.name })),
  };
}
//thống kê sân theo doanh thu
async function listCourtRevenue(ownerId, query = {}) {
  const range = ["7d", "month", "quarter", "year"].includes(query.range) ? query.range : "7d";
  const venueId = String(query.venueId || "");
  const keyword = String(query.q || "").trim().toLowerCase();
  const page = String(query.page || "1");
  const cacheKey = `owner:dash:${ownerId}:courts:${range}:${venueId}:${keyword}:${page}`;
  return cache.remember(cacheKey, DASH_TTL, () => computeCourtRevenue(ownerId, query));
}
//tổng quan
async function getOverview(ownerId, rangeKey) {
  const range = ["7d", "month", "quarter", "year"].includes(rangeKey) ? rangeKey : "7d";
  const cacheKey = `owner:dash:${ownerId}:overview:${range}`;
  return cache.remember(cacheKey, DASH_TTL, () => computeOverview(ownerId, range));
}

module.exports = {
  getOverview,
  listAllBookings,
  listCourtRevenue,
  invalidateOwnerDashboard,
  invalidateByFacilityId,
};