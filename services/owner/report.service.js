const path = require("path");
const mongoose = require("mongoose");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const Booking = require("../../models/booking.model");
const Sale = require("../../models/sale.model");
const StockReceipt = require("../../models/stock-receipt.model");
const User = require("../../models/user.model");
const Voucher = require("../../models/finance.model");
const facilityService = require("./facility.service");
const cache = require("../../helpers/memory-cache");

const PDF_FONT = path.join(__dirname, "../../public/fonts/NotoSans-Regular.ttf");
const THEME = {
  teal: "0F766E",
  tealSoft: "ECFDF5",
  ink: "0F172A",
  muted: "64748B",
  line: "E2E8F0",
  soft: "F8FAFC",
  white: "FFFFFF",
  profit: "047857",
};

const VOUCHER_SCOPE_LABEL = {
  court: "Tiền sân",
  drink: "Đồ uống",
  order: "Hoá đơn",
};

const CACHE_TTL = 7 * 60 * 1000; // 7 phút
const PAID_BOOKING = ["upcoming", "completed"];

function asObjectIds(ids) {
  return [...new Set((ids || []).map((id) => String(id || "")).filter((id) => mongoose.Types.ObjectId.isValid(id)))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
}

function facilityMatch(venueIds) {
  const objectIds = asObjectIds(venueIds);
  return { $in: [...objectIds, ...objectIds.map(String)] };
}

function formatMoney(amount) {
  return `${Number(amount || 0).toLocaleString("vi-VN")}đ`;
}

function moneyRow(label, thu, chi) {
  const revenue = Number(thu || 0);
  const expense = Number(chi || 0);
  const profit = revenue - expense;
  return {
    label,
    thu: revenue,
    chi: expense,
    loi: profit,
    thuText: formatMoney(revenue),
    chiText: formatMoney(expense),
    loiText: formatMoney(profit),
  };
}

function parseDateInput(value, endOfDay = false) {
  const raw = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  if (endOfDay) return new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
}

function defaultRange() {
  const now = new Date();
  const y = now.getFullYear();
  const month = now.getMonth() + 1;
  const lastDay = new Date(Date.UTC(y, month, 0)).getUTCDate();
  return {
    dateFrom: `${y}-${String(month).padStart(2, "0")}-01`,
    dateTo: `${y}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
    year: String(y),
    month: String(month),
  };
}
function clampYear(value, fallback) {
  const parsed = Number(String(value || "").replace(/\D/g, "").slice(0, 4));
  const base = Number(fallback);
  if (!Number.isFinite(parsed) || parsed < 2020 || parsed > 2100) return base;
  return parsed;
}

//bộ lọc báo cáo (tháng quý năm)
function resolvePeriod(query = {}) {
  const defaults = defaultRange();
  const periodType = ["month", "quarter", "year"].includes(query.periodType)
    ? query.periodType
    : "month";
  const year = String(query.year || defaults.year).replace(/\D/g, "").slice(0, 4) || defaults.year;
  const quarter = Math.min(4, Math.max(1, Number(query.quarter) || 1));
  const month = Math.min(12, Math.max(1, Number(query.month) || Number(defaults.month)));
  let yearFrom = clampYear(year, defaults.year);
  let yearTo = yearFrom;
  let dateFrom = defaults.dateFrom;
  let dateTo = defaults.dateTo;

  if (periodType === "year") {
    yearFrom = clampYear(query.yearFrom || query.year, year);
    yearTo = clampYear(query.yearTo || query.year, year);
    if (yearFrom > yearTo) {
      const swap = yearFrom;
      yearFrom = yearTo;
      yearTo = swap;
    }
    // Biểu đồ cột theo năm vẫn đọc được khi không quá 12 cột.
    if (yearTo - yearFrom > 11) yearFrom = yearTo - 11;
    dateFrom = `${yearFrom}-01-01`;
    dateTo = `${yearTo}-12-31`;
  } else if (periodType === "quarter") {
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    const lastDay = new Date(Date.UTC(Number(year), endMonth, 0)).getUTCDate();
    dateFrom = `${year}-${String(startMonth).padStart(2, "0")}-01`;
    dateTo = `${year}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  } else {
    const lastDay = new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
    dateFrom = `${year}-${String(month).padStart(2, "0")}-01`;
    dateTo = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  }

  const selectedYear = periodType === "year" ? String(yearTo) : year;
  return {
    periodType,
    year: selectedYear,
    yearFrom: String(yearFrom),
    yearTo: String(yearTo),
    compareYears: periodType === "year" && yearFrom !== yearTo,
    quarter,
    month: String(month),
    dateFrom,
    dateTo,
  };
}
// bộ lọc theo tiền
function normalizeFilter(query = {}) {
  const period = resolvePeriod(query);
  const amountMin =
    query.amountMin === undefined || query.amountMin === "" ? "" : Number(query.amountMin);
  const amountMax =
    query.amountMax === undefined || query.amountMax === "" ? "" : Number(query.amountMax);
  return {
    venueId: String(query.venueId || ""),
    ...period,
    amountMin: Number.isFinite(amountMin) ? amountMin : "",
    amountMax: Number.isFinite(amountMax) ? amountMax : "",
    tab: ["overview", "customers", "products"].includes(query.tab) ? query.tab : "overview",
    run: String(query.run || "") === "1",
    expand: String(query.expand || "") === "1",
    voucherScope: "",
    q: "",
    selectedCode: "",
  };
}

function quarterOf(date) {
  return Math.floor(date.getUTCMonth() / 3) + 1;
}

async function ownerScope(ownerId, venueId) {
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venueIds = asObjectIds(venues.map((v) => v._id));
  const selected =
    venueId && venueIds.some((id) => String(id) === String(venueId)) ? String(venueId) : "";
  const scoped = selected ? asObjectIds([selected]) : venueIds;
  return { venues, venueIds: scoped, selectedVenueId: selected };
}

function amountClause(filter) {
  const range = {};
  if (Number.isFinite(filter.amountMin)) range.$gte = filter.amountMin;
  if (Number.isFinite(filter.amountMax)) range.$lte = filter.amountMax;
  if (!Object.keys(range).length) return null;
  return { amount: range };
}

/** Lọc lại theo tổng tiền sau khi load (tránh lệch kiểu dữ liệu Mongo). */
function applyAmountFilter(rows, filter) {
  const hasMin = Number.isFinite(filter.amountMin);
  const hasMax = Number.isFinite(filter.amountMax);
  if (!hasMin && !hasMax) return rows;
  return (rows || []).filter((row) => {
    const n = Number(row.amount || 0);
    if (hasMin && n < filter.amountMin) return false;
    if (hasMax && n > filter.amountMax) return false;
    return true;
  });
}

async function loadInvoices(venueIds, filter) {
  if (!venueIds.length) return [];

  const from = parseDateInput(filter.dateFrom, false);
  const to = parseDateInput(filter.dateTo, true);
  const amount = amountClause(filter);

  const bookingFilter = {
    facilityId: facilityMatch(venueIds),
    status: { $in: PAID_BOOKING },
  };
  if (from && to) {
    bookingFilter.date = {
      $gte: filter.dateFrom,
      $lte: filter.dateTo,
    };
  }
  if (amount) Object.assign(bookingFilter, amount);

  const saleFilter = {
    venueId: { $in: venueIds },
    status: "paid",
  };
  if (from && to) {
    saleFilter.paidAt = { $gte: from, $lte: to };
  }
  if (amount) Object.assign(saleFilter, amount);

  const [bookings, sales] = await Promise.all([
    Booking.find(bookingFilter)
      .populate("userId", "fullName phone role")
      .sort({ date: -1, createdAt: -1 })
      .limit(500)
      .lean(),
    Sale.find(saleFilter).sort({ paidAt: -1 }).limit(500).lean(),
  ]);

  const voucherCodes = [
    ...new Set(
      bookings
        .flatMap((b) =>
          String(b.voucherCode || "")
            .split(",")
            .map((c) => c.trim().toUpperCase())
            .filter(Boolean),
        ),
    ),
  ];
  const voucherDocs = voucherCodes.length
    ? await Voucher.find({ code: { $in: voucherCodes } })
        .select("code apply_scope name")
        .lean()
    : [];
  const voucherMap = new Map(
    voucherDocs.map((v) => [
      String(v.code).toUpperCase(),
      {
        code: v.code,
        scope: v.apply_scope || "court",
        scopeLabel: VOUCHER_SCOPE_LABEL[v.apply_scope || "court"] || v.apply_scope,
        name: v.name || "",
      },
    ]),
  );

  const bookingRows = bookings.map((b) => {
    const user = b.userId || {};
    const customerLabel =
      String(b.guestName || "").trim() ||
      String(user.fullName || "").trim() ||
      "Khách";
    const codes = String(b.voucherCode || "")
      .split(",")
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
    const vouchers = codes.map((code) => voucherMap.get(code) || {
      code,
      scope: "court",
      scopeLabel: "Tiền sân",
      name: "",
    });
    const rawDrink =
      Number(b.drinkTotal || 0) ||
      (b.drinks || []).reduce(
        (sum, d) => sum + Number(d.price || 0) * Number(d.qty || 0),
        0,
      );
    const totalAmount = Number(b.amount || 0);
    const discountAmount = Number(b.discount || 0);
    const isDrinkOnlyVoucher =
      vouchers.length > 0 && vouchers.every((v) => v.scope === "drink");
    let courtAmount = 0;
    let drinkAmount = 0;
    if (rawDrink <= 0) {
      courtAmount = totalAmount;
      drinkAmount = 0;
    } else if (isDrinkOnlyVoucher) {
      drinkAmount = Math.max(0, Math.min(totalAmount, rawDrink - discountAmount));
      courtAmount = Math.max(0, totalAmount - drinkAmount);
    } else {
      courtAmount = Math.max(
        0,
        Math.min(totalAmount, Number(b.courtPrice || 0) - discountAmount),
      );
      drinkAmount = Math.max(0, totalAmount - courtAmount);
    }
    return {
      code: b.code,
      type: "booking",
      typeLabel: "Đặt sân",
      date: b.date,
      customer: customerLabel,
      phone: String(b.guestPhone || user.phone || "").trim(),
      venue: b.facilityName || "",
      amount: totalAmount,
      amountText: formatMoney(totalAmount),
      courtAmount,
      drinkAmount,
      discount: discountAmount,
      discountText: formatMoney(discountAmount),
      voucherCode: codes.join(", ") || "",
      vouchers,
      voucherScopes: [...new Set(vouchers.map((v) => v.scope))],
      staffId: "",
      staffName: "Hệ thống / App",
      lines: [
        {
          name: `${b.courtName || "Sân"} (${b.time || ""})`,
          qty: 1,
          price: Number(b.courtPrice || 0),
          lineTotal: Number(b.courtPrice || 0),
        },
        ...(b.drinks || []).map((d) => ({
          name: d.name,
          qty: Number(d.qty || 0),
          price: Number(d.price || 0),
          lineTotal: Number(d.price || 0) * Number(d.qty || 0),
          drinkId: d.drinkId ? String(d.drinkId) : "",
        })),
      ],
      paidAt: b.paidAt || b.createdAt,
    };
  });

  const saleRows = sales.map((s) => ({
    code: s.code,
    type: "sale",
    typeLabel: "Bán nước",
    date: s.paidAt ? s.paidAt.toISOString().slice(0, 10) : "",
    customer: s.guestName || "Khách",
    phone: s.guestPhone || "",
    venue: s.venueName || "",
    amount: Number(s.amount || 0),
    amountText: formatMoney(s.amount),
    courtAmount: 0,
    drinkAmount: Number(s.amount || 0),
    discount: 0,
    discountText: formatMoney(0),
    voucherCode: "",
    vouchers: [],
    voucherScopes: [],
    staffId: s.createdBy ? String(s.createdBy) : "",
    staffName: "",
    lines: (s.items || []).map((item) => ({
      name: item.name,
      qty: Number(item.qty || 0),
      price: Number(item.price || 0),
      lineTotal: Number(item.lineTotal || 0),
      drinkId: item.drinkId ? String(item.drinkId) : "",
    })),
    paidAt: s.paidAt || s.createdAt,
  }));

  const staffIds = [...new Set(saleRows.map((r) => r.staffId).filter(Boolean))];
  const staffUsers = staffIds.length
    ? await User.find({ _id: { $in: staffIds } }).select("fullName email").lean()
    : [];
  const staffMap = new Map(staffUsers.map((u) => [String(u._id), u.fullName || u.email || "NV"]));
  saleRows.forEach((row) => {
    row.staffName = staffMap.get(row.staffId) || "Nhân viên";
  });

  let rows = [...bookingRows, ...saleRows].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (filter.voucherScope === "none") {
    rows = rows.filter((row) => !row.vouchers.length);
  } else if (filter.voucherScope) {
    rows = rows.filter((row) => row.voucherScopes.includes(filter.voucherScope));
  }
  return rows;
}

async function loadExpense(venueIds, filter) {
  if (!venueIds.length) return { total: 0, receiptCount: 0 };
  const from = parseDateInput(filter.dateFrom, false);
  const to = parseDateInput(filter.dateTo, true);
  const find = {
    venueId: { $in: venueIds },
    status: "received",
  };
  if (from && to) find.receivedAt = { $gte: from, $lte: to };
  const rows = await StockReceipt.find(find).select("amount receivedAt").lean();
  return {
    total: rows.reduce((sum, row) => sum + Number(row.amount || 0), 0),
    receiptCount: rows.length,
  };
}

function summarizeInvoiceBreakdown(invoices, year = null) {
  const courtByQ = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const drinkByQ = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let courtTotal = 0;
  let drinkTotal = 0;
  let courtBookingCount = 0;
  let drinkSaleCount = 0;
  let drinkBookingCount = 0;

  (invoices || []).forEach((inv) => {
    const d = inv.paidAt ? new Date(inv.paidAt) : parseDateInput(inv.date);
    if (year !== null && (!d || d.getUTCFullYear() !== Number(year))) return;
    const q = d ? quarterOf(d) : 1;
    const cAmt = Number(inv.courtAmount || 0);
    const dAmt = Number(inv.drinkAmount || 0);
    courtByQ[q] = (courtByQ[q] || 0) + cAmt;
    drinkByQ[q] = (drinkByQ[q] || 0) + dAmt;
    courtTotal += cAmt;
    drinkTotal += dAmt;
    if (inv.type === "booking") {
      courtBookingCount += 1;
      if (dAmt > 0) drinkBookingCount += 1;
    } else if (inv.type === "sale") {
      drinkSaleCount += 1;
    }
  });

  const drinkNote =
    drinkBookingCount > 0
      ? `${drinkSaleCount} phiếu bán lẻ · ${drinkBookingCount} đơn đặt kèm sân`
      : `${drinkSaleCount} phiếu bán nước`;

  return {
    courtByQ,
    drinkByQ,
    courtTotal,
    drinkTotal,
    courtBookingCount,
    drinkSaleCount,
    drinkBookingCount,
    courtNote: `${courtBookingCount} đơn đặt sân`,
    drinkNote,
  };
}

function buildQuarterMatrix(year, invoices, expensesByQuarter) {
  const revenue = { 1: 0, 2: 0, 3: 0, 4: 0 };
  invoices.forEach((inv) => {
    const d = inv.paidAt ? new Date(inv.paidAt) : parseDateInput(inv.date);
    if (!d || d.getUTCFullYear() !== Number(year)) return;
    revenue[quarterOf(d)] += Number(inv.amount || 0);
  });
  const br = summarizeInvoiceBreakdown(invoices, year);
  const expense = { 1: 0, 2: 0, 3: 0, 4: 0, receiptCount: 0, ...expensesByQuarter };
  const thu = {
    label: "Tổng thu (hóa đơn)",
    q1: revenue[1],
    q2: revenue[2],
    q3: revenue[3],
    q4: revenue[4],
    total: revenue[1] + revenue[2] + revenue[3] + revenue[4],
    details: [
      {
        key: "court",
        label: "Tiền sân",
        note: br.courtNote,
        q1: br.courtByQ[1],
        q2: br.courtByQ[2],
        q3: br.courtByQ[3],
        q4: br.courtByQ[4],
        total: br.courtTotal,
      },
      {
        key: "drink",
        label: "Tiền nước",
        note: br.drinkNote,
        q1: br.drinkByQ[1],
        q2: br.drinkByQ[2],
        q3: br.drinkByQ[3],
        q4: br.drinkByQ[4],
        total: br.drinkTotal,
      },
    ],
  };
  const chi = {
    label: "Tổng chi (nhập hàng)",
    q1: expense[1],
    q2: expense[2],
    q3: expense[3],
    q4: expense[4],
    total: expense[1] + expense[2] + expense[3] + expense[4],
    details: [
      {
        key: "court",
        label: "Tiền sân",
        note: "Chi phí nhập sân (0đ)",
        q1: 0,
        q2: 0,
        q3: 0,
        q4: 0,
        total: 0,
      },
      {
        key: "drink",
        label: "Tiền nước",
        note: `${Number(expense.receiptCount || 0)} phiếu nhập kho nước`,
        q1: expense[1],
        q2: expense[2],
        q3: expense[3],
        q4: expense[4],
        total: expense[1] + expense[2] + expense[3] + expense[4],
      },
    ],
  };
  const profit = {
    label: "Lợi nhuận",
    q1: thu.q1 - chi.q1,
    q2: thu.q2 - chi.q2,
    q3: thu.q3 - chi.q3,
    q4: thu.q4 - chi.q4,
    total: thu.total - chi.total,
  };
  return { mode: "year", thu, chi, profit, year: Number(year), focusQuarter: null };
}

/** Ma trận chỉ 1 quý (hoặc 1 kỳ ngày) — không đổ cả năm. */
function buildFocusedMatrix(filter, invoices, expenseTotal, receiptCount = 0) {
  const revenue = invoices.reduce((sum, inv) => sum + Number(inv.amount || 0), 0);
  const expense = Number(expenseTotal || 0);
  const profit = revenue - expense;
  const br = summarizeInvoiceBreakdown(invoices, null);
  if (filter.periodType === "quarter") {
    const q = Number(filter.quarter) || 1;
    const courtDetail = {
      key: "court",
      label: "Tiền sân",
      note: br.courtNote,
      q1: 0,
      q2: 0,
      q3: 0,
      q4: 0,
      total: br.courtTotal,
    };
    const drinkDetail = {
      key: "drink",
      label: "Tiền nước",
      note: br.drinkNote,
      q1: 0,
      q2: 0,
      q3: 0,
      q4: 0,
      total: br.drinkTotal,
    };
    courtDetail[`q${q}`] = br.courtTotal;
    drinkDetail[`q${q}`] = br.drinkTotal;

    const expCourtDetail = {
      key: "court",
      label: "Tiền sân",
      note: "Chi phí nhập sân (0đ)",
      q1: 0,
      q2: 0,
      q3: 0,
      q4: 0,
      total: 0,
    };
    const expDrinkDetail = {
      key: "drink",
      label: "Tiền nước",
      note: `${Number(receiptCount || 0)} phiếu nhập kho nước`,
      q1: 0,
      q2: 0,
      q3: 0,
      q4: 0,
      total: expense,
    };
    expDrinkDetail[`q${q}`] = expense;

    const thu = {
      label: "Tổng thu (hóa đơn)",
      q1: 0,
      q2: 0,
      q3: 0,
      q4: 0,
      total: revenue,
      details: [courtDetail, drinkDetail],
    };
    const chi = {
      label: "Tổng chi (nhập hàng)",
      q1: 0,
      q2: 0,
      q3: 0,
      q4: 0,
      total: expense,
      details: [expCourtDetail, expDrinkDetail],
    };
    const ln = { label: "Lợi nhuận", q1: 0, q2: 0, q3: 0, q4: 0, total: profit };
    thu[`q${q}`] = revenue;
    chi[`q${q}`] = expense;
    ln[`q${q}`] = profit;
    return {
      mode: "quarter",
      year: Number(filter.year),
      focusQuarter: q,
      thu,
      chi,
      profit: ln,
    };
  }
  return {
    mode: "period",
    year: Number(filter.year),
    focusQuarter: null,
    periodLabel: `${filter.dateFrom} → ${filter.dateTo}`,
    thu: {
      label: "Tổng thu (hóa đơn)",
      total: revenue,
      details: [
        {
          key: "court",
          label: "Tiền sân",
          note: br.courtNote,
          total: br.courtTotal,
        },
        {
          key: "drink",
          label: "Tiền nước",
          note: br.drinkNote,
          total: br.drinkTotal,
        },
      ],
    },
    chi: {
      label: "Tổng chi (nhập hàng)",
      total: expense,
      details: [
        {
          key: "court",
          label: "Tiền sân",
          note: "Chi phí nhập sân (0đ)",
          total: 0,
        },
        {
          key: "drink",
          label: "Tiền nước",
          note: `${Number(receiptCount || 0)} phiếu nhập kho nước`,
          total: expense,
        },
      ],
    },
    profit: { label: "Lợi nhuận", total: profit },
  };
}

async function expensesByQuarter(venueIds, year) {
  const from = new Date(Date.UTC(Number(year), 0, 1));
  const to = new Date(Date.UTC(Number(year), 11, 31, 23, 59, 59, 999));
  const rows = await StockReceipt.find({
    venueId: { $in: venueIds },
    status: "received",
    receivedAt: { $gte: from, $lte: to },
  })
    .select("amount receivedAt")
    .lean();
  const map = { 1: 0, 2: 0, 3: 0, 4: 0, receiptCount: rows.length };
  rows.forEach((row) => {
    const d = new Date(row.receivedAt);
    map[quarterOf(d)] += Number(row.amount || 0);
  });
  return map;
}

function groupByProduct(invoices, year) {
  const map = new Map();
  invoices.forEach((inv) => {
    const d = inv.paidAt ? new Date(inv.paidAt) : parseDateInput(inv.date);
    if (!d || d.getUTCFullYear() !== Number(year)) return;
    const q = quarterOf(d);
    (inv.lines || []).forEach((line) => {
      const isDrink = Boolean(line.drinkId) || inv.type === "sale";
      if (!isDrink && inv.type === "booking") return;
      const key = line.drinkId || line.name || "sp";
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: line.name || "Sản phẩm",
          q1: 0,
          q2: 0,
          q3: 0,
          q4: 0,
          total: 0,
        });
      }
      const row = map.get(key);
      const add = Number(line.lineTotal || 0);
      row[`q${q}`] += add;
      row.total += add;
    });
  });
  const rows = [...map.values()].sort((a, b) => b.total - a.total);
  const all = {
    id: "all",
    name: "Tất cả",
    q1: 0,
    q2: 0,
    q3: 0,
    q4: 0,
    total: 0,
  };
  rows.forEach((row) => {
    all.q1 += row.q1;
    all.q2 += row.q2;
    all.q3 += row.q3;
    all.q4 += row.q4;
    all.total += row.total;
  });
  return { year: Number(year), rows, all };
}

function groupCustomersPeriod(invoices) {
  const map = new Map();
  invoices.forEach((inv) => {
    const key = `${inv.customer}|${inv.phone}`.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        id: key,
        name: inv.customer || "Khách",
        phone: inv.phone || "",
        total: 0,
      });
    }
    map.get(key).total += Number(inv.amount || 0);
  });
  const rows = [...map.values()].sort((a, b) => b.total - a.total);
  const all = {
    id: "all",
    name: "TẤT CẢ",
    phone: "",
    total: rows.reduce((sum, row) => sum + row.total, 0),
  };
  return { rows, all, totalCount: rows.length };
}

function groupProductsPeriod(invoices) {
  const map = new Map();
  invoices.forEach((inv) => {
    (inv.lines || []).forEach((line) => {
      const isDrink = Boolean(line.drinkId) || inv.type === "sale";
      if (!isDrink && inv.type === "booking") return;
      const key = line.drinkId || line.name || "sp";
      if (!map.has(key)) {
        map.set(key, { id: key, name: line.name || "Sản phẩm", total: 0 });
      }
      map.get(key).total += Number(line.lineTotal || 0);
    });
  });
  const rows = [...map.values()].sort((a, b) => b.total - a.total);
  const all = {
    id: "all",
    name: "Tất cả",
    total: rows.reduce((sum, row) => sum + row.total, 0),
  };
  return { rows, all, totalCount: rows.length };
}

function addDayBucket(map, year, month, day, total) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return;
  const key = `${y}-${m}-${d}`;
  map.set(key, (map.get(key) || 0) + Number(total || 0));
}

function sumDays(map, year, month, fromDay, toDay) {
  let total = 0;
  for (let day = fromDay; day <= toDay; day += 1) {
    total += map.get(`${year}-${month}-${day}`) || 0;
  }
  return total;
}

function sumMonth(map, year, month) {
  return sumDays(map, year, month, 1, 31);
}

function sumYear(map, year) {
  let total = 0;
  for (let month = 1; month <= 12; month += 1) total += sumMonth(map, year, month);
  return total;
}

function withTotal(rows) {
  const thu = rows.reduce((sum, row) => sum + row.thu, 0);
  const chi = rows.reduce((sum, row) => sum + row.chi, 0);
  return rows.concat([moneyRow("Tổng cộng", thu, chi)]);
}

/**
 * Bảng kỳ + biểu đồ bám bộ lọc: một năm → 4 quý, nhiều năm → mỗi cột một năm,
 * quý → 3 tháng, tháng → từng ngày trong tháng.
 */
async function loadFinanceBoard(venueIds, filter) {
  const fromStr = filter.dateFrom;
  const toStr = filter.dateTo;
  const from = parseDateInput(fromStr, false);
  const to = parseDateInput(toStr, true);
  const revenue = new Map();
  const expense = new Map();

  const amount = {};
  if (Number.isFinite(filter.amountMin)) amount.$gte = filter.amountMin;
  if (Number.isFinite(filter.amountMax)) amount.$lte = filter.amountMax;
  const amountMatch = Object.keys(amount).length ? { amount } : {};

  if (venueIds.length && from && to) {
    const [bookingAgg, saleAgg, expenseAgg] = await Promise.all([
      Booking.aggregate([
        {
          $match: {
            facilityId: facilityMatch(venueIds),
            status: { $in: PAID_BOOKING },
            date: { $gte: fromStr, $lte: toStr },
            ...amountMatch,
          },
        },
        {
          $project: {
            amount: { $ifNull: ["$amount", 0] },
            y: { $toInt: { $substrBytes: ["$date", 0, 4] } },
            m: { $toInt: { $substrBytes: ["$date", 5, 2] } },
            d: { $toInt: { $substrBytes: ["$date", 8, 2] } },
          },
        },
        { $group: { _id: { y: "$y", m: "$m", d: "$d" }, total: { $sum: "$amount" } } },
      ]),
      Sale.aggregate([
        {
          $match: {
            venueId: { $in: venueIds },
            status: "paid",
            paidAt: { $gte: from, $lte: to },
            ...amountMatch,
          },
        },
        {
          $group: {
            _id: {
              y: { $year: "$paidAt" },
              m: { $month: "$paidAt" },
              d: { $dayOfMonth: "$paidAt" },
            },
            total: { $sum: { $ifNull: ["$amount", 0] } },
          },
        },
      ]),
      StockReceipt.aggregate([
        {
          $match: {
            venueId: { $in: venueIds },
            status: "received",
            receivedAt: { $gte: from, $lte: to },
          },
        },
        {
          $group: {
            _id: {
              y: { $year: "$receivedAt" },
              m: { $month: "$receivedAt" },
              d: { $dayOfMonth: "$receivedAt" },
            },
            total: { $sum: { $ifNull: ["$amount", 0] } },
          },
        },
      ]),
    ]);
    const take = (map, row) => addDayBucket(map, row._id.y, row._id.m, row._id.d, row.total);
    bookingAgg.forEach((row) => take(revenue, row));
    saleAgg.forEach((row) => take(revenue, row));
    expenseAgg.forEach((row) => take(expense, row));
  }

  const y = Number(filter.year) || new Date().getFullYear();
  let title = "Theo kỳ đã chọn";
  let rows = [];

  if (filter.periodType === "year" && filter.compareYears) {
    const fromY = Number(filter.yearFrom);
    const toY = Number(filter.yearTo);
    title = `Theo năm, ${fromY} → ${toY}`;
    for (let year = fromY; year <= toY; year += 1) {
      const row = moneyRow(String(year), sumYear(revenue, year), sumYear(expense, year));
      row.chartLabel = String(year);
      rows.push(row);
    }
  } else if (filter.periodType === "year") {
    title = `Theo quý, năm ${y}`;
    rows = [1, 2, 3, 4].map((q) => {
      const start = (q - 1) * 3 + 1;
      let thu = 0;
      let chi = 0;
      for (let month = start; month < start + 3; month += 1) {
        thu += sumMonth(revenue, y, month);
        chi += sumMonth(expense, y, month);
      }
      const row = moneyRow(`Quý ${q}`, thu, chi);
      row.chartLabel = `Q${q}`;
      return row;
    });
  } else if (filter.periodType === "quarter") {
    const q = Number(filter.quarter) || 1;
    const start = (q - 1) * 3 + 1;
    title = `Theo tháng, quý ${q}/${y}`;
    rows = [0, 1, 2].map((offset) => {
      const month = start + offset;
      const row = moneyRow(`Tháng ${month}`, sumMonth(revenue, y, month), sumMonth(expense, y, month));
      row.chartLabel = `T${month}`;
      return row;
    });
  } else {
    const m = Number(filter.month) || 1;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    title = `Theo ngày, tháng ${m}/${y}`;
    rows = Array.from({ length: last }, (_, index) => {
      const day = index + 1;
      const label = `${String(day).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
      const row = moneyRow(
        label,
        sumDays(revenue, y, m, day, day),
        sumDays(expense, y, m, day, day),
      );
      row.chartLabel = String(day);
      return row;
    });
  }

  const tableRows = withTotal(rows);
  return {
    title,
    year: y,
    rows: tableRows,
    chart: rows.map((row) => ({
      label: row.chartLabel || row.label,
      thu: row.thu,
      chi: row.chi,
      loi: row.loi,
    })),
  };
}

async function buildReport(ownerId, query) {
  const filter = normalizeFilter(query);
  const { venues, venueIds, selectedVenueId } = await ownerScope(ownerId, filter.venueId);
  const base = {
    filter: { ...filter, venueId: selectedVenueId },
    venues: venues.map((v) => ({ _id: String(v._id), name: v.name })),
    hasResults: false,
    summary: {
      invoiceCount: 0,
      revenue: 0,
      revenueText: formatMoney(0),
      expense: 0,
      expenseText: formatMoney(0),
      profit: 0,
      profitText: formatMoney(0),
    },
    quarterMatrix: {
      mode: "year",
      year: Number(filter.year),
      focusQuarter: null,
      thu: { label: "Tổng thu (hóa đơn)", q1: 0, q2: 0, q3: 0, q4: 0, total: 0 },
      chi: { label: "Tổng chi (nhập hàng)", q1: 0, q2: 0, q3: 0, q4: 0, total: 0 },
      profit: { label: "Lợi nhuận", q1: 0, q2: 0, q3: 0, q4: 0, total: 0 },
    },
    customerStats: { rows: [], all: { name: "TẤT CẢ", phone: "", total: 0 }, totalCount: 0 },
    productStats: { rows: [], all: { name: "Tất cả", total: 0 }, totalCount: 0, showQuarters: false },
    periodLabel: `${filter.dateFrom} → ${filter.dateTo}`,
    financeBoard: null,
  };

  if (!filter.run) return base;

  const cacheKey = `owner:report:v9:${ownerId}:${JSON.stringify(filter)}`;
  return cache.remember(cacheKey, CACHE_TTL, async () => {
    const yearNum = Number(filter.year);
    const singleYear = filter.periodType === "year" && !filter.compareYears;
    const [rawInvoices, expenseResult, financeBoard] = await Promise.all([
      loadInvoices(venueIds, filter),
      singleYear
        ? expensesByQuarter(venueIds, yearNum)
        : loadExpense(venueIds, filter),
      loadFinanceBoard(venueIds, filter),
    ]);
    const quarterExpense = singleYear
      ? expenseResult
      : { 1: 0, 2: 0, 3: 0, 4: 0, receiptCount: Number(expenseResult?.receiptCount || 0) };
    let rangeExpense = singleYear
      ? (quarterExpense[1] || 0) +
        (quarterExpense[2] || 0) +
        (quarterExpense[3] || 0) +
        (quarterExpense[4] || 0)
      : Number(expenseResult?.total ?? expenseResult ?? 0);
    const rangeReceiptCount = Number(
      (singleYear ? quarterExpense.receiptCount : expenseResult?.receiptCount) || 0,
    );

    const invoices = applyAmountFilter(rawInvoices, filter);
    let rangeRevenue = invoices.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    if (filter.compareYears) {
      const totalRow = (financeBoard.rows || []).find((row) => row.label === "Tổng cộng");
      if (totalRow) {
        rangeRevenue = Number(totalRow.thu || 0);
        rangeExpense = Number(totalRow.chi || 0);
      }
    }
    const br = summarizeInvoiceBreakdown(
      invoices,
      singleYear ? yearNum : null,
    );

    let quarterMatrix;
    if (singleYear) {
      quarterMatrix = buildQuarterMatrix(yearNum, invoices, quarterExpense);
    } else {
      quarterMatrix = buildFocusedMatrix(filter, invoices, rangeExpense, rangeReceiptCount);
    }

    const productStats = singleYear
      ? (() => {
          const byQuarter = groupByProduct(invoices, yearNum);
          return {
            rows: byQuarter.rows,
            all: byQuarter.all,
            totalCount: byQuarter.rows.length,
            showQuarters: true,
            year: yearNum,
          };
        })()
      : { ...groupProductsPeriod(invoices), showQuarters: false };

    return {
      ...base,
      hasResults: true,
      summary: {
        invoiceCount: invoices.length,
        revenue: rangeRevenue,
        revenueText: formatMoney(rangeRevenue),
        courtRevenue: br.courtTotal,
        courtRevenueText: formatMoney(br.courtTotal),
        courtNote: br.courtNote,
        drinkRevenue: br.drinkTotal,
        drinkRevenueText: formatMoney(br.drinkTotal),
        drinkNote: br.drinkNote,
        expense: rangeExpense,
        expenseText: formatMoney(rangeExpense),
        courtExpense: 0,
        courtExpenseText: formatMoney(0),
        drinkExpense: rangeExpense,
        drinkExpenseText: formatMoney(rangeExpense),
        receiptCount: rangeReceiptCount,
        profit: rangeRevenue - rangeExpense,
        profitText: formatMoney(rangeRevenue - rangeExpense),
      },
      quarterMatrix,
      financeBoard,
      customerStats: groupCustomersPeriod(invoices),
      productStats,
      periodLabel:
        filter.periodType === "year"
          ? filter.compareYears
            ? `Năm ${filter.yearFrom} → ${filter.yearTo}`
            : `Năm ${filter.year}`
          : filter.periodType === "quarter"
            ? `Quý ${filter.quarter}/${filter.year}`
            : `Tháng ${filter.month}/${filter.year}`,
    };
  });
}

function venueLabel(data) {
  if (!data.filter.venueId) return "Tất cả cơ sở";
  const found = (data.venues || []).find((v) => String(v._id) === String(data.filter.venueId));
  return found?.name || "Cơ sở đã chọn";
}

function amountRangeLabel(filter) {
  const hasMin = Number.isFinite(filter.amountMin);
  const hasMax = Number.isFinite(filter.amountMax);
  if (!hasMin && !hasMax) return "Không giới hạn";
  if (hasMin && hasMax) return `${formatMoney(filter.amountMin)} → ${formatMoney(filter.amountMax)}`;
  if (hasMin) return `Từ ${formatMoney(filter.amountMin)}`;
  return `Đến ${formatMoney(filter.amountMax)}`;
}

function paintExcelHeader(row, cols) {
  for (let i = 1; i <= cols; i += 1) {
    const cell = row.getCell(i);
    cell.font = { bold: true, color: { argb: `FF${THEME.white}` }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${THEME.teal}` } };
    cell.alignment = { vertical: "middle", horizontal: i === 1 ? "left" : "right" };
    cell.border = {
      top: { style: "thin", color: { argb: `FF${THEME.teal}` } },
      bottom: { style: "thin", color: { argb: `FF${THEME.teal}` } },
      left: { style: "thin", color: { argb: `FF${THEME.teal}` } },
      right: { style: "thin", color: { argb: `FF${THEME.teal}` } },
    };
  }
  row.height = 22;
}

function paintExcelMoney(cell, value, { bold = false, profit = false } = {}) {
  cell.value = Number(value || 0);
  cell.numFmt = '#,##0"đ"';
  cell.font = {
    bold,
    color: { argb: `FF${profit ? THEME.profit : THEME.ink}` },
    size: 11,
  };
  cell.alignment = { horizontal: "right", vertical: "middle" };
}

function paintExcelStripe(row, cols, index) {
  if (index % 2 !== 1) return;
  for (let i = 1; i <= cols; i += 1) {
    row.getCell(i).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${THEME.soft}` },
    };
  }
}

function paintExcelTotal(row, cols) {
  for (let i = 1; i <= cols; i += 1) {
    const cell = row.getCell(i);
    cell.font = { ...(cell.font || {}), bold: true, color: { argb: `FF${THEME.teal}` } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${THEME.tealSoft}` },
    };
  }
}

function autoWidth(sheet, widths) {
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
}

function writeExcelBanner(sheet, title, metaRows, colCount) {
  sheet.mergeCells(1, 1, 1, colCount);
  const brand = sheet.getCell(1, 1);
  brand.value = "SPORTZONE";
  brand.font = { bold: true, size: 12, color: { argb: `FF${THEME.white}` } };
  brand.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${THEME.teal}` } };
  brand.alignment = { vertical: "middle", horizontal: "left" };
  sheet.getRow(1).height = 24;

  sheet.mergeCells(2, 1, 2, colCount);
  const heading = sheet.getCell(2, 1);
  heading.value = title;
  heading.font = { bold: true, size: 16, color: { argb: `FF${THEME.ink}` } };
  heading.alignment = { vertical: "middle", horizontal: "left" };
  sheet.getRow(2).height = 28;

  metaRows.forEach((pair, idx) => {
    const r = 3 + idx;
    sheet.getCell(r, 1).value = pair[0];
    sheet.getCell(r, 1).font = { bold: true, color: { argb: `FF${THEME.muted}` }, size: 10 };
    sheet.mergeCells(r, 2, r, colCount);
    sheet.getCell(r, 2).value = pair[1];
    sheet.getCell(r, 2).font = { color: { argb: `FF${THEME.ink}` }, size: 11 };
  });
  return 3 + metaRows.length;
}

function appendFinanceTable(sheet, startRow, title, headers, rows) {
  let rowIdx = startRow;
  sheet.mergeCells(rowIdx, 1, rowIdx, 4);
  sheet.getCell(rowIdx, 1).value = title;
  sheet.getCell(rowIdx, 1).font = { bold: true, size: 13, color: { argb: `FF${THEME.ink}` } };
  rowIdx += 1;
  const header = sheet.getRow(rowIdx);
  headers.forEach((label, i) => {
    header.getCell(i + 1).value = label;
  });
  paintExcelHeader(header, 4);
  (rows || []).forEach((item, index) => {
    rowIdx += 1;
    const row = sheet.getRow(rowIdx);
    const isTotal = item.label === "Tổng cộng";
    row.getCell(1).value = item.label;
    row.getCell(1).font = { bold: isTotal, color: { argb: `FF${THEME.ink}` } };
    paintExcelMoney(row.getCell(2), item.thu, { bold: isTotal });
    paintExcelMoney(row.getCell(3), item.chi, { bold: isTotal });
    paintExcelMoney(row.getCell(4), item.loi, { bold: true, profit: true });
    if (isTotal) paintExcelTotal(row, 4);
    else paintExcelStripe(row, 4, index);
  });
  return rowIdx;
}

function writeFinanceWorkbook(data) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SportZone";
  wb.created = new Date();
  const fb = data.financeBoard || { title: "Theo kỳ đã chọn", year: data.filter.year, rows: [] };
  const sheet = wb.addWorksheet("Báo cáo tài chính", {
    views: [{ state: "frozen", ySplit: 7 }],
  });
  autoWidth(sheet, [22, 20, 20, 20]);
  const meta = [
    [
      "Năm",
      data.filter?.compareYears
        ? `${data.filter.yearFrom} → ${data.filter.yearTo}`
        : String(fb.year || ""),
    ],
    ["Cơ sở", venueLabel(data)],
    ["Xuất lúc", new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })],
  ];
  let rowIdx = writeExcelBanner(sheet, fb.title || `Báo cáo năm ${fb.year}`, meta, 4);
  rowIdx += 2;
  appendFinanceTable(
    sheet,
    rowIdx,
    fb.title || "Theo kỳ",
    ["Kỳ", "Tổng thu", "Tổng chi", "Lợi nhuận"],
    fb.rows,
  );
  return wb;
}

async function exportExcel(ownerId, query) {
  const data = await buildReport(ownerId, { ...query, run: "1" });
  if (String(query.bang || "") === "finance") {
    const wb = writeFinanceWorkbook(data);
    const buffer = await wb.xlsx.writeBuffer();
    return {
      filename: `bao-cao-tai-chinh-${data.financeBoard?.year || data.filter.year}.xlsx`,
      buffer: Buffer.from(buffer),
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = "SportZone";
  wb.created = new Date();
  const meta = [
    ["Kỳ báo cáo", data.periodLabel],
    ["Cơ sở", venueLabel(data)],
    ["Khoảng tổng tiền", amountRangeLabel(data.filter)],
    ["Xuất lúc", new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })],
  ];

  // --- Sheet tổng quan ---
  const overview = wb.addWorksheet("Tổng hợp quý", {
    views: [{ state: "frozen", ySplit: 12 }],
  });
  autoWidth(overview, [28, 16, 16, 16, 16, 18]);
  let rowIdx = writeExcelBanner(overview, "Báo cáo tài chính · Tổng hợp quý", meta, 6);

  rowIdx += 1;
  overview.mergeCells(rowIdx, 1, rowIdx, 6);
  overview.getCell(rowIdx, 1).value = "Chỉ số nhanh";
  overview.getCell(rowIdx, 1).font = { bold: true, size: 12, color: { argb: `FF${THEME.teal}` } };

  rowIdx += 1;
  const summaryHeader = overview.getRow(rowIdx);
  ["Kỳ", "Số hóa đơn", "Tổng thu", "Tổng chi", "Lợi nhuận", ""].forEach((label, i) => {
    summaryHeader.getCell(i + 1).value = label;
  });
  paintExcelHeader(summaryHeader, 5);

  rowIdx += 1;
  const summaryRow = overview.getRow(rowIdx);
  summaryRow.getCell(1).value = data.periodLabel;
  summaryRow.getCell(1).font = { bold: true, color: { argb: `FF${THEME.ink}` } };
  summaryRow.getCell(2).value = data.summary.invoiceCount;
  summaryRow.getCell(2).alignment = { horizontal: "right" };
  paintExcelMoney(summaryRow.getCell(3), data.summary.revenue);
  paintExcelMoney(summaryRow.getCell(4), data.summary.expense);
  paintExcelMoney(summaryRow.getCell(5), data.summary.profit, { bold: true, profit: true });
  summaryRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: `FF${THEME.tealSoft}` },
  };

  rowIdx += 2;
  const qm = data.quarterMatrix || {};
  const matrixTitle =
    qm.mode === "quarter"
      ? `Tổng hợp · quý ${qm.focusQuarter}/${qm.year}`
      : qm.mode === "period"
        ? `Tổng hợp · ${qm.periodLabel || data.periodLabel}`
        : `Tổng hợp thu / chi / lợi nhuận · năm ${qm.year}`;
  overview.mergeCells(rowIdx, 1, rowIdx, 6);
  overview.getCell(rowIdx, 1).value = matrixTitle;
  overview.getCell(rowIdx, 1).font = { bold: true, size: 12, color: { argb: `FF${THEME.teal}` } };

  if (qm.mode === "period") {
    rowIdx += 1;
    const pHeader = overview.getRow(rowIdx);
    ["Khoản mục", "Số tiền"].forEach((label, i) => {
      pHeader.getCell(i + 1).value = label;
    });
    paintExcelHeader(pHeader, 2);
    [qm.thu, qm.chi, qm.profit].forEach((item, index) => {
      rowIdx += 1;
      const row = overview.getRow(rowIdx);
      row.getCell(1).value = item.label;
      paintExcelMoney(row.getCell(2), item.total, {
        bold: true,
        profit: item === qm.profit,
      });
      paintExcelStripe(row, 2, index);
      if (item === qm.profit) paintExcelTotal(row, 2);
      (item.details || []).forEach((d) => {
        rowIdx += 1;
        const subRow = overview.getRow(rowIdx);
        subRow.getCell(1).value = `   • ${d.label}${d.note ? ` (${d.note})` : ""}`;
        subRow.getCell(1).font = { color: { argb: `FF${THEME.muted}` }, size: 10 };
        paintExcelMoney(subRow.getCell(2), d.total);
      });
    });
  } else if (qm.mode === "quarter") {
    const qKey = `q${qm.focusQuarter || 1}`;
    rowIdx += 1;
    const qHeader = overview.getRow(rowIdx);
    [`Năm ${qm.year}`, `Quý ${qm.focusQuarter}`, "Tổng"].forEach((label, i) => {
      qHeader.getCell(i + 1).value = label;
    });
    paintExcelHeader(qHeader, 3);
    [qm.thu, qm.chi, qm.profit].forEach((item, index) => {
      rowIdx += 1;
      const row = overview.getRow(rowIdx);
      row.getCell(1).value = item.label;
      paintExcelMoney(row.getCell(2), item[qKey] || 0, { bold: true, profit: item === qm.profit });
      paintExcelMoney(row.getCell(3), item.total, { bold: true, profit: item === qm.profit });
      paintExcelStripe(row, 3, index);
      if (item === qm.profit) paintExcelTotal(row, 3);
      (item.details || []).forEach((d) => {
        rowIdx += 1;
        const subRow = overview.getRow(rowIdx);
        subRow.getCell(1).value = `   • ${d.label}${d.note ? ` (${d.note})` : ""}`;
        subRow.getCell(1).font = { color: { argb: `FF${THEME.muted}` }, size: 10 };
        paintExcelMoney(subRow.getCell(2), d[qKey] || 0);
        paintExcelMoney(subRow.getCell(3), d.total);
      });
    });
  } else {
    rowIdx += 1;
    const qHeader = overview.getRow(rowIdx);
    [`Năm ${qm.year}`, "Q1", "Q2", "Q3", "Q4", "Tổng"].forEach((label, i) => {
      qHeader.getCell(i + 1).value = label;
    });
    paintExcelHeader(qHeader, 6);
    [qm.thu, qm.chi, qm.profit].forEach((item, index) => {
      rowIdx += 1;
      const row = overview.getRow(rowIdx);
      row.getCell(1).value = item.label;
      row.getCell(1).font = {
        bold: true,
        color: { argb: `FF${item === qm.profit ? THEME.profit : THEME.ink}` },
      };
      [item.q1, item.q2, item.q3, item.q4, item.total].forEach((val, i) => {
        paintExcelMoney(row.getCell(i + 2), val, {
          bold: i === 4 || item === qm.profit,
          profit: item === qm.profit,
        });
      });
      paintExcelStripe(row, 6, index);
      if (item === qm.profit) paintExcelTotal(row, 6);
      (item.details || []).forEach((d) => {
        rowIdx += 1;
        const subRow = overview.getRow(rowIdx);
        subRow.getCell(1).value = `   • ${d.label}${d.note ? ` (${d.note})` : ""}`;
        subRow.getCell(1).font = { color: { argb: `FF${THEME.muted}` }, size: 10 };
        [d.q1, d.q2, d.q3, d.q4, d.total].forEach((val, i) => {
          paintExcelMoney(subRow.getCell(i + 2), val);
        });
      });
    });
  }

  // --- Sheet khách hàng ---
  const custSheet = wb.addWorksheet("Theo khách hàng", {
    views: [{ state: "frozen", ySplit: 8 }],
  });
  autoWidth(custSheet, [36, 18, 18]);
  rowIdx = writeExcelBanner(custSheet, "Báo cáo tài chính · Theo khách hàng", meta, 3);
  rowIdx += 1;
  custSheet.mergeCells(rowIdx, 1, rowIdx, 3);
  custSheet.getCell(rowIdx, 1).value = `${data.customerStats.totalCount} khách hàng`;
  custSheet.getCell(rowIdx, 1).font = { bold: true, size: 12, color: { argb: `FF${THEME.teal}` } };

  rowIdx += 1;
  const custHeader = custSheet.getRow(rowIdx);
  ["Khách hàng", "SĐT", "Tổng"].forEach((label, i) => {
    custHeader.getCell(i + 1).value = label;
  });
  paintExcelHeader(custHeader, 3);
  custHeader.getCell(1).alignment = { horizontal: "left", vertical: "middle" };

  data.customerStats.rows.forEach((item, index) => {
    rowIdx += 1;
    const row = custSheet.getRow(rowIdx);
    row.getCell(1).value = item.name;
    row.getCell(2).value = item.phone || "—";
    paintExcelMoney(row.getCell(3), item.total);
    paintExcelStripe(row, 3, index);
  });

  rowIdx += 1;
  const custTotal = custSheet.getRow(rowIdx);
  custTotal.getCell(1).value = data.customerStats.all.name;
  custTotal.getCell(2).value = "";
  paintExcelMoney(custTotal.getCell(3), data.customerStats.all.total, { bold: true, profit: true });
  paintExcelTotal(custTotal, 3);

  // --- Sheet sản phẩm ---
  const showQ = !!data.productStats.showQuarters;
  const spCols = showQ ? 6 : 2;
  const spSheet = wb.addWorksheet("Theo sản phẩm", {
    views: [{ state: "frozen", ySplit: 8 }],
  });
  autoWidth(spSheet, showQ ? [32, 14, 14, 14, 14, 16] : [40, 18]);
  rowIdx = writeExcelBanner(spSheet, "Báo cáo tài chính · Theo sản phẩm", meta, spCols);
  rowIdx += 1;
  spSheet.mergeCells(rowIdx, 1, rowIdx, spCols);
  spSheet.getCell(rowIdx, 1).value = `${data.productStats.totalCount} sản phẩm`;
  spSheet.getCell(rowIdx, 1).font = { bold: true, size: 12, color: { argb: `FF${THEME.teal}` } };

  rowIdx += 1;
  const spHeader = spSheet.getRow(rowIdx);
  (showQ ? ["Sản phẩm", "Q1", "Q2", "Q3", "Q4", "TỔNG"] : ["Sản phẩm", "TỔNG"]).forEach((label, i) => {
    spHeader.getCell(i + 1).value = label;
  });
  paintExcelHeader(spHeader, spCols);
  spHeader.getCell(1).alignment = { horizontal: "left", vertical: "middle" };

  data.productStats.rows.forEach((item, index) => {
    rowIdx += 1;
    const row = spSheet.getRow(rowIdx);
    row.getCell(1).value = item.name;
    if (showQ) {
      [item.q1, item.q2, item.q3, item.q4, item.total].forEach((val, i) => {
        paintExcelMoney(row.getCell(i + 2), val, { bold: i === 4 });
      });
    } else {
      paintExcelMoney(row.getCell(2), item.total, { bold: true });
    }
    paintExcelStripe(row, spCols, index);
  });

  rowIdx += 1;
  const spTotal = spSheet.getRow(rowIdx);
  spTotal.getCell(1).value = data.productStats.all.name;
  if (showQ) {
    const all = data.productStats.all;
    [all.q1, all.q2, all.q3, all.q4, all.total].forEach((val, i) => {
      paintExcelMoney(spTotal.getCell(i + 2), val, { bold: true, profit: true });
    });
  } else {
    paintExcelMoney(spTotal.getCell(2), data.productStats.all.total, { bold: true, profit: true });
  }
  paintExcelTotal(spTotal, spCols);

  const buffer = await wb.xlsx.writeBuffer();
  return {
    filename: `bao-cao-${data.filter.dateFrom}_${data.filter.dateTo}.xlsx`,
    buffer: Buffer.from(buffer),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

function pdfEnsureSpace(doc, need = 80) {
  const bottom = doc.page.height - doc.page.margins.bottom;
  if (doc.y + need <= bottom) return;
  doc.addPage();
  doc.y = doc.page.margins.top;
}

function pdfSectionTitle(doc, left, width, title) {
  pdfEnsureSpace(doc, 36);
  doc.fillColor(`#${THEME.teal}`).fontSize(12).text(title, left, doc.y, { width });
  const y = doc.y + 4;
  doc
    .moveTo(left, y)
    .lineTo(left + 48, y)
    .lineWidth(2)
    .strokeColor(`#${THEME.teal}`)
    .stroke();
  doc.y = y + 10;
}

function pdfTable(doc, left, width, headers, rows, aligns) {
  const colW = headers.map((_, i) => {
    if (headers.length === 2) return i === 0 ? width * 0.62 : width * 0.38;
    if (headers.length === 3) return i === 0 ? width * 0.46 : width * 0.27;
    if (headers.length === 6) return i === 0 ? width * 0.28 : width * 0.144;
    return width / headers.length;
  });

  const drawHeader = () => {
    const y = doc.y;
    doc.roundedRect(left, y, width, 22, 4).fill(`#${THEME.teal}`);
    doc.fillColor(`#${THEME.white}`).fontSize(9);
    let x = left;
    headers.forEach((h, i) => {
      doc.text(h, x + 6, y + 6, {
        width: colW[i] - 12,
        align: aligns[i] || "left",
        lineBreak: false,
      });
      x += colW[i];
    });
    doc.y = y + 22;
  };

  pdfEnsureSpace(doc, 48);
  drawHeader();

  rows.forEach((cells, index) => {
    const heights = cells.map((c, i) =>
      Math.max(18, doc.heightOfString(String(c ?? ""), { width: colW[i] - 12 }) + 8),
    );
    const h = Math.max(...heights, 22);
    pdfEnsureSpace(doc, h + 4);
    if (doc.y === doc.page.margins.top) drawHeader();

    const y = doc.y;
    const isTotal = index === rows.length - 1;
    if (isTotal) doc.rect(left, y, width, h).fill(`#${THEME.tealSoft}`);
    else if (index % 2 === 1) doc.rect(left, y, width, h).fill(`#${THEME.soft}`);

    let x = left;
    cells.forEach((c, i) => {
      doc
        .fillColor(isTotal ? `#${THEME.teal}` : `#${THEME.ink}`)
        .fontSize(isTotal ? 10 : 9)
        .text(String(c ?? ""), x + 6, y + 5, {
          width: colW[i] - 12,
          align: aligns[i] || "left",
        });
      x += colW[i];
    });
    doc.y = y + h;
  });

  doc
    .moveTo(left, doc.y)
    .lineTo(left + width, doc.y)
    .lineWidth(0.6)
    .strokeColor(`#${THEME.line}`)
    .stroke();
  doc.y += 14;
}

async function exportPdf(ownerId, query) {
  const data = await buildReport(ownerId, { ...query, run: "1" });
  const doc = new PDFDocument({
    size: "A4",
    bufferPages: true,
    margins: { top: 42, bottom: 48, left: 40, right: 40 },
    info: {
      Title: `Báo cáo tài chính ${data.periodLabel}`,
      Author: "SportZone",
    },
  });
  const chunks = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  doc.font(PDF_FONT);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  // Header banner giống web / phiếu SportZone
  doc.rect(0, 0, doc.page.width, 92).fill(`#${THEME.teal}`);
  doc.rect(0, 92, doc.page.width, 4).fill("#10B981");
  doc.fillColor("#FFFFFF").fontSize(10).text("SPORTZONE", left, 22, {
    width,
    align: "center",
    characterSpacing: 1.6,
  });
  doc.fontSize(20).text("Báo cáo tài chính", left, 42, { width, align: "center" });
  doc.fontSize(11).text(data.periodLabel, left, 68, { width, align: "center" });
  doc.y = 116;

  // Meta filter
  const metaPairs = [
    ["Cơ sở", venueLabel(data)],
    ["Khoảng tổng tiền", amountRangeLabel(data.filter)],
    ["Từ ngày → đến ngày", `${data.filter.dateFrom} → ${data.filter.dateTo}`],
    [
      "Xuất lúc",
      new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
    ],
  ];
  metaPairs.forEach((pair, index) => {
    const y = doc.y;
    const h = 20;
    if (index % 2 === 0) doc.rect(left - 4, y - 2, width + 8, h).fill(`#${THEME.soft}`);
    doc.fillColor(`#${THEME.muted}`).fontSize(9).text(pair[0], left, y + 2, { width: 130 });
    doc.fillColor(`#${THEME.ink}`).fontSize(10).text(pair[1], left + 140, y + 2, {
      width: width - 140,
      align: "right",
    });
    doc.y = y + h;
  });
  doc.y += 12;

  // Summary cards
  pdfSectionTitle(doc, left, width, "Chỉ số nhanh");
  const cards = [
    { label: "SỐ HÓA ĐƠN", value: String(data.summary.invoiceCount) },
    { label: "TỔNG THU", value: data.summary.revenueText },
    { label: "TỔNG CHI", value: data.summary.expenseText },
    { label: "LỢI NHUẬN", value: data.summary.profitText, profit: true },
  ];
  const gap = 10;
  const cardW = (width - gap * 3) / 4;
  const cardY = doc.y;
  cards.forEach((card, i) => {
    const x = left + i * (cardW + gap);
    doc.roundedRect(x, cardY, cardW, 54, 8).fill(`#${THEME.soft}`);
    doc.roundedRect(x, cardY, cardW, 54, 8).lineWidth(1).strokeColor(`#${THEME.line}`).stroke();
    doc.fillColor(`#${THEME.muted}`).fontSize(8).text(card.label, x + 10, cardY + 10, {
      width: cardW - 20,
    });
    doc
      .fillColor(card.profit ? `#${THEME.profit}` : `#${THEME.ink}`)
      .fontSize(11)
      .text(card.value, x + 10, cardY + 28, { width: cardW - 20 });
  });
  doc.y = cardY + 68;

  // Overview matrix theo kỳ đã lọc
  const qm = data.quarterMatrix || {};
  if (qm.mode === "period") {
    pdfSectionTitle(doc, left, width, `Tổng hợp · ${qm.periodLabel || data.periodLabel}`);
    const pdfRows = [];
    [qm.thu, qm.chi, qm.profit].forEach((row) => {
      pdfRows.push([row.label, formatMoney(row.total)]);
      (row.details || []).forEach((d) => {
        pdfRows.push([
          `   • ${d.label}${d.note ? ` (${d.note})` : ""}`,
          formatMoney(d.total),
        ]);
      });
    });
    pdfTable(doc, left, width, ["Khoản mục", "Số tiền"], pdfRows, ["left", "right"]);
  } else if (qm.mode === "quarter") {
    const qKey = `q${qm.focusQuarter || 1}`;
    pdfSectionTitle(doc, left, width, `Tổng hợp · quý ${qm.focusQuarter}/${qm.year}`);
    const pdfRows = [];
    [qm.thu, qm.chi, qm.profit].forEach((row) => {
      pdfRows.push([row.label, formatMoney(row[qKey] || 0), formatMoney(row.total)]);
      (row.details || []).forEach((d) => {
        pdfRows.push([
          `   • ${d.label}${d.note ? ` (${d.note})` : ""}`,
          formatMoney(d[qKey] || 0),
          formatMoney(d.total),
        ]);
      });
    });
    pdfTable(
      doc,
      left,
      width,
      [`${qm.year}`, `Quý ${qm.focusQuarter}`, "Tổng"],
      pdfRows,
      ["left", "right", "right"],
    );
  } else {
    pdfSectionTitle(doc, left, width, `Tổng hợp thu / chi / lợi nhuận · năm ${qm.year}`);
    const pdfRows = [];
    [qm.thu, qm.chi, qm.profit].forEach((row) => {
      pdfRows.push([
        row.label,
        formatMoney(row.q1),
        formatMoney(row.q2),
        formatMoney(row.q3),
        formatMoney(row.q4),
        formatMoney(row.total),
      ]);
      (row.details || []).forEach((d) => {
        pdfRows.push([
          `   • ${d.label}${d.note ? ` (${d.note})` : ""}`,
          formatMoney(d.q1),
          formatMoney(d.q2),
          formatMoney(d.q3),
          formatMoney(d.q4),
          formatMoney(d.total),
        ]);
      });
    });
    pdfTable(
      doc,
      left,
      width,
      [`${qm.year}`, "Q1", "Q2", "Q3", "Q4", "Tổng"],
      pdfRows,
      ["left", "right", "right", "right", "right", "right"],
    );
  }

  // Customers
  pdfSectionTitle(
    doc,
    left,
    width,
    `Theo khách hàng · ${data.customerStats.totalCount} khách`,
  );
  const custRows = [
    ...data.customerStats.rows.map((r) => [r.name, r.phone || "—", formatMoney(r.total)]),
    [data.customerStats.all.name, "", formatMoney(data.customerStats.all.total)],
  ];
  pdfTable(doc, left, width, ["Khách hàng", "SĐT", "Tổng"], custRows, [
    "left",
    "left",
    "right",
  ]);

  // Products
  pdfSectionTitle(
    doc,
    left,
    width,
    `Theo sản phẩm · ${data.productStats.totalCount} sản phẩm`,
  );
  if (data.productStats.showQuarters) {
    const prodRows = [
      ...data.productStats.rows.map((r) => [
        r.name,
        formatMoney(r.q1),
        formatMoney(r.q2),
        formatMoney(r.q3),
        formatMoney(r.q4),
        formatMoney(r.total),
      ]),
      [
        data.productStats.all.name,
        formatMoney(data.productStats.all.q1),
        formatMoney(data.productStats.all.q2),
        formatMoney(data.productStats.all.q3),
        formatMoney(data.productStats.all.q4),
        formatMoney(data.productStats.all.total),
      ],
    ];
    pdfTable(doc, left, width, ["Sản phẩm", "Q1", "Q2", "Q3", "Q4", "TỔNG"], prodRows, [
      "left",
      "right",
      "right",
      "right",
      "right",
      "right",
    ]);
  } else {
    const prodRows = [
      ...data.productStats.rows.map((r) => [r.name, formatMoney(r.total)]),
      [data.productStats.all.name, formatMoney(data.productStats.all.total)],
    ];
    pdfTable(doc, left, width, ["Sản phẩm", "TỔNG"], prodRows, ["left", "right"]);
  }

  // Footer on each page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(i);
    const y = doc.page.height - 30;
    doc
      .fillColor(`#${THEME.muted}`)
      .fontSize(8)
      .text(
        `SportZone  ·  Báo cáo xuất từ hệ thống  ·  Trang ${i + 1}/${range.count}`,
        left,
        y,
        { width, align: "center", lineBreak: false },
      );
  }

  doc.end();
  const buffer = await done;
  return {
    filename: `bao-cao-${data.filter.dateFrom}_${data.filter.dateTo}.pdf`,
    buffer,
    contentType: "application/pdf",
  };
}

module.exports = {
  buildReport,
  exportExcel,
  exportPdf,
  normalizeFilter,
  formatMoney,
};
