const mongoose = require("mongoose");
const Ledger = require("../../models/ledger-entry.model");
const User = require("../../models/user.model");
const { phanTrang, ganLink } = require("../../helpers/phanTrang");
const { formatVnd, formatNgayGio, formatNgayIso, rutGonMa } = require("./present");
const { motDieuKien, ghepHai } = require("./tim-nang-cao");
const { nho, PHIEN_MS } = require("./bo-nho");

const TRUONG_THANH_TOAN = {
  amount: "so",
  created_at: "ngay",
  code: "chu",
  booking_code: "chu",
};

/**
 * Thoát ký tự đặc biệt của regex.
 * @param {string} value Chuỗi người dùng gõ.
 * @returns {string}
 */
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function timQuery(query) {
  const tim = {
    t1: query.t1 || "",
    o1: query.o1 || "",
    v1: query.v1 || "",
    t2: query.t2 || "",
    o2: query.o2 || "",
    v2: query.v2 || "",
    l2: query.l2 || "and",
  };
  // Ô "Từ / Đến" trên giao diện mới đi vào đúng hai chỗ điều kiện cũ.
  if (!tim.t1 && query.soTu) {
    tim.t1 = "amount";
    tim.o1 = "gte";
    tim.v1 = String(query.soTu);
  }
  if (!tim.t2 && query.soDen) {
    tim.t2 = "amount";
    tim.o2 = "lte";
    tim.v2 = String(query.soDen);
  }
  return tim;
}

function hinhThucCua(effect) {
  return Number(effect) > 0
    ? { ma: "nen-tang", nhan: "Nền tảng" }
    : { ma: "tien-mat", nhan: "Tiền mặt" };
}

/**
 * Bộ lọc giao dịch thanh toán. Chỉ nhận chuỗi, không nhận object từ query.
 * @param {object} query q, from, to và hai điều kiện nâng cao.
 * @returns {object} Filter MongoDB.
 */
/**
 * Filter thanh toán, chưa dò tên người. Tách ra để test không cần database.
 * @param {object} query
 * @param {Array} nguoiIds Id người có tên khớp từ khóa.
 * @returns {object}
 */
function filterOf(query, nguoiIds) {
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
      { user_id: { $in: nguoiIds || [] } },
      { owner_id: { $in: nguoiIds || [] } },
    ];
  }
  if (query.from || query.to) {
    filter.created_at = {};
    if (query.from) filter.created_at.$gte = new Date(`${query.from}T00:00:00+07:00`);
    if (query.to) filter.created_at.$lte = new Date(`${query.to}T23:59:59+07:00`);
  }
  const tim = timQuery(query);
  const nang = ghepHai(
    motDieuKien(tim.t1, tim.o1, String(tim.v1).trim(), TRUONG_THANH_TOAN[tim.t1]),
    motDieuKien(tim.t2, tim.o2, String(tim.v2).trim(), TRUONG_THANH_TOAN[tim.t2]),
    tim.l2,
  );
  return nang ? { $and: [filter, nang] } : filter;
}

function giuLoc(query) {
  const tim = timQuery(query);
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
    l2: query.t2 ? tim.l2 : "",
  };
}

/**
 * Danh sách thanh toán và số liệu theo bộ lọc.
 * @param {object} query Trang, tìm kiếm, khoảng ngày.
 * @returns {Promise<object>}
 * Gọi từ trang Giao dịch thanh toán.
 */
async function danhSach(query) {
  const q = String(query.q || "").trim();
  const nguoi = q
    ? await User.find({ fullName: new RegExp(escapeRegex(q), "i"), deleted_at: null }).select("_id").limit(40).lean()
    : [];
  const filter = filterOf(query, nguoi.map((item) => item._id));
  const cot = query.sort === "amount" ? "amount" : "created_at";
  const chieu = query.dir === "asc" ? 1 : -1;
  const [data, summary, owner] = await Promise.all([
    phanTrang({
      model: Ledger,
      filter,
      sort: { [cot]: chieu },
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
  const row = summary[0] || { total: 0, count: 0, nenTang: 0, nenTangSo: 0, mat: 0, matSo: 0 };
  const tyLe = (so) => (row.count ? Math.round((so / row.count) * 100) : 0);
  const giu = giuLoc(query);
  return {
    items: data.items.map((item) => {
      const luc = formatNgayGio(item.created_at);
      const hinh = hinhThucCua(item.effect);
      const tenNguoi = item.user_id && item.user_id.fullName ? item.user_id.fullName : "";
      const tenChu = item.owner_id && item.owner_id.fullName ? item.owner_id.fullName : "";
      return {
        id: String(item._id),
        code: item.code,
        codeNgan: rutGonMa(item.code),
        booking: item.booking_code || "",
        bookingNgan: rutGonMa(item.booking_code || ""),
        account: tenChu || tenNguoi || "—",
        phu: tenChu && tenNguoi && tenChu !== tenNguoi ? tenNguoi : "",
        amount: formatVnd(item.amount),
        note: item.note || "",
        ngay: luc.ngay,
        gio: luc.gio,
        hinh: hinh.ma,
        hinhNhan: hinh.nhan,
      };
    }),
    stats: {
      so: row.count,
      tong: formatVnd(row.total),
      nenTang: formatVnd(row.nenTang),
      nenTangSo: row.nenTangSo,
      nenTangTy: tyLe(row.nenTangSo),
      mat: formatVnd(row.mat),
      matSo: row.matSo,
      matTy: tyLe(row.matSo),
      khoang: query.from || query.to
        ? `${formatNgayIso(query.from) || "…"} – ${formatNgayIso(query.to) || "…"}`
        : "Tất cả thời gian",
    },
    q,
    from: query.from || "",
    to: query.to || "",
    fromHien: formatNgayIso(query.from),
    toHien: formatNgayIso(query.to),
    hinhThuc: query.hinhThuc || "",
    soTu: query.soTu || (query.t1 === "amount" && query.o1 === "gte" ? query.v1 : ""),
    soDen: query.soDen || (query.t2 === "amount" && (!query.o2 || query.o2 === "lte") ? query.v2 : ""),
    sort: cot,
    dir: chieu === 1 ? "asc" : "desc",
    owner: query.owner || "",
    ownerName: owner ? owner.fullName : "",
    locCu: Boolean(query.t1 || query.t2 || query.l2) && !(
      (!query.t1 || (query.t1 === "amount" && query.o1 === "gte"))
      && (!query.t2 || (query.t2 === "amount" && (!query.o2 || query.o2 === "lte")))
      && (!query.l2 || query.l2 === "and")
    ),
    pagination: ganLink(data, "/admin/payments", giu),
  };
}

/**
 * Một hóa đơn thanh toán để hiện ngay dưới danh sách.
 * @param {string} id Id dòng sổ cái.
 * @returns {Promise<object|null>}
 */
async function mot(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  return nho(`payment:mot:${id}`, PHIEN_MS, async () => {
    const item = await Ledger.findOne({ _id: id, type: "payment" })
      .populate("user_id", "fullName email phone")
      .populate("owner_id", "fullName")
      .lean();
    if (!item) return null;
    const khach = item.user_id || {};
    const chu = item.owner_id || {};
    const luc = formatNgayGio(item.created_at);
    const hinh = hinhThucCua(item.effect);
    return {
      id: String(item._id),
      code: item.code,
      booking: item.booking_code || "—",
      account: chu.fullName || khach.fullName || "—",
      nguoi: khach.fullName || "—",
      email: khach.email || "—",
      phone: khach.phone || "—",
      amount: formatVnd(item.amount),
      amountNumber: Number(item.amount || 0),
      note: item.note || "—",
      when: luc.day,
      createdAt: item.created_at,
      hinh: hinh.ma,
      hinhNhan: hinh.nhan,
    };
  });
}

async function xuatDanhSach(query = {}) {
  const q = String(query.q || "").trim();
  const nguoi = q
    ? await User.find({ fullName: new RegExp(escapeRegex(q), "i"), deleted_at: null })
        .select("_id")
        .limit(40)
        .lean()
    : [];
  const filter = filterOf(query, nguoi.map((item) => item._id));
  const cot = query.sort === "amount" ? "amount" : "created_at";
  const chieu = query.dir === "asc" ? 1 : -1;
  const rows = await Ledger.find(filter)
    .sort({ [cot]: chieu })
    .limit(2000)
    .populate([
      { path: "user_id", select: "fullName email phone" },
      { path: "owner_id", select: "fullName email" },
    ])
    .select("code booking_code amount effect note created_at user_id owner_id")
    .lean();

  return rows.map((item) => {
    const luc = formatNgayGio(item.created_at);
    const hinh = hinhThucCua(item.effect);
    const khach = item.user_id || {};
    const chu = item.owner_id || {};
    return {
      code: item.code || "",
      bookingCode: item.booking_code || "—",
      time: `${luc.ngay} ${luc.gio}`,
      ownerName: chu.fullName || "—",
      customerName: khach.fullName || "—",
      phone: khach.phone || "—",
      method: hinh.nhan,
      amount: Number(item.amount || 0),
      note: item.note || "",
    };
  });
}

module.exports = { danhSach, mot, xuatDanhSach, filterOf, timQuery };
