const mongoose = require("mongoose");
const { facilityRepository: Venue } = require("../../repositories/facility.repository");
const { userRepository: User } = require("../../repositories/user.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const {
  ledgerRepository: Ledger,
  payoutRepository: Payout,
  paymentTransactionRepository: PaymentTransaction,
} = require("../../repositories/ledger.repository");
const { ServiceError } = require("./auth.service");
const rate = require("./rate.service");
const { formatVnd, percentLabel } = require("./present");
const { clearCache } = require("./admin-cache");
const {
  ROLES,
  CHARTS,
  LEDGER_TYPES,
  LEDGER_CODES,
  LEDGER_PAGE_SIZE,
  LEDGER_FLOW_LABEL,
  byCode,
  startOfDay,
  startOfWeek,
  startOfMonth,
  addUnit,
} = require("./catalog");


function nextCode() {
  return `LG${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
}

async function appendLine(input) {
  const latest = await Ledger.findOne()
    .sort({ created_at: -1, _id: -1 })
    .select("balance_after")
    .lean();
  const balance =
    (latest ? latest.balance_after : 0) + Number(input.effect || 0);
  try {
    return await Ledger.create({
      code: input.code || nextCode(),
      type: input.type,
      user_id: input.user_id || null,
      owner_id: input.owner_id || null,
      booking_id: input.booking_id || null,
      booking_code: input.booking_code || "",
      payout_id: input.payout_id || null,
      amount: Number(input.amount) || 0,
      effect: Number(input.effect) || 0,
      balance_after: balance,
      rate: input.rate == null ? null : input.rate,
      collected: Boolean(input.collected),
      settled_booking_ids: input.settled_booking_ids || [],
      note: input.note || "",
      created_at: input.created_at || new Date(),
    });
  } catch (error) {
    if (error && error.code === 11000) {
      throw new ServiceError("Dòng sổ này đã có");
    }
    throw error;
  }
}

async function recordPaidBooking(booking) {
  if (!booking || !booking._id) return;
  const existed = await Ledger.findOne({
    booking_id: booking._id,
    type: "payment",
  })
    .select("_id")
    .lean();
  if (existed) return;

  const venue = booking.facilityId
    ? await Venue.findById(booking.facilityId).select("owner_id").lean()
    : null;
  const ownerId = venue ? venue.owner_id : null;
  const amount = Math.round(Number(booking.amount) || 0);
  const when = booking.paidAt ? new Date(booking.paidAt) : new Date();
  let share = rate.resolveRate();
  try {
    share = await rate.getRateFor(ownerId, booking.facilityId, when);
  } catch (error) {
    share = rate.resolveRate();
  }
  const fee = Math.round(amount * share);
  const cash = booking.paymentMethod === "cash";
  const rows = [
    {
      type: "payment",
      user_id: booking.userId || ownerId,
      owner_id: ownerId,
      booking_id: booking._id,
      booking_code: booking.code,
      amount,
      effect: cash ? 0 : amount,
      collected: !cash,
      note: cash ? "Thanh toán tiền mặt tại sân" : "Thanh toán qua nền tảng",
      created_at: when,
    },
    {
      type: "commission",
      user_id: ownerId,
      owner_id: ownerId,
      booking_id: booking._id,
      booking_code: booking.code,
      amount: fee,
      effect: 0,
      rate: share,
      collected: !cash,
      note: `Hoa hồng ${percentLabel(share)}`,
      created_at: new Date(when.getTime() + 1),
    },
  ];

  for (const row of rows) {
    if (row.type === "commission" && !ownerId) continue;
    try {
      await appendLine(row);
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
    }
  }
  clearCache();
}

async function recordPaidSale(sale, fallbackOwnerId = null) {
  if (!sale || !sale._id) return;
  const existed = await Ledger.findOne({
    booking_id: sale._id,
    type: "payment",
  })
    .select("_id")
    .lean();
  if (existed) return;

  const venue = sale.venueId
    ? await Venue.findById(sale.venueId).select("owner_id").lean()
    : null;
  const ownerId = (venue && venue.owner_id) || sale.createdBy || fallbackOwnerId || null;
  const amount = Math.round(Number(sale.amount) || 0);
  if (amount <= 0) return;

  const when = sale.paidAt ? new Date(sale.paidAt) : new Date();
  let share = rate.resolveRate();
  try {
    share = await rate.getRateFor(ownerId, sale.venueId, when);
  } catch (error) {
    share = rate.resolveRate();
  }
  const fee = Math.round(amount * share);
  const cash = sale.paymentMethod === "cash";
  const rows = [
    {
      type: "payment",
      user_id: ownerId,
      owner_id: ownerId,
      booking_id: sale._id,
      booking_code: sale.code || "",
      amount,
      effect: cash ? 0 : amount,
      collected: !cash,
      note: cash
        ? "Bán nước giải khát (Tiền mặt tại sân)"
        : "Bán nước giải khát (Thanh toán qua nền tảng)",
      created_at: when,
    },
    {
      type: "commission",
      user_id: ownerId,
      owner_id: ownerId,
      booking_id: sale._id,
      booking_code: sale.code || "",
      amount: fee,
      effect: 0,
      rate: share,
      collected: !cash,
      note: `Hoa hồng giải khát ${percentLabel(share)}`,
      created_at: new Date(when.getTime() + 1),
    },
  ];

  for (const row of rows) {
    if (row.type === "commission" && !ownerId) continue;
    try {
      await appendLine(row);
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
    }
  }
  clearCache();
}

async function recordRefund(booking, options = {}) {
  if (!booking || !booking._id) return;
  const existingLines = await Ledger.find({ booking_id: booking._id }).lean();
  const payment = existingLines.find((row) => row.type === "payment");
  if (!payment) return;

  const fullAmount = Math.round(Number(payment.amount) || 0);
  const refundAmount = Math.min(
    Math.max(
      Math.round(
        options.refundAmount != null ? Number(options.refundAmount) : fullAmount,
      ),
      0,
    ),
    fullAmount,
  );
  if (refundAmount <= 0) return;

  const ratio = fullAmount > 0 ? refundAmount / fullAmount : 1;
  const reason = options.reason || "Hoàn tiền do hủy đơn";

  const refunded = existingLines.find((row) => row.type === "refund");
  if (!refunded) {
    const effect = payment.effect > 0 ? -refundAmount : 0;
    await appendLine({
      type: "refund",
      user_id: payment.user_id,
      owner_id: payment.owner_id,
      booking_id: booking._id,
      booking_code: booking.code || payment.booking_code,
      amount: refundAmount,
      effect,
      note: reason,
    });
  }

  const commission = existingLines.find((row) => row.type === "commission");
  const reversed = existingLines.find(
    (row) => row.type === "adjustment" && Number(row.amount) < 0,
  );
  if (commission && !reversed) {
    const commissionReversal = Math.round(Number(commission.amount || 0) * ratio);
    if (commissionReversal > 0) {
      await appendLine({
        type: "adjustment",
        user_id: commission.user_id,
        owner_id: commission.owner_id,
        booking_id: booking._id,
        booking_code: booking.code || commission.booking_code,
        amount: -commissionReversal,
        effect: 0,
        note:
          ratio < 1
            ? `Hoàn ${Math.round(ratio * 100)}% hoa hồng do hủy đơn`
            : "Hoàn hoa hồng do hủy đơn",
      });
    }
  }
  clearCache();
}

function marksOf(lines) {
  const voided = new Set();
  const settled = new Set();
  const refundedByBooking = new Map();
  const reversedFeeByBooking = new Map();
  const paymentByBooking = new Map();
  const seenIds = new Set();

  lines.forEach((row) => {
    if (row._id) {
      const rowId = String(row._id);
      if (seenIds.has(rowId)) return;
      seenIds.add(rowId);
    }
    const bid = row.booking_id ? String(row.booking_id) : "";
    if (row.type === "payment" && bid) {
      paymentByBooking.set(bid, Number(row.amount || 0));
    }
    if (row.type === "refund" && bid) {
      refundedByBooking.set(
        bid,
        (refundedByBooking.get(bid) || 0) + Number(row.amount || 0),
      );
    }
    if (row.type === "adjustment" && bid && Number(row.amount) < 0) {
      reversedFeeByBooking.set(
        bid,
        (reversedFeeByBooking.get(bid) || 0) + Math.abs(Number(row.amount || 0)),
      );
    }
    (row.settled_booking_ids || []).forEach((id) => settled.add(String(id)));
  });

  // A booking is fully voided if refunded >= payment (or legacy negative adjustment with no partial refund)
  refundedByBooking.forEach((refAmt, bid) => {
    const payAmt = paymentByBooking.get(bid);
    if (payAmt == null || refAmt >= payAmt) {
      voided.add(bid);
    }
  });
  reversedFeeByBooking.forEach((revFee, bid) => {
    if (!refundedByBooking.has(bid) && revFee > 0) {
      voided.add(bid);
    }
  });

  return { voided, settled, refundedByBooking, reversedFeeByBooking };
}

function isVoid(row, marks) {
  return marks.voided.has(String(row.booking_id || ""));
}

function isSettled(row, marks) {
  return marks.settled.has(String(row.booking_id || ""));
}

function netPaymentAmount(row, marks) {
  const bid = String(row.booking_id || "");
  if (marks.voided.has(bid)) return 0;
  const refunded = marks.refundedByBooking?.get(bid) || 0;
  return Math.max(Number(row.amount || 0) - refunded, 0);
}

function netPaymentEffect(row, marks) {
  const bid = String(row.booking_id || "");
  if (marks.voided.has(bid)) return 0;
  const base = Number(row.effect || 0);
  if (base <= 0) return 0;
  const refunded = marks.refundedByBooking?.get(bid) || 0;
  return Math.max(base - refunded, 0);
}

function netCommissionAmount(row, marks) {
  const bid = String(row.booking_id || "");
  if (marks.voided.has(bid)) return 0;
  const reversed = marks.reversedFeeByBooking?.get(bid) || 0;
  return Math.max(Number(row.amount || 0) - reversed, 0);
}

function commissionState(row, marks) {
  if (isVoid(row, marks) || netCommissionAmount(row, marks) <= 0) return "void";
  if (row.collected || isSettled(row, marks)) return "collected";
  return "open";
}

async function bookingStatusMap(bookingIds) {
  const unique = [...new Set(bookingIds.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const docs = await Booking.find({ _id: { $in: unique } })
    .select("_id status")
    .lean();
  return new Map(docs.map((b) => [String(b._id), b.status]));
}

async function ownerPosition(ownerId) {
  const [lines, ownerPayouts] = await Promise.all([
    Ledger.find({ owner_id: ownerId }).lean(),
    Payout.find({ ownerId }).lean(),
  ]);
  const ids = lines.map((row) => row.booking_id).filter(Boolean);
  const lineIds = lines.map((row) => row._id);
  const [extra, statuses] = await Promise.all([
    ids.length
      ? Ledger.find({
          _id: { $nin: lineIds },
          $or: [
            { settled_booking_ids: { $in: ids } },
            { booking_id: { $in: ids }, type: { $in: ["refund", "adjustment"] } },
          ],
        })
          .select("settled_booking_ids type amount booking_id")
          .lean()
      : [],
    bookingStatusMap(ids),
  ]);

  const marks = marksOf([...lines, ...extra]);
  const paymentsByBooking = new Map();
  lines
    .filter((row) => row.type === "payment" && row.booking_id)
    .forEach((row) => paymentsByBooking.set(String(row.booking_id), row));

  const commissions = lines.filter((row) => row.type === "commission");
  let debt = 0;
  let pendingBalance = 0;
  let rawAvailableBalance = 0;

  for (const row of commissions) {
    const netFee = netCommissionAmount(row, marks);
    if (netFee <= 0 && !row.collected) continue;
    const bid = String(row.booking_id || "");
    if (!row.collected) {
      if (commissionState(row, marks) === "open") {
        debt += netFee;
      }
      continue;
    }
    if (isSettled(row, marks) || isVoid(row, marks)) continue;
    const payRow = paymentsByBooking.get(bid);
    const held = payRow ? netPaymentEffect(payRow, marks) : 0;
    const netOwner = Math.max(held - netFee, 0);
    if (netOwner <= 0) continue;

    const status = statuses.get(bid) || "completed";
    if (status === "upcoming") {
      pendingBalance += netOwner;
    } else {
      rawAvailableBalance += netOwner;
    }
  }

  // Deduct on-demand withdrawals (which don't lock all booking IDs when partial)
  let onDemandConsumed = 0;
  let pendingWithdrawal = 0;
  let totalWithdrawn = 0;
  for (const p of ownerPayouts) {
    if (p.status === "failed") continue;
    if (p.cycle === "on_demand") {
      onDemandConsumed += Number(p.netPayout || 0) + Number(p.cashDebt || 0);
    }
    if (p.status === "pending" || p.status === "processing") {
      pendingWithdrawal += Number(p.netPayout || 0);
    } else if (p.status === "paid") {
      totalWithdrawn += Number(p.netPayout || 0);
    }
  }

  const availableBalance = Math.max(rawAvailableBalance - onDemandConsumed, 0);
  const held = pendingBalance + availableBalance;
  const netPayout = Math.max(availableBalance - debt, 0);
  return {
    debt,
    debtLabel: formatVnd(debt),
    held,
    heldLabel: formatVnd(held),
    pendingBalance,
    pendingLabel: formatVnd(pendingBalance),
    availableBalance,
    availableLabel: formatVnd(availableBalance),
    netPayout,
    netPayoutLabel: formatVnd(netPayout),
    pendingWithdrawal,
    pendingWithdrawalLabel: formatVnd(pendingWithdrawal),
    totalWithdrawn,
    totalWithdrawnLabel: formatVnd(totalWithdrawn),
    rateLabel: percentLabel(rate.resolveRate()),
  };
}

async function paymentAlerts() {
  const rows = await PaymentTransaction.find({
    $or: [{ status: "late_paid" }, { status: "refund_pending" }],
  })
    .populate("userId", "fullName phone")
    .populate("ownerId", "fullName")
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();

  return rows.map((tx) => ({
    id: String(tx._id),
    txnRef: tx.txnRef,
    bookingCode: tx.bookingCode,
    status: tx.status,
    statusLabel:
      tx.status === "late_paid" ? "Thanh toán trễ (cần hoàn)" : "Chờ hoàn tiền",
    amountLabel: formatVnd(tx.refundAmount || tx.amount),
    userName: tx.userId?.fullName || "—",
    userPhone: tx.userId?.phone || "",
    ownerName: tx.ownerId?.fullName || "—",
    reason: tx.refundReason || "",
    vnpTransactionNo: tx.vnpTransactionNo || "—",
    when: tx.createdAt ? new Date(tx.createdAt).toLocaleString("vi-VN") : "—",
  }));
}

function presentTopFees(rows) {
  const list = rows || [];
  const peak = list.reduce((max, row) => Math.max(max, row.total), 0);
  return list.map((row, index) => ({
    rank: index + 1,
    name: row.owner && row.owner[0] ? row.owner[0].fullName : "Chủ sân không còn",
    amountLabel: formatVnd(row.total),
    share: peak ? Math.max(6, Math.round((row.total / peak) * 100)) : 0,
  }));
}

function countOf(list, field) {
  return list && list[0] && list[0][field] ? list[0][field] : 0;
}

function chartBuckets(range) {
  const spec = byCode(CHARTS, range) || CHARTS[0];
  const today = startOfDay(new Date());
  const buckets = [];
  for (let index = spec.buckets - 1; index >= 0; index -= 1) {
    const start = addUnit(today, spec.unit, -index);
    buckets.push({
      label:
        spec.unit === "month"
          ? `${start.getMonth() + 1}/${start.getFullYear()}`
          : `${start.getDate()}/${start.getMonth() + 1}`,
      start,
      end: addUnit(start, spec.unit, 1),
      amount: 0,
    });
  }
  return { spec, buckets };
}

function paintBuckets(buckets, rows) {
  (rows || []).forEach((row) => {
    const at = new Date(row.created_at).getTime();
    const bucket = buckets.find(
      (item) => at >= item.start.getTime() && at < item.end.getTime(),
    );
    if (bucket) bucket.amount += row.amount;
  });
  const max = buckets.reduce((peak, item) => Math.max(peak, item.amount), 0);
  const total = buckets.reduce((sum, item) => sum + item.amount, 0);
  return {
    totalLabel: formatVnd(total),
    buckets: buckets.map((item) => ({
      label: item.label,
      amount: item.amount,
      amountLabel: formatVnd(item.amount),
      height: max ? Math.max(8, Math.round((item.amount / max) * 100)) : 8,
    })),
  };
}

async function dashboard(range) {
  const now = new Date();
  const weekStart = startOfWeek(now);
  const monthStart = startOfMonth(now);
  const { spec, buckets } = chartBuckets(range);
  const chartFrom = buckets[0].start;
  const chartTo = buckets[buckets.length - 1].end;

  const [userFacet, ledgerFacet] = await Promise.all([
    User.aggregate([
      {
        $facet: {
          byRole: [{ $group: { _id: "$role", count: { $sum: 1 } } }],
          active: [{ $match: { status: "active" } }, { $count: "n" }],
          weekNew: [
            { $match: { createdAt: { $gte: weekStart } } },
            { $count: "n" },
          ],
          monthNew: [
            { $match: { createdAt: { $gte: monthStart } } },
            { $count: "n" },
          ],
        },
      },
    ]),
    Ledger.aggregate([
      {
        $facet: {
          entries: [{ $count: "n" }],
          gmv: [
            { $match: { type: "payment" } },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ],
          monthFee: [
            {
              $match: {
                created_at: { $gte: monthStart },
                $or: [
                  { type: "commission" },
                  { type: "adjustment", amount: { $lt: 0 } },
                ],
              },
            },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ],
          collected: [
            { $match: { type: "commission", collected: true } },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ],
          chart: [
            {
              $match: {
                created_at: { $gte: chartFrom, $lt: chartTo },
                $or: [
                  { type: "commission" },
                  { type: "adjustment", amount: { $lt: 0 } },
                ],
              },
            },
            { $project: { _id: 0, amount: 1, created_at: 1 } },
          ],
          topFees: [
            {
              $match: {
                owner_id: { $ne: null },
                $or: [
                  { type: "commission" },
                  { type: "adjustment", amount: { $lt: 0 } },
                ],
              },
            },
            { $group: { _id: "$owner_id", total: { $sum: "$amount" } } },
            { $sort: { total: -1 } },
            { $limit: 10 },
            {
              $lookup: {
                from: "users",
                localField: "_id",
                foreignField: "_id",
                pipeline: [{ $project: { fullName: 1 } }],
                as: "owner",
              },
            },
          ],
        },
      },
    ]),
  ]);

  const users = userFacet[0];
  const books = ledgerFacet[0];
  const roleMap = new Map(users.byRole.map((row) => [row._id, row.count]));
  const totalUsers = users.byRole.reduce((sum, row) => sum + row.count, 0);
  const painted = paintBuckets(buckets, books.chart || []);

  return {
    cards: [
      {
        href: "/admin/users",
        icon: "bi-people",
        label: "Tổng tài khoản",
        value: String(totalUsers),
        note: ROLES.map(
          (item) => `${item.label} ${roleMap.get(item.code) || 0}`,
        ).join(" · "),
      },
      {
        href: "/admin/users?status=active",
        icon: "bi-person-check",
        label: "Tài khoản hoạt động",
        value: String(countOf(users.active, "n")),
        note: `Mới tuần này ${countOf(users.weekNew, "n")} · tháng này ${countOf(users.monthNew, "n")}`,
      },
      {
        icon: "bi-journal-text",
        label: "Tổng giao dịch",
        value: String(countOf(books.entries, "n")),
        note: `GMV ${formatVnd(countOf(books.gmv, "total"))}`,
      },
      {
        href: "/admin/commissions",
        icon: "bi-percent",
        label: "Hoa hồng tháng này",
        value: formatVnd(countOf(books.monthFee, "total")),
        note: `Đã thu ${formatVnd(countOf(books.collected, "total"))}`,
      },
    ],
    charts: CHARTS,
    chart: { code: spec.code, ...painted },
    topFees: presentTopFees(books.topFees),
  };
}

async function linesForOwner(ownerId, from, to) {
  return Ledger.find({
    owner_id: ownerId,
    created_at: { $gte: from, $lte: to },
    type: { $in: ["payment", "commission"] },
  }).lean();
}

function readQuery(query) {
  const source = query || {};
  return {
    q: String(source.q || "").trim(),
    userId: String(source.userId || "").trim(),
    type: String(source.type || "").trim(),
    from: String(source.from || "").trim(),
    to: String(source.to || "").trim(),
    page: Math.max(parseInt(source.page, 10) || 1, 1),
  };
}

function dayOrNull(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function buildFilter(input) {
  if (input.userId && !mongoose.Types.ObjectId.isValid(input.userId)) return null;
  const parts = [];
  if (input.q) {
    const safe = input.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const like = new RegExp(safe, "i");
    parts.push({ $or: [{ code: like }, { booking_code: like }, { note: like }] });
  }
  if (input.userId) {
    parts.push({ $or: [{ user_id: input.userId }, { owner_id: input.userId }] });
  }
  if (input.type && LEDGER_CODES.includes(input.type)) parts.push({ type: input.type });
  if (input.from || input.to) {
    const range = {};
    const from = dayOrNull(input.from);
    const to = dayOrNull(input.to);
    if (from) range.$gte = from;
    if (to) {
      to.setHours(23, 59, 59, 999);
      range.$lte = to;
    }
    if (Object.keys(range).length) parts.push({ created_at: range });
  }
  if (!parts.length) return {};
  if (parts.length === 1) return parts[0];
  return { $and: parts };
}

// Tách ngày và giờ để bảng hiện đủ trên một hàng. Vào: mốc thời gian. Ra: { whenDate, whenTime }.
function clockOf(value) {
  if (!value) return { whenDate: "—", whenTime: "" };
  const date = new Date(value);
  return {
    whenDate: date.toLocaleDateString("vi-VN"),
    whenTime: date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
  };
}

// Hướng tiền của một dòng. effect > 0 là tiền vào, < 0 là tiền ra, = 0 là quỹ không đổi.
function flowOf(effect) {
  if (effect > 0) return "in";
  if (effect < 0) return "out";
  return "flat";
}

// Đổi một dòng database thành chữ để bảng hiển thị. Vào: document sổ cái. Ra: object cho một hàng.
function presentLine(row) {
  const kind = byCode(LEDGER_TYPES, row.type);
  const account = row.user_id && row.user_id.fullName ? row.user_id.fullName : "—";
  const effect = Number(row.effect) || 0;
  const flow = flowOf(effect);
  const signed = flow === "flat" ? formatVnd(row.amount) : `${flow === "in" ? "+" : "−"}${formatVnd(Math.abs(effect))}`;
  return {
    when: row.created_at ? new Date(row.created_at).toLocaleString("vi-VN") : "—",
    ...clockOf(row.created_at),
    code: row.code,
    account,
    type: row.type,
    typeLabel: kind ? kind.label : row.type,
    icon: kind && kind.icon ? kind.icon : "bi-dot",
    flow,
    flowLabel: LEDGER_FLOW_LABEL[flow],
    amountLabel: signed,
    balanceLabel: formatVnd(row.balance_after),
    note: row.note || "",
  };
}

async function summarize(filter) {
  const [latest, grouped] = await Promise.all([
    Ledger.findOne().sort({ created_at: -1, _id: -1 }).select("balance_after").lean(),
    filter
      ? Ledger.aggregate([
          { $match: filter },
          {
            $group: {
              _id: null,
              moneyIn: { $sum: { $cond: [{ $gt: ["$effect", 0] }, "$effect", 0] } },
              moneyOut: { $sum: { $cond: [{ $lt: ["$effect", 0] }, { $abs: "$effect" }, 0] } },
            },
          },
        ])
      : [],
  ]);
  const row = grouped[0] || { moneyIn: 0, moneyOut: 0 };
  const fund = latest ? latest.balance_after : 0;
  return {
    fundBalance: fund,
    fundLabel: formatVnd(fund),
    moneyInLabel: formatVnd(row.moneyIn),
    moneyOutLabel: formatVnd(row.moneyOut),
  };
}

async function loadLines(filter) {
  return Ledger.find(filter)
    .populate("user_id", "fullName")
    .sort({ created_at: -1, _id: -1 })
    .lean();
}

async function list(query) {
  const input = readQuery(query);
  const filter = buildFilter(input);
  const [accounts, summary, total] = await Promise.all([
    User.find().select("fullName").sort({ fullName: 1 }).lean(),
    summarize(filter),
    filter ? Ledger.countDocuments(filter) : 0,
  ]);
  const type = LEDGER_CODES.includes(input.type) ? input.type : "";
  const view = {
    accounts,
    types: LEDGER_TYPES,
    q: input.q,
    userId: input.userId,
    type,
    from: input.from,
    to: input.to,
  };
  if (!filter) {
    return { ...view, ...summary, items: [], page: 1, pages: 1, total: 0, pageSize: LEDGER_PAGE_SIZE };
  }

  const pages = Math.max(Math.ceil(total / LEDGER_PAGE_SIZE), 1);
  const page = Math.min(input.page, pages);
  const rows = total
    ? await Ledger.find(filter)
        .populate("user_id", "fullName")
        .sort({ created_at: -1, _id: -1 })
        .skip((page - 1) * LEDGER_PAGE_SIZE)
        .limit(LEDGER_PAGE_SIZE)
        .lean()
    : [];

  return { ...view, ...summary, items: rows.map(presentLine), page, pages, total, pageSize: LEDGER_PAGE_SIZE };
}

function csvCell(value) {
  let text = String(value == null ? "" : value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

async function csv(query) {
  const input = readQuery(query);
  const filter = buildFilter(input);
  const rows = filter ? await loadLines(filter) : [];
  const header = ["Thời gian", "Mã", "Tài khoản", "Loại", "Số tiền", "Số dư sau", "Ghi chú"];
  const lines = rows.map((row) => {
    const item = presentLine(row);
    return [item.when, item.code, item.account, item.typeLabel, row.amount, row.balance_after, item.note]
      .map(csvCell)
      .join(",");
  });
  return `\uFEFF${[header.join(","), ...lines].join("\n")}`;
}

async function adjust(actorId, body, ip) {
  const amount = Number(body.amount);
  const note = String(body.note || "").trim();
  if (!mongoose.Types.ObjectId.isValid(body.userId)) throw new ServiceError("Chọn tài khoản");
  if (!Number.isFinite(amount) || amount === 0) {
    throw new ServiceError("Số tiền điều chỉnh phải khác 0");
  }
  if (!note) throw new ServiceError("Nhập lý do điều chỉnh");

  const user = await User.findById(body.userId).select("fullName role").lean();
  if (!user) throw new ServiceError("Không có tài khoản này");

  await appendLine({
    type: "adjustment",
    user_id: user._id,
    owner_id: user.role === "OWNER" ? user._id : null,
    amount,
    effect: amount,
    note,
  });
  clearCache();
}

module.exports = {
  appendLine,
  recordPaidBooking,
  recordPaidSale,
  recordRefund,
  marksOf,
  isVoid,
  isSettled,
  netPaymentAmount,
  netPaymentEffect,
  netCommissionAmount,
  bookingStatusMap,
  commissionState,
  ownerPosition,
  paymentAlerts,
  dashboard,
  linesForOwner,
  list,
  csv,
  adjust,
};
