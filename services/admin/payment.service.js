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
  const adv = {
    t1: query.t1 || "",
    o1: query.o1 || "",
    v1: query.v1 || "",
    t2: query.t2 || "",
    o2: query.o2 || "",
    v2: query.v2 || "",
    l2: query.l2 || "and",
  };
  if (!adv.t1 && query.soTu) {
    adv.t1 = "amount";
    adv.o1 = "gte";
    adv.v1 = String(query.soTu);
  }
  if (!adv.t2 && query.soDen) {
    adv.t2 = "amount";
    adv.o2 = "lte";
    adv.v2 = String(query.soDen);
  }
  return adv;
}

function resolvePaymentChannel(effect) {
  return Number(effect) > 0
    ? { ma: "nen-tang", nhan: "Nền tảng" }
    : { ma: "tien-mat", nhan: "Tiền mặt" };
}

function filterOf(query, userIds) {
  const filter = { type: "payment" };
  if (mongoose.isValidObjectId(query.owner)) filter.owner_id = query.owner;
  if (query.hinhThuc === "tien-mat") filter.effect = 0;
  if (query.hinhThuc === "nen-tang") filter.effect = { $gt: 0 };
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
    hinhThuc: query.hinhThuc || "",
    soTu: query.soTu || "",
    soDen: query.soDen || "",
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
    hinhThuc: query.hinhThuc || "",
    soTu: String(query.soTu || "").replace(/\D/g, ""),
    soDen: String(query.soDen || "").replace(/\D/g, ""),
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
  // ĐƯỜNG ĐI DỮ LIỆU: nút Tìm kiếm -> controller -> remember -> Mongo ledger + user.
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
  // >>> TRUY VẤN CHẠY Ở ĐÂY: đếm + lấy trang sổ cái, cộng tổng, lấy tên chủ sân.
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
          nenTang: { $sum: { $cond: [{ $gt: ["$effect", 0] }, "$amount", 0] } },
          nenTangSo: { $sum: { $cond: [{ $gt: ["$effect", 0] }, 1, 0] } },
          mat: { $sum: { $cond: [{ $lte: ["$effect", 0] }, "$amount", 0] } },
          matSo: { $sum: { $cond: [{ $lte: ["$effect", 0] }, 1, 0] } },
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
    nenTang: 0,
    nenTangSo: 0,
    mat: 0,
    matSo: 0,
  };
  const calcRatio = (n) => (row.count ? Math.round((n / row.count) * 100) : 0);
  const preserved = preserveFilterParams(query);
  return {
    items: data.items.map((item) => {
      const dt = formatDateTime(item.created_at);
      const channel = resolvePaymentChannel(item.effect);
      const userName = item.user_id && item.user_id.fullName ? item.user_id.fullName : "";
      const ownerName = item.owner_id && item.owner_id.fullName ? item.owner_id.fullName : "";
      return {
        id: String(item._id),
        code: item.code,
        codeNgan: shortenCode(item.code),
        booking: item.booking_code || "",
        bookingNgan: shortenCode(item.booking_code || ""),
        account: ownerName || userName || "—",
        phu: ownerName && userName && ownerName !== userName ? userName : "",
        amount: formatVnd(item.amount),
        note: item.note || "",
        ngay: dt.ngay,
        gio: dt.gio,
        hinh: channel.ma,
        hinhNhan: channel.nhan,
      };
    }),
    stats: {
      so: row.count,
      tong: formatVnd(row.total),
      nenTang: formatVnd(row.nenTang),
      nenTangSo: row.nenTangSo,
      nenTangTy: calcRatio(row.nenTangSo),
      mat: formatVnd(row.mat),
      matSo: row.matSo,
      matTy: calcRatio(row.matSo),
      khoang:
        query.from || query.to
          ? `${formatIsoDate(query.from) || "…"} – ${formatIsoDate(query.to) || "…"}`
          : "Tất cả thời gian",
    },
    q,
    from: query.from || "",
    to: query.to || "",
    fromHien: formatIsoDate(query.from),
    toHien: formatIsoDate(query.to),
    hinhThuc: query.hinhThuc || "",
    soTu: query.soTu || (query.t1 === "amount" && query.o1 === "gte" ? query.v1 : ""),
    soDen:
      query.soDen ||
      (query.t2 === "amount" && (!query.o2 || query.o2 === "lte") ? query.v2 : ""),
    sort: sortField,
    dir: sortDir === 1 ? "asc" : "desc",
    owner: query.owner || "",
    ownerName: owner ? owner.fullName : "",
    locCu:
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
      nguoi: customer.fullName || "—",
      email: customer.email || "—",
      phone: customer.phone || "—",
      amount: formatVnd(item.amount),
      amountNumber: Number(item.amount || 0),
      note: item.note || "—",
      when: dt.day,
      createdAt: item.created_at,
      hinh: channel.ma,
      hinhNhan: channel.nhan,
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
      method: channel.nhan,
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
