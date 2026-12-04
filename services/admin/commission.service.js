const mongoose = require("mongoose");
const { userRepository: User } = require("../../repositories/user.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const {
  ledgerRepository: Ledger,
  payoutRepository: Payout,
  paymentTransactionRepository: PaymentTransaction,
} = require("../../repositories/ledger.repository");
const { ServiceError } = require("./auth.service");
const ledger = require("./ledger.service");
const rate = require("./rate.service");
const { formatVnd, percentLabel, formatIsoDate } = require("./present");
const { formatDateTime } = require("../../helpers/format");
const { CYCLES, byCode, isoDate } = require("./catalog");
const { remember, clearCache, SESSION_TTL_MS } = require("./admin-cache");
const { toUpperNoAccent } = require("../../helpers/vietnam-banks");

const PAYOUT_STATUS_LABELS = {
  pending: "Chờ chuyển",
  processing: "Đang xử lý",
  paid: "Đã giải ngân",
  failed: "Thất bại",
};

function endOfDay(date) {
  const copy = new Date(date);
  copy.setHours(23, 59, 59, 999);
  return copy;
}

function periodOf(query, cycle) {
  const chosen =
    byCode(CYCLES, query.cycle) || byCode(CYCLES, cycle) || CYCLES[0];
  if (query.from && query.to) {
    return {
      from: new Date(query.from),
      to: endOfDay(query.to),
      fromInput: query.from,
      toInput: query.to,
      cycle: chosen.code,
    };
  }
  const to = new Date();
  const from = new Date();
  if (chosen.code === "monthly") from.setMonth(from.getMonth() - 1);
  else from.setDate(from.getDate() - chosen.days);
  return {
    from,
    to,
    fromInput: isoDate(from),
    toInput: isoDate(to),
    cycle: chosen.code,
  };
}

async function marksFor(lines) {
  const ids = lines.map((row) => row.booking_id).filter(Boolean);
  if (!ids.length) return ledger.marksOf([]);
  const extra = await Ledger.find({
    $or: [
      { settled_booking_ids: { $in: ids } },
      { booking_id: { $in: ids }, type: { $in: ["refund", "adjustment"] } },
    ],
  })
    .select("type booking_id amount settled_booking_ids")
    .lean();
  return ledger.marksOf([...lines, ...extra]);
}

function sumBy(rows, pick) {
  return rows.reduce((sum, row) => sum + pick(row), 0);
}

function rateLabelOf(rows) {
  const rates = [
    ...new Set(rows.map((row) => row.rate).filter((item) => item != null)),
  ];
  if (rates.length === 1) return percentLabel(rates[0]);
  return rates.length ? "Nhiều mức" : "—";
}

function bankLabelOf(owner) {
  const b = owner?.bankAccount || {};
  if (!b.bankName && !b.accountNumber) return "Chưa cập nhật STK";
  return [b.bankName, b.accountNumber, b.accountName].filter(Boolean).join(" · ");
}

/**
 * Splits open owner balances into:
 * - pendingBalance: online bookings still `upcoming` (held in escrow, NOT yet payable)
 * - availableBalance: online bookings `completed` (or cancelled with partial retention) ready to pay out
 * - debt: open cash commissions owed by owner
 * - netPayout / ownerOwes: net settlement after offsetting cash debt against available online earnings
 */
function openParts(lines, marks, statuses = new Map()) {
  const paymentsByBooking = new Map();
  lines
    .filter((row) => row.type === "payment" && row.booking_id)
    .forEach((row) => paymentsByBooking.set(String(row.booking_id), row));

  const openCash = [];
  const pendingPlatform = [];
  const availablePlatform = [];

  let grossPending = 0;
  let feePending = 0;
  let grossAvailable = 0;
  let feeAvailable = 0;
  let debt = 0;

  for (const row of lines) {
    if (row.type !== "commission") continue;
    const bid = String(row.booking_id || "");
    const netFee = ledger.netCommissionAmount(row, marks);
    if (ledger.isVoid(row, marks)) continue;

    if (!row.collected) {
      if (ledger.commissionState(row, marks) === "open" && netFee > 0) {
        openCash.push(row);
        debt += netFee;
      }
      continue;
    }

    if (ledger.isSettled(row, marks)) continue;
    const payRow = paymentsByBooking.get(bid);
    const held = payRow ? ledger.netPaymentEffect(payRow, marks) : 0;
    if (held <= 0 && netFee <= 0) continue;

    const status = statuses.get(bid) || "completed";
    if (status === "upcoming") {
      pendingPlatform.push(row);
      grossPending += held;
      feePending += netFee;
    } else {
      availablePlatform.push(row);
      grossAvailable += held;
      feeAvailable += netFee;
    }
  }

  const pendingBalance = Math.max(grossPending - feePending, 0);
  const availableBalance = Math.max(grossAvailable - feeAvailable, 0);
  const net = availableBalance - debt;
  const netPayout = Math.max(net, 0);
  const ownerOwes = Math.max(-net, 0);

  return {
    openCash,
    pendingPlatform,
    availablePlatform,
    grossAvailable,
    feeAvailable,
    pendingBalance,
    availableBalance,
    debt,
    netPayout,
    ownerOwes,
  };
}

/**
 * Nhãn trạng thái một dòng đối soát. Chỉ nhìn số đã tính, không tính lại tiền.
 * @param {{open: number, closed: boolean, collected: number}} row
 * @returns {{ten: string, lop: string}}
 */
function getPeriodStatusLabel(row) {
  if (row.open > 0) return { ten: "Còn nợ", lop: "is-no" };
  if (!row.closed) return { ten: "Chưa chốt", lop: "is-cho" };
  if (row.collected > 0) return { ten: "Đã thu đủ", lop: "is-du" };
  return { ten: "Đã chốt", lop: "is-chot" };
}

function reportRow(owner, lines, marks, statuses = new Map(), onDemandConsumed = 0) {
  const payments = lines.filter(
    (row) => row.type === "payment" && ledger.netPaymentAmount(row, marks) > 0,
  );
  const alive = lines.filter(
    (row) =>
      row.type === "commission" &&
      ledger.commissionState(row, marks) !== "void",
  );
  if (!payments.length && !alive.length) return null;

  const collected = alive.filter(
    (row) => ledger.commissionState(row, marks) === "collected",
  );
  const open = alive.filter(
    (row) => ledger.commissionState(row, marks) === "open",
  );
  const parts = openParts(lines, marks, statuses);
  const availableBalance = Math.max(parts.availableBalance - onDemandConsumed, 0);
  const net = availableBalance - parts.debt;
  const netPayout = Math.max(net, 0);
  const ownerOwes = Math.max(-net, 0);
  const revenue = sumBy(payments, (row) => ledger.netPaymentAmount(row, marks));
  const fee = sumBy(alive, (row) => ledger.netCommissionAmount(row, marks));
  const collectedSum = sumBy(collected, (row) =>
    ledger.netCommissionAmount(row, marks),
  );
  const openSum = sumBy(open, (row) => ledger.netCommissionAmount(row, marks));

  const dong = {
    ownerId: owner._id,
    ownerName: owner.fullName,
    ownerEmail: owner.email || "",
    bankLabel: bankLabelOf(owner),
    hasBank: Boolean(owner?.bankAccount?.accountNumber),
    revenue,
    revenueLabel: formatVnd(revenue),
    rateLabel: rateLabelOf(alive),
    fee,
    feeLabel: formatVnd(fee),
    collected: collectedSum,
    collectedLabel: formatVnd(collectedSum),
    open: openSum,
    openLabel: formatVnd(openSum),
    pendingBalance: parts.pendingBalance,
    pendingLabel: formatVnd(parts.pendingBalance),
    availableBalance,
    availableLabel: formatVnd(availableBalance),
    debt: parts.debt,
    debtLabel: formatVnd(parts.debt),
    netPayout,
    netPayoutLabel: formatVnd(netPayout),
    ownerOwes,
    ownerOwesLabel: formatVnd(ownerOwes),
    canSettle: availableBalance > 0 || parts.openCash.length > 0,
    closed:
      availableBalance === 0 &&
      parts.openCash.length === 0 &&
      parts.pendingBalance === 0,
  };
  dong.thai = getPeriodStatusLabel(dong);
  return dong;
}

async function report(period) {
  const [owners, lines, onDemandPayouts] = await Promise.all([
    User.find({ role: "OWNER" })
      .select("fullName email bankAccount")
      .sort({ fullName: 1 })
      .lean(),
    Ledger.find({
      $or: [
        {
          created_at: { $gte: period.from, $lte: period.to },
          type: { $in: ["payment", "commission"] },
        },
        { "settled_booking_ids.0": { $exists: true } },
        { type: "refund", booking_id: { $ne: null } },
        { type: "adjustment", amount: { $lt: 0 }, booking_id: { $ne: null } },
      ],
    })
      .select(
        "type owner_id booking_id amount effect rate collected created_at settled_booking_ids",
      )
      .lean(),
    Payout.find({ cycle: "on_demand", status: { $ne: "failed" } })
      .select("ownerId netPayout cashDebt")
      .lean(),
  ]);

  const consumedByOwner = new Map();
  onDemandPayouts.forEach((p) => {
    const k = String(p.ownerId || "");
    consumedByOwner.set(
      k,
      (consumedByOwner.get(k) || 0) + Number(p.netPayout || 0) + Number(p.cashDebt || 0),
    );
  });

  const from = period.from.getTime();
  const to = period.to.getTime();
  const periodLines = lines.filter((row) => {
    if (row.type !== "payment" && row.type !== "commission") return false;
    const at = row.created_at ? new Date(row.created_at).getTime() : 0;
    return at >= from && at <= to;
  });

  const bookingIds = periodLines.map((row) => row.booking_id).filter(Boolean);
  const statuses = await ledger.bookingStatusMap(bookingIds);
  const marks = ledger.marksOf(lines);

  const byOwner = new Map();
  periodLines.forEach((row) => {
    const key = String(row.owner_id || "");
    if (!byOwner.has(key)) byOwner.set(key, []);
    byOwner.get(key).push(row);
  });

  return owners.flatMap((owner) => {
    const k = String(owner._id);
    const row = reportRow(
      owner,
      byOwner.get(k) || [],
      marks,
      statuses,
      consumedByOwner.get(k) || 0,
    );
    return row ? [row] : [];
  });
}

function presentPayout(doc) {
  const bank = doc.bankSnapshot || {};
  const bankName = String(bank.bankName || "").trim();
  const accountNumber = String(bank.accountNumber || "").replace(/\D/g, "");
  const accountName = toUpperNoAccent(bank.accountName || "");
  const bankText = [bankName, accountNumber, accountName]
    .filter(Boolean)
    .join(" · ");
  const isOnDemand = doc.cycle === "on_demand";
  const fromVi = formatIsoDate(doc.periodFrom) || doc.periodFrom || "—";
  const toVi = formatIsoDate(doc.periodTo) || doc.periodTo || "—";
  return {
    id: String(doc._id),
    code: doc.code,
    ownerName: doc.ownerId?.fullName || "—",
    cycle: doc.cycle || "weekly",
    isOnDemand,
    periodLabel: isOnDemand
      ? `Rút theo yêu cầu · ${fromVi}`
      : `${fromVi} → ${toVi}`,
    grossOnlineLabel: formatVnd(doc.grossOnline || 0),
    onlineFeeLabel: formatVnd(doc.onlineFee || 0),
    cashDebt: Number(doc.cashDebt || 0),
    cashDebtLabel: formatVnd(doc.cashDebt || 0),
    netPayout: doc.netPayout || 0,
    netPayoutLabel: formatVnd(doc.netPayout || 0),
    ownerOwes: doc.ownerOwes || 0,
    ownerOwesLabel: formatVnd(doc.ownerOwes || 0),
    bookingCount: (doc.bookingIds || []).length,
    bankName,
    accountNumber,
    accountName,
    bankText: bankText || "Chưa cập nhật STK",
    status: doc.status,
    statusLabel: PAYOUT_STATUS_LABELS[doc.status] || doc.status,
    transferRef: doc.transferRef || "",
    note: doc.note || "",
    createdAtLabel: formatDateTime(doc.createdAt),
    paidAtLabel: formatDateTime(doc.paidAt),
  };
}

async function listPayouts(filter = {}) {
  const rows = await Payout.find(filter)
    .populate("ownerId", "fullName")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  return rows.map(presentPayout);
}

async function page(query) {
  const period = periodOf(query, "weekly");
  const key = `hh:${period.fromInput}:${period.toInput}:${period.cycle}`;
  // >>> TRUY VẤN CHẠY Ở ĐÂY: báo cáo kỳ, phiếu chi và cảnh báo, mỗi phần một khóa nhớ.
  const [rows, payouts, alerts] = await Promise.all([
    remember(key, SESSION_TTL_MS, () => report(period)),
    remember("hh:payouts", SESSION_TTL_MS, () => listPayouts()),
    remember("hh:alerts", SESSION_TTL_MS, () => ledger.paymentAlerts()),
  ]);
  const totalRevenue = sumBy(rows, (r) => r.revenue);
  const totalFee = sumBy(rows, (r) => r.fee);
  const totalPending = sumBy(rows, (r) => r.pendingBalance);
  const totalAvailable = sumBy(rows, (r) => r.availableBalance);
  const totalDebt = sumBy(rows, (r) => r.debt);
  const totalNetPayout = sumBy(rows, (r) => r.netPayout);
  return {
    period,
    cycles: CYCLES,
    rateLabel: percentLabel(rate.resolveRate()),
    summary: {
      revenueLabel: formatVnd(totalRevenue),
      feeLabel: formatVnd(totalFee),
      pendingLabel: formatVnd(totalPending),
      availableLabel: formatVnd(totalAvailable),
      debtLabel: formatVnd(totalDebt),
      netPayoutLabel: formatVnd(totalNetPayout),
    },
    rows,
    payouts,
    alerts,
  };
}

async function closePeriod(actorId, body) {
  const owner = await User.findOne({ _id: body.ownerId, role: "OWNER" }).lean();
  if (!owner) throw new ServiceError("Chọn chủ sân");
  const period = periodOf(body, "weekly");
  const lines = await ledger.linesForOwner(owner._id, period.from, period.to);
  const bookingIds = lines.map((row) => row.booking_id).filter(Boolean);
  const [marks, statuses] = await Promise.all([
    marksFor(lines),
    ledger.bookingStatusMap(bookingIds),
  ]);
  const parts = openParts(lines, marks, statuses);

  if (!parts.availablePlatform.length && !parts.openCash.length) {
    if (parts.pendingBalance > 0) {
      throw new ServiceError(
        "Các đơn online trong kỳ chưa hoàn thành trận nên đang tạm giữ, chưa thể giải ngân",
      );
    }
    throw new ServiceError("Kỳ này đã chốt hoặc không có khoản khả dụng");
  }

  const settledOnlineIds = parts.availablePlatform
    .map((row) => row.booking_id)
    .filter(Boolean);
  const settledCashIds = parts.openCash
    .map((row) => row.booking_id)
    .filter(Boolean);
  const allSettledIds = [
    ...new Set([...settledOnlineIds, ...settledCashIds].map(String)),
  ];

  const payoutCode = `PO${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
  const bank = owner.bankAccount || {};
  const payout = await Payout.create({
    code: payoutCode,
    ownerId: owner._id,
    periodFrom: period.fromInput,
    periodTo: period.toInput,
    cycle: period.cycle,
    grossOnline: parts.grossAvailable,
    onlineFee: parts.feeAvailable,
    cashDebt: parts.debt,
    netPayout: parts.netPayout,
    ownerOwes: parts.ownerOwes,
    bookingIds: allSettledIds,
    bankSnapshot: {
      bankName: bank.bankName || "",
      accountNumber: bank.accountNumber || "",
      accountName: bank.accountName || "",
      branch: bank.branch || "",
    },
    status: parts.netPayout > 0 ? "pending" : "paid",
    paidAt: parts.netPayout > 0 ? null : new Date(),
    note:
      parts.debt > 0 && parts.availableBalance > 0
        ? `Cấn trừ hoa hồng tiền mặt ${formatVnd(parts.debt)} vào tiền online khả dụng`
        : "",
    createdBy: actorId,
    processedBy: parts.netPayout > 0 ? null : actorId,
  });

  if (settledCashIds.length > 0) {
    await ledger.appendLine({
      type: "adjustment",
      user_id: owner._id,
      owner_id: owner._id,
      payout_id: payout._id,
      amount: parts.debt,
      effect: parts.ownerOwes,
      settled_booking_ids: settledCashIds,
      note:
        parts.ownerOwes < parts.debt
          ? `Cấn trừ hoa hồng tiền mặt ${period.fromInput} → ${period.toInput} (${payoutCode})`
          : `Chốt hoa hồng tiền mặt ${period.fromInput} → ${period.toInput} (${payoutCode})`,
    });
  }

  if (settledOnlineIds.length > 0) {
    await ledger.appendLine({
      type: "withdrawal",
      user_id: owner._id,
      owner_id: owner._id,
      payout_id: payout._id,
      amount: parts.netPayout,
      effect: -parts.netPayout,
      settled_booking_ids: settledOnlineIds,
      note: `Phiếu giải ngân ${payoutCode} (${period.fromInput} → ${period.toInput})`,
    });
  }

  clearCache();
  return payout;
}

/**
 * Đánh dấu các dòng hoa hồng trong kỳ là đã thu.
 * @param {string} ownerId Id chủ sân.
 * @param {object} query from, to, cycle.
 * @returns {Promise<number>} Số dòng vừa cập nhật.
 */
async function markCommissionCollected(ownerId, query) {
  const period = periodOf(query, "weekly");
  const result = await Ledger.updateMany(
    {
      owner_id: ownerId,
      type: "commission",
      collected: { $ne: true },
      created_at: { $gte: period.from, $lte: period.to },
    },
    { $set: { collected: true } },
  );
  clearCache();
  return result.modifiedCount || 0;
}

async function updatePayoutStatus(actorId, payoutId, body) {
  if (!mongoose.Types.ObjectId.isValid(payoutId)) {
    throw new ServiceError("Phiếu giải ngân không hợp lệ");
  }
  const status = String(body.status || "").trim();
  if (!["pending", "processing", "paid", "failed"].includes(status)) {
    throw new ServiceError("Trạng thái giải ngân không hợp lệ");
  }
  const transferRef = String(body.transferRef || "").trim();
  if (status === "paid" && !transferRef) {
    throw new ServiceError("Vui lòng nhập mã giao dịch ngân hàng (UNC)");
  }

  const payout = await Payout.findById(payoutId);
  if (!payout) throw new ServiceError("Không tìm thấy phiếu giải ngân");

  // Mở lại phiếu đã giải ngân / thất bại → chờ xử lý lại
  const reopening =
    status === "pending" &&
    (payout.status === "paid" || payout.status === "failed" || payout.status === "processing");
  if (payout.status === "paid" && !reopening) {
    throw new ServiceError("Phiếu giải ngân này đã hoàn tất — dùng Mở lại nếu cần chỉnh sửa");
  }

  payout.status = status;
  if (transferRef) payout.transferRef = transferRef;
  if (body.note != null) payout.note = String(body.note).trim();
  payout.processedBy = actorId;
  if (status === "paid") {
    payout.paidAt = new Date();
  } else if (reopening || status === "pending" || status === "processing") {
    payout.paidAt = null;
  }
  await payout.save();

  if (status === "failed") {
    await Ledger.deleteMany({ payout_id: payout._id });
  }
  clearCache();

  if (status === "paid" || status === "failed") {
    try {
      const owner = await User.findById(payout.ownerId).select("fullName email").lean();
      if (owner?.email) {
        const mailService = require("../app/mail.service");
        await mailService.sendPayoutStatusMail(owner.email, {
          code: payout.code,
          ownerName: owner.fullName,
          periodFrom: payout.periodFrom,
          periodTo: payout.periodTo,
          netPayout: payout.netPayout,
          bankSnapshot: payout.bankSnapshot,
          transferRef: payout.transferRef,
          status: payout.status,
          note: payout.note,
        });
      }
    } catch (error) {
      console.error("sendPayoutStatusMail error:", error);
    }
  }

  return payout;
}

async function completeTransactionRefund(actorId, txId, body = {}) {
  if (!mongoose.Types.ObjectId.isValid(txId)) {
    throw new ServiceError("Giao dịch không hợp lệ");
  }
  const tx = await PaymentTransaction.findById(txId);
  if (!tx) throw new ServiceError("Không tìm thấy giao dịch");
  if (!["late_paid", "refund_pending"].includes(tx.status)) {
    throw new ServiceError("Giao dịch không ở trạng thái chờ hoàn tiền");
  }

  const refNote = String(body.note || "").trim();
  tx.status = "refunded";
  tx.refundStatus = "succeeded";
  tx.refundedAt = new Date();
  if (refNote) {
    tx.refundReason = [tx.refundReason, refNote].filter(Boolean).join(" · ");
  }
  await tx.save();

  const booking = await Booking.findByIdAndUpdate(
    tx.bookingId,
    { $set: { refundStatus: "completed" } },
    { returnDocument: "after" },
  ).lean();
  clearCache();

  if (booking) {
    try {
      const userId = booking.userId || tx.userId;
      const user = userId
        ? await User.findById(userId).select("fullName email").lean()
        : null;
      if (user?.email) {
        const mailService = require("../app/mail.service");
        await mailService.sendBookingCancelledMail(user.email, {
          code: booking.code,
          customerName: user.fullName || booking.guestName || "Quý khách",
          facilityName: booking.facilityName,
          courtName: booking.courtName,
          date: booking.date,
          time: booking.time || `${booking.timeStart || ""} - ${booking.timeEnd || ""}`.trim(),
          amount: booking.amount,
          refundAmount: tx.refundAmount || booking.refundAmount || booking.amount,
          refundPercent: booking.refundPercent || 100,
          refundStatus: "completed",
          refundCompleted: true,
          cancelledBy: booking.cancelledBy || "user",
          cancelledAt: tx.refundedAt,
          cancelReason: tx.refundReason || booking.cancelReason,
          items: booking.items || [],
        });
      }
    } catch (error) {
      console.error("sendBookingCancelledMail on refund complete error:", error);
    }
  }

  return tx;
}

async function requestOwnerPayout(ownerId, body = {}) {
  const owner = await User.findOne({ _id: ownerId, role: "OWNER" }).lean();
  if (!owner) throw new ServiceError("Không tìm thấy tài khoản chủ sân");

  const bank = owner.bankAccount || {};
  if (!bank.bankName || !bank.accountNumber || !bank.accountName) {
    throw new ServiceError(
      "Vui lòng thiết lập Tài khoản ngân hàng nhận tiền trước khi gửi yêu cầu rút tiền",
    );
  }

  const position = await ledger.ownerPosition(ownerId);
  if (position.netPayout <= 0) {
    if (position.pendingBalance > 0) {
      throw new ServiceError(
        `Bạn đang có ${position.pendingLabel} tiền tạm giữ từ các đơn chưa hoàn thành trận. Tiền sẽ chuyển sang khả dụng để rút ngay sau khi đơn hoàn thành.`,
      );
    }
    throw new ServiceError("Hiện tại bạn chưa có số dư khả dụng để rút");
  }

  const rawAmount = String(body.amount || "").replace(/[^\d]/g, "");
  const requestedAmount =
    body.withdrawAll === "1" || !rawAmount
      ? position.netPayout
      : Math.round(Number(rawAmount) || 0);

  if (requestedAmount <= 0) {
    throw new ServiceError("Vui lòng nhập số tiền muốn rút hợp lệ");
  }
  const minWithdraw = Math.min(50000, position.netPayout);
  if (requestedAmount < minWithdraw) {
    throw new ServiceError(
      `Số tiền rút tối thiểu là ${formatVnd(minWithdraw)}`,
    );
  }
  if (requestedAmount > position.netPayout) {
    throw new ServiceError(
      `Số tiền yêu cầu rút (${formatVnd(requestedAmount)}) vượt quá số dư thực nhận có thể rút (${position.netPayoutLabel})`,
    );
  }

  // Offset open cash commission debt if present
  const lines = await Ledger.find({ owner_id: owner._id }).lean();
  const marks = await marksFor(lines);
  const openCashRows = lines.filter(
    (row) =>
      row.type === "commission" &&
      !row.collected &&
      !ledger.isVoid(row, marks) &&
      ledger.commissionState(row, marks) === "open" &&
      ledger.netCommissionAmount(row, marks) > 0,
  );
  const settledCashIds = openCashRows
    .map((row) => row.booking_id)
    .filter(Boolean);
  const cashDebt = position.debt;

  const currentRate = rate.resolveRate() || 0.05;
  const netConsumedOnline = requestedAmount + cashDebt;
  const grossOnline =
    currentRate < 1
      ? Math.round(netConsumedOnline / (1 - currentRate))
      : netConsumedOnline;
  const onlineFee = Math.max(grossOnline - netConsumedOnline, 0);

  const todayIso = isoDate(new Date());
  const payoutCode = `PO${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
  const customNote = String(body.note || "").trim().slice(0, 200);
  const defaultNote =
    cashDebt > 0
      ? `Chủ sân yêu cầu rút tiền (đã cấn trừ ${formatVnd(cashDebt)} nợ hoa hồng TM)`
      : "Chủ sân yêu cầu rút tiền theo nhu cầu";

  const payout = await Payout.create({
    code: payoutCode,
    ownerId: owner._id,
    periodFrom: todayIso,
    periodTo: todayIso,
    cycle: "on_demand",
    grossOnline,
    onlineFee,
    cashDebt,
    netPayout: requestedAmount,
    ownerOwes: 0,
    bookingIds: settledCashIds,
    bankSnapshot: {
      bankName: bank.bankName || "",
      accountNumber: bank.accountNumber || "",
      accountName: bank.accountName || "",
      branch: bank.branch || "",
    },
    status: "pending",
    note: customNote || defaultNote,
    createdBy: owner._id,
  });

  if (settledCashIds.length > 0 && cashDebt > 0) {
    await ledger.appendLine({
      type: "adjustment",
      user_id: owner._id,
      owner_id: owner._id,
      payout_id: payout._id,
      amount: cashDebt,
      effect: 0,
      settled_booking_ids: settledCashIds,
      note: `Cấn trừ hoa hồng tiền mặt khi chủ sân rút tiền (${payoutCode})`,
    });
  }

  await ledger.appendLine({
    type: "withdrawal",
    user_id: owner._id,
    owner_id: owner._id,
    payout_id: payout._id,
    amount: requestedAmount,
    effect: -requestedAmount,
    settled_booking_ids: [],
    note: `Chủ sân yêu cầu rút tiền #${payoutCode}`,
  });

  clearCache();
  return payout;
}

module.exports = {
  page,
  closePeriod,
  markCommissionCollected,
  getPeriodStatusLabel,
  updatePayoutStatus,
  completeTransactionRefund,
  listPayouts,
  requestOwnerPayout,
};
