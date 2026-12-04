const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { userRepository: User } = require("../../repositories/user.repository");
const { toBookingBillDto } = require("../../dtos/owner/booking.dto");
const { toVenueOptionsDto } = require("../../dtos/owner/facility.dto");
const paginationHelper = require("../../helpers/pagination");
const { isValidIsoDate: isoDate } = require("../../helpers/format");
const {
  escapeRegex,
  objectIds,
  applyRange,
  applyAmountRange,
  applyVenue,
} = require("../../helpers/query-filter");
const { pickSort } = require("../../helpers/owner-advanced-filter");
const {
  STATUS_LABEL,
  LIST_FIELDS,
  BOOKING_SORT,
  customerOf,
  toRow,
  venuesOf,
  venueIds,
  ownedVenueIds,
} = require("./booking-shared");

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
    const or = [
      { code: regex },
      { billCode: regex },
      { guestName: regex },
      { courtName: regex },
      { facilityName: regex },
    ];
    if (phone) or.push({ guestPhone: phone });
    const users = await User.find({
      $or: phone ? [{ fullName: regex }, { phone }] : [{ fullName: regex }],
    })
      .select("_id")
      .limit(50)
      .lean();
    if (users.length) or.push({ userId: { $in: users.map((user) => user._id) } });
    find.$or = or;
  }

  filter.sort = String(query.sort || "");
  filter.dir = query.dir === "asc" ? "asc" : "";
  return { venues, find, filter };
}

function loadRows(find, pagination, query = {}) {
  const sort = pickSort(query, BOOKING_SORT, {
    date: -1,
    timeStart: -1,
    courtName: 1,
  });
  let q = Booking.find(find)
    .populate("userId", "fullName phone")
    .select(LIST_FIELDS)
    .sort(sort);
  if (pagination) q = q.skip(pagination.skipPage).limit(pagination.limitPage);
  return q.lean();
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
      })
        .populate("userId", "fullName phone")
        .select(LIST_FIELDS)
        .lean()
    : [];

  const groups = new Map();
  docs.forEach((doc) => {
    const key = doc.billCode || doc.code;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(doc);
  });

  let bills = sortBills(
    [...groups.values()].map((rows) => toBookingBillDto(rows, STATUS_LABEL)),
    query,
  );
  if (amount) {
    bills = bills.filter(
      (bill) =>
        (amount.$gte == null || bill.amountNumber >= amount.$gte) &&
        (amount.$lte == null || bill.amountNumber <= amount.$lte),
    );
  }

  const tongTien = bills.reduce((sum, bill) => sum + bill.amountNumber, 0);
  const pagination = paginationHelper({ limitPage: 8 }, query, bills.length);
  return {
    bookings: bills.slice(
      pagination.skipPage,
      pagination.skipPage + pagination.limitPage,
    ),
    venues: toVenueOptionsDto(venues),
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

async function findOwnedByCode(ownerId, code) {
  const codeText = String(code || "").trim();
  if (!codeText) return null;
  const ownedVenues = await ownedVenueIds(ownerId);
  const booking = await Booking.findOne({
    code: codeText,
    $or: [
      { facilityId: { $in: ownedVenues } },
      { "items.facilityId": { $in: ownedVenues } },
    ],
  })
    .populate("userId", "fullName phone")
    .lean();
  if (!booking) return null;
  const customer = customerOf(booking);
  booking.customerName = customer.name;
  booking.customerPhone = customer.phone;
  return booking;
}

async function findBill(ownerId, code) {
  const booking = await findOwnedByCode(ownerId, code);
  if (!booking) return [];
  if (!booking.billCode) return [booking];
  const rows = await Booking.find({
    billCode: booking.billCode,
    facilityId: { $in: await ownedVenueIds(ownerId) },
    status: { $ne: "cancelled" },
  })
    .populate("userId", "fullName phone")
    .sort({ facilityName: 1, courtName: 1, timeStart: 1 })
    .lean();
  return rows.length ? rows : [booking];
}

module.exports = {
  listFilter,
  listAllBookings,
  listBookingsForExport,
  findOwnedByCode,
  findBill,
};
