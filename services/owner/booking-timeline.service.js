const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { priceRuleRepository: PriceRule } = require("../../repositories/price-rule.repository");
const { expireStablePending } = require("../app/slot.service");
const { listUsableVouchers } = require("./walkin-voucher.service");
const cache = require("../../helpers/memory-cache");
const { formatMoney } = require("../../helpers/format");
const {
  HOURS,
  ACTIVE,
  bookingLinesForDate,
  customerOf,
  venuesOf,
  venueIds,
  courtsOf,
} = require("./booking-shared");

const PRICE_TTL = 60 * 1000;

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

function hoursCovered(timeStart, timeEnd) {
  const start = Number(String(timeStart || "").slice(0, 2));
  const end = Number(String(timeEnd || "").slice(0, 2));
  if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) {
    const hour = String(timeStart || "").slice(0, 2);
    return HOURS.includes(hour) ? [hour] : [];
  }
  return HOURS.filter((hour) => Number(hour) >= start && Number(hour) < end);
}

function dayTypeOf(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? "weekend" : "weekday";
}

function loadRules(key, dayType, filter, fields) {
  return cache.remember(key, PRICE_TTL, () =>
    PriceRule.find({
      ...filter,
      status: "active",
      dayType: { $in: [dayType, "all"] },
    })
      .select(fields)
      .lean(),
  );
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
  })
    .populate("userId", "fullName phone")
    .select(
      "courtId courtName facilityName timeStart timeEnd date code billCode userId guestName guestPhone amount status items",
    )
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
  rows.sort(
    (a, b) =>
      String(a.venue || a.name).localeCompare(String(b.venue || b.name), "vi") ||
      String(a.name).localeCompare(String(b.name), "vi"),
  );
  return { rows, thongKe: { soDon: groups.size, tongTien } };
}

async function listCourtPrices(ownerId, date) {
  const courts = await courtsOf(await venuesOf(ownerId));
  const courtIds = courts
    .filter((court) => court.status === "active")
    .map((court) => court._id);
  const rules = await loadRules(
    `price:owner:${ownerId}:${date}`,
    dayTypeOf(date),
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

module.exports = {
  getTimelineRows,
  listCourtPrices,
  listWalkInVouchers,
};
