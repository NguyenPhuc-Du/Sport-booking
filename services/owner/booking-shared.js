const { priceRuleRepository: PriceRule } = require("../../repositories/price-rule.repository");
const cache = require("../../helpers/memory-cache");
const {
  bookingLinesForDate,
  toBookingCustomerDto,
  toBookingRowDto,
} = require("../../dtos/owner/booking.dto");
const facilityService = require("./facility.service");
const { nowInVietnam } = require("../app/slot.service");
const { advanceDateMax } = require("./walkin-voucher.service");
const { isValidIsoDate: isoDate } = require("../../helpers/format");
const { objectIds } = require("../../helpers/query-filter");

const DATE_MIN = "2026-10-20";
const HOURS = Array.from({ length: 16 }, (_, index) =>
  String(index + 6).padStart(2, "0"),
);
const ACTIVE = ["pending_payment", "upcoming", "completed"];
const STATUS_LABEL = {
  pending_payment: "Chờ thanh toán",
  upcoming: "Đã đặt lịch",
  completed: "Đã check-in",
  cancelled: "Đã hủy",
};
const LIST_FIELDS =
  "code billCode guestName guestPhone facilityName courtName timeStart timeEnd date amount status userId courtPrice discount drinkTotal voucherCode drinks items createdAt";
const BOOKING_SORT = {
  code: "code",
  guestName: "guestName",
  amount: "amount",
  date: "date",
  createdAt: "createdAt",
};

function fail(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function customerOf(booking) {
  return toBookingCustomerDto(booking);
}

function toRow(booking) {
  return toBookingRowDto(booking, bookingLinesForDate(booking), STATUS_LABEL);
}

function venuesOf(ownerId) {
  return facilityService.getAllVenueByOwnerId(ownerId);
}

function venueIds(venues) {
  return venues.map((venue) => venue._id);
}

async function ownedVenueIds(ownerId) {
  return objectIds(venueIds(await venuesOf(ownerId)));
}

async function courtsOf(venues) {
  const names = new Map(venues.map((venue) => [String(venue._id), venue.name]));
  const courts = await facilityService.getCourtsByVenueIds(venueIds(venues));
  return courts
    .map((court) => ({
      ...court,
      venueName: names.get(String(court.venue_id)) || "",
    }))
    .sort(
      (a, b) =>
        String(a.venueName).localeCompare(String(b.venueName), "vi") ||
        String(a.name || "").localeCompare(String(b.name || ""), "vi"),
    );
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
  if (date < now.date) {
    return { ...blocked, reason: "Không thể đặt sân trong quá khứ" };
  }
  if (date > advanceDateMax(now.date)) {
    return { ...blocked, reason: "Chỉ được đặt trước trong vòng 1 tháng" };
  }
  if (date > now.date) {
    return { allowed: true, startMin: "06:00", endMin: "07:00", reason: "" };
  }
  const [hourText, minuteText] = String(now.time || "00:00").split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const startHour =
    !Number.isInteger(hour) || !Number.isInteger(minute) || hour < 6
      ? 6
      : hour + 1;
  if (startHour > 21) {
    return {
      ...blocked,
      reason: "Đã hết khung giờ có thể đặt trong hôm nay",
    };
  }
  return {
    allowed: true,
    startMin: `${String(startHour).padStart(2, "0")}:00`,
    endMin: `${String(startHour + 1).padStart(2, "0")}:00`,
    reason: "",
  };
}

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

function invalidateCaches(ownerId, clearAdmin = false) {
  try {
    require("./dashboard.service").invalidateOwnerDashboard(ownerId);
    if (clearAdmin) require("../admin/admin-cache").clearCache();
  } catch (_) {}
}

module.exports = {
  HOURS,
  ACTIVE,
  STATUS_LABEL,
  LIST_FIELDS,
  BOOKING_SORT,
  fail,
  bookingLinesForDate,
  customerOf,
  toRow,
  venuesOf,
  venueIds,
  ownedVenueIds,
  courtsOf,
  resolveDate,
  walkInLimits,
  clockText,
  venueWindow,
  dayTypeOf,
  loadRules,
  invalidateCaches,
};
