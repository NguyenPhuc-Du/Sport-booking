const mongoose = require("mongoose");
const Ledger = require("../../models/ledger-entry.model");
const User = require("../../models/user.model");
const { paginateModel, attachPaginationLinks } = require("../../helpers/admin-pagination");
const { formatVnd, formatDateTime, formatIsoDate, shortenCode } = require("./present");
const { parseBoundaryDate } = require("../../helpers/format");
const { escapeRegex, applyRange } = require("../../helpers/query-filter");
const { buildCondition, combineConditions } = require("./advanced-search");
const { remember, getCachedAt, SESSION_TTL_MS } = require("./admin-cache");

const PAYMENT_FIELDS = {
  amount: "so",
  created_at: "ngay",
  code: "chu",
  booking_code: "chu",
};

function normalizeAdvancedQuery(query) {
  const minAmt = query.minAmount || query.soTu;
  const maxAmt = query.maxAmount || query.soDen;
  const adv = {
    t1: query.t1 || "",
    o1: query.o1 || "",
    v1: query.v1 || "",
    t2: query.t2 || "",
    o2: query.o2 || "",
    v2: query.v2 || "",
    l2: query.l2 || "and",
  };
  if (!adv.t1 && minAmt) {
    adv.t1 = "amount";
    adv.o1 = "gte";
    adv.v1 = String(minAmt);
  }
  if (!adv.t2 && maxAmt) {
    adv.t2 = "amount";
    adv.o2 = "lte";
    adv.v2 = String(maxAmt);
  }
  return adv;
}

function resolvePaymentChannel(effect) {
  return Number(effect) > 0
    ? { code: "platform", label: "Nền tảng" }
    : { code: "cash", label: "Tiền mặt" };
}

function normalizeChannelParam(raw) {
  if (raw === "cash" || raw === "tien-mat") return "cash";
  if (raw === "platform" || raw === "nen-tang") return "platform";
  return "";
}

function filterOf(query, userIds) {
  const filter = { type: "payment" };
  if (mongoose.isValidObjectId(query.owner)) filter.owner_id = query.owner;
  const channelCode = normalizeChannelParam(query.channel || query.hinhThuc);
  if (channelCode === "cash") filter.effect = 0;
  if (channelCode === "platform") filter.effect = { $gt: 0 };
  const q = String(query.q || "").trim();
  if (q) {
    const regex = new RegExp(escapeRegex(q), "i");
    filter.$or = [
      { code: regex },
      { booking_code: regex },
      { note: regex },
      { user_id: { $in: userIds || [] } },
      { owner_id: { $in: userIds || [] } },
    ];
  }
  applyRange(
    filter,
    "created_at",
    query.from ? parseBoundaryDate(query.from, false) : "",
    query.to ? parseBoundaryDate(query.to, true) : "",
  );
  const adv = normalizeAdvancedQuery(query);
  const combined = combineConditions(
    buildCondition(adv.t1, adv.o1, String(adv.v1).trim(), PAYMENT_FIELDS[adv.t1]),
    buildCondition(adv.t2, adv.o2, String(adv.v2).trim(), PAYMENT_FIELDS[adv.t2]),
    adv.l2,
  );
  return combined ? { $and: [filter, combined] } : filter;
}

function preserveFilterParams(query) {
  const adv = normalizeAdvancedQuery(query);
  return {
    q: query.q || "",
    from: query.from || "",
    to: query.to || "",
    owner: query.owner || "",
    channel: normalizeChannelParam(query.channel || query.hinhThuc),
    minAmount: query.minAmount || query.soTu || "",
    maxAmount: query.maxAmount || query.soDen || "",
    sort: query.sort === "amount" ? "amount" : "",
    dir: query.dir === "asc" ? "asc" : "",
    pageSize: query.pageSize || "",
    t1: query.t1 || "",
    o1: query.o1 || "",
    v1: query.v1 || "",
    t2: query.t2 || "",
    o2: query.o2 || "",
    v2: query.v2 || "",
    l2: query.t2 ? adv.l2 : "",
  };
}

function paymentListKey(query) {
  const raw = {
    q: String(query.q || "").trim().toLowerCase(),
    from: query.from || "",
    to: query.to || "",
    page: String(query.page || ""),
    pageSize: String(query.pageSize || ""),
    owner: String(query.owner || ""),
    channel: normalizeChannelParam(query.channel || query.hinhThuc),
    minAmount: String(query.minAmount || query.soTu || "").replace(/\D/g, ""),
    maxAmount: String(query.maxAmount || query.soDen || "").replace(/\D/g, ""),
    sort: query.sort === "amount" ? "amount" : "time",
    dir: query.dir === "asc" ? "asc" : "desc",
    t1: query.t1 || "",
    o1: query.o1 || "",
    v1: query.v1 || "",
    t2: query.t2 || "",
    o2: query.o2 || "",
    v2: query.v2 || "",
    l2: query.l2 || "",
  };
  return `payments:${Object.keys(raw).sort().map((key) => `${key}=${raw[key]}`).join("&")}`;
}

async function listPayments(query) {
  const force = String(query.refresh || "") === "1";
  const key = paymentListKey(query);
  const data = await remember(key, SESSION_TTL_MS, () => loadPaymentList(query), force);
  const storedAt = getCachedAt(key);
  return {
    ...data,
    fetchedAt: storedAt
      ? new Date(storedAt).toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Ho_Chi_Minh",
        })
      : "",
  };
}

async function loadPaymentList(query) {
  const q = String(query.q || "").trim();
  const matchedUsers = q
    ? await User.find({ fullName: new RegExp(escapeRegex(q), "i"), deleted_at: null })
        .select("_id")
        .limit(40)
        .lean()
    : [];
  const filter = filterOf(query, matchedUsers.map((item) => item._id));
  const sortField = query.sort === "amount" ? "amount" : "created_at";
  const sortDir = query.dir === "asc" ? 1 : -1;
  const [data, summary, owner] = await Promise.all([
    paginateModel({
      model: Ledger,
      filter,
      sort: { [sortField]: sortDir },
      page: query.page,
      pageSize: query.pageSize,
      populate: [
        { path: "user_id", select: "fullName" },
        { path: "owner_id", select: "fullName" },
      ],
      select: "code booking_code amount effect note created_at user_id owner_id",
    }),
    Ledger.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: "$amount" },
          count: { $sum: 1 },
          platformAmount: { $sum: { $cond: [{ $gt: ["$effect", 0] }, "$amount", 0] } },
          platformCount: { $sum: { $cond: [{ $gt: ["$effect", 0] }, 1, 0] } },
          cashAmount: { $sum: { $cond: [{ $lte: ["$effect", 0] }, "$amount", 0] } },
          cashCount: { $sum: { $cond: [{ $lte: ["$effect", 0] }, 1, 0] } },
        },
      },
    ]),
    mongoose.isValidObjectId(query.owner)
      ? User.findById(query.owner).select("fullName").lean()
      : null,
  ]);
  const row = summary[0] || {
    total: 0,
    count: 0,
    platformAmount: 0,
    platformCount: 0,
    cashAmount: 0,
    cashCount: 0,
  };
  const calcRatio = (n) => (row.count ? Math.round((n / row.count) * 100) : 0);
  const preserved = preserveFilterParams(query);
  const minAmt = query.minAmount || query.soTu || (query.t1 === "amount" && query.o1 === "gte" ? query.v1 : "");
  const maxAmt =
    query.maxAmount ||
    query.soDen ||
    (query.t2 === "amount" && (!query.o2 || query.o2 === "lte") ? query.v2 : "");

  return {
    items: data.items.map((item) => {
      const dt = formatDateTime(item.created_at);
      const channel = resolvePaymentChannel(item.effect);
      const userName = item.user_id && item.user_id.fullName ? item.user_id.fullName : "";
      const ownerName = item.owner_id && item.owner_id.fullName ? item.owner_id.fullName : "";
      return {
        id: String(item._id),
        code: item.code,
        codeShort: shortenCode(item.code),
        booking: item.booking_code || "",
        bookingShort: shortenCode(item.booking_code || ""),
        account: ownerName || userName || "—",
        sub: ownerName && userName && ownerName !== userName ? userName : "",
        amount: formatVnd(item.amount),
        note: item.note || "",
        date: dt.ngay,
        time: dt.gio,
        channel: channel.code,
        channelLabel: channel.label,
      };
    }),
    stats: {
      count: row.count,
      total: formatVnd(row.total),
      platformAmount: formatVnd(row.platformAmount),
      platformCount: row.platformCount,
      platformRatio: calcRatio(row.platformCount),
      cashAmount: formatVnd(row.cashAmount),
      cashCount: row.cashCount,
      cashRatio: calcRatio(row.cashCount),
      rangeLabel:
        query.from || query.to
          ? `${formatIsoDate(query.from) || "…"} – ${formatIsoDate(query.to) || "…"}`
          : "Tất cả thời gian",
    },
    q,
    from: query.from || "",
    to: query.to || "",
    fromDisplay: formatIsoDate(query.from),
    toDisplay: formatIsoDate(query.to),
    channel: normalizeChannelParam(query.channel || query.hinhThuc),
    minAmount: minAmt,
    maxAmount: maxAmt,
    sort: sortField,
    dir: sortDir === 1 ? "asc" : "desc",
    owner: query.owner || "",
    ownerName: owner ? owner.fullName : "",
    hasLegacyFilter:
      Boolean(query.t1 || query.t2 || query.l2) &&
      !(
        (!query.t1 || (query.t1 === "amount" && query.o1 === "gte")) &&
        (!query.t2 || (query.t2 === "amount" && (!query.o2 || query.o2 === "lte"))) &&
        (!query.l2 || query.l2 === "and")
      ),
    pagination: attachPaginationLinks(data, "/admin/payments", preserved),
  };
}

async function getPaymentById(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  return remember(`payment:detail:${id}`, SESSION_TTL_MS, async () => {
    const item = await Ledger.findOne({ _id: id, type: "payment" })
      .populate("user_id", "fullName email phone")
      .populate("owner_id", "fullName")
      .lean();
    if (!item) return null;
    const customer = item.user_id || {};
    const owner = item.owner_id || {};
    const dt = formatDateTime(item.created_at);
    const channel = resolvePaymentChannel(item.effect);
    return {
      id: String(item._id),
      code: item.code,
      booking: item.booking_code || "—",
      account: owner.fullName || customer.fullName || "—",
      payer: customer.fullName || "—",
      email: customer.email || "—",
      phone: customer.phone || "—",
      amount: formatVnd(item.amount),
      amountNumber: Number(item.amount || 0),
      note: item.note || "—",
      when: dt.day,
      createdAt: item.created_at,
      channel: channel.code,
      channelLabel: channel.label,
    };
  });
}

async function exportPaymentList(query = {}) {
  const q = String(query.q || "").trim();
  const matchedUsers = q
    ? await User.find({ fullName: new RegExp(escapeRegex(q), "i"), deleted_at: null })
        .select("_id")
        .limit(40)
        .lean()
    : [];
  const filter = filterOf(query, matchedUsers.map((item) => item._id));
  const sortField = query.sort === "amount" ? "amount" : "created_at";
  const sortDir = query.dir === "asc" ? 1 : -1;
  const rows = await Ledger.find(filter)
    .sort({ [sortField]: sortDir })
    .limit(2000)
    .populate([
      { path: "user_id", select: "fullName email phone" },
      { path: "owner_id", select: "fullName email" },
    ])
    .select("code booking_code amount effect note created_at user_id owner_id")
    .lean();

  return rows.map((item) => {
    const dt = formatDateTime(item.created_at);
    const channel = resolvePaymentChannel(item.effect);
    const customer = item.user_id || {};
    const owner = item.owner_id || {};
    return {
      code: item.code || "",
      bookingCode: item.booking_code || "—",
      time: `${dt.ngay} ${dt.gio}`,
      ownerName: owner.fullName || "—",
      customerName: customer.fullName || "—",
      phone: customer.phone || "—",
      method: channel.label,
      amount: Number(item.amount || 0),
      note: item.note || "",
    };
  });
}

module.exports = {
  listPayments,
  getPaymentById,
  exportPaymentList,
  filterOf,
  normalizeAdvancedQuery,
};
