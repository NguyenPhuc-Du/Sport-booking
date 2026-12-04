const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { userRepository: User } = require("../../repositories/user.repository");
const { facilityRepository: Venue } = require("../../repositories/facility.repository");
const { voucherRepository: Voucher } = require("../../repositories/finance.repository");
const { paymentTransactionRepository: PaymentTransaction } = require("../../repositories/ledger.repository");
const mailService = require("./mail.service");
const drinkService = require("./drink.service");
const voucherStock = require("./voucher-stock.service");
const refundPolicy = require("./refund-policy.service");
const vnpay = require("./vnpay.service");
const ledger = require("../admin/ledger.service");
const { clearCache } = require("../admin/admin-cache");

async function ownerIdOfFacility(facilityId) {
  if (!facilityId) return null;
  const venue = await Venue.findById(facilityId).select("owner_id").lean();
  return venue ? venue.owner_id : null;
}

function gatewaySourcePatch(source, raw) {
  return source === "ipn"
    ? { ipnReceivedAt: new Date(), rawIpn: raw || null }
    : { rawCallback: raw || null };
}

async function invalidateFacility(facilityId) {
  try {
    const dash = require("../owner/dashboard.service");
    await dash.invalidateByFacilityId(facilityId);
  } catch (_) {}
}

async function notifyBookingPaid(booking, vnpTransactionNo, label = "") {
  const user = booking.userId
    ? await User.findById(booking.userId).select("fullName email").lean()
    : null;
  if (!user?.email) return;
  try {
    await mailService.sendBookingMail(user.email, {
      code: booking.code,
      customerName: user.fullName || booking.guestName || "Quý khách",
      vnpTransactionNo,
      facilityName: booking.facilityName,
      courtName: booking.courtName,
      date: booking.date,
      time: booking.time,
      courtPrice: booking.courtPrice,
      discount: booking.discount,
      subtotal: booking.subtotal,
      voucherCode: booking.voucherCode,
      drinks: booking.drinks,
      drinkTotal: booking.drinkTotal,
      amount: booking.amount,
      items: booking.items || [],
    });
  } catch (error) {
    console.error(`sendBookingMail${label} error:`, error);
  }
}

async function createAttempt({ booking, ipAddr }) {
  const attempt = (Number(booking.paymentAttempts) || 0) + 1;
  const txnRef = attempt === 1 ? booking.code : `${booking.code}_R${attempt}`;
  const ownerId = await ownerIdOfFacility(booking.facilityId);

  const { url, createDate } = vnpay.createPaymentUrl({
    amount: booking.amount,
    orderId: txnRef,
    orderInfo: `Thanh toan dat san ${booking.code}`,
    ipAddr: ipAddr || "127.0.0.1",
    expireAt: booking.expiresAt,
  });

  await PaymentTransaction.updateMany(
    { bookingId: booking._id, status: "pending" },
    { $set: { status: "expired" } },
  );

  const tx = await PaymentTransaction.create({
    txnRef,
    bookingId: booking._id,
    bookingCode: booking.code,
    userId: booking.userId || null,
    ownerId,
    provider: "vnpay",
    amount: booking.amount,
    attempt,
    status: "pending",
    vnpPayDate: createDate,
  });

  await Booking.updateOne(
    { _id: booking._id },
    {
      $set: {
        paymentAttempts: attempt,
        latestTxnRef: txnRef,
        vnpPayDate: createDate,
      },
    },
  );

  return { txnRef, paymentUrl: url, transaction: tx };
}

async function findBookingByTxnRef(txnRef) {
  if (!txnRef) return { booking: null, tx: null };
  const tx = await PaymentTransaction.findOne({ txnRef });
  if (tx) return { booking: await Booking.findById(tx.bookingId), tx };
  return { booking: await Booking.findOne({ code: txnRef }), tx: null };
}

async function finalizePaidBooking({
  booking,
  tx,
  transactionNo,
  payDate,
  bankCode,
  raw,
  source,
}) {
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: "pending_payment" },
    {
      $set: {
        status: "upcoming",
        statusLabel: "SẮP DIỄN RA",
        vnpTransactionNo: transactionNo || null,
        vnpPayDate: payDate || booking.vnpPayDate || null,
        paidAt: new Date(),
        expiresAt: null,
      },
    },
    { returnDocument: "after" },
  );

  if (tx) {
    await PaymentTransaction.updateOne(
      { _id: tx._id },
      {
        $set: {
          status: "succeeded",
          vnpResponseCode: "00",
          vnpTransactionNo: transactionNo || tx.vnpTransactionNo,
          vnpPayDate: payDate || tx.vnpPayDate,
          vnpBankCode: bankCode || tx.vnpBankCode,
          paidAt: new Date(),
          ...gatewaySourcePatch(source, raw),
        },
      },
    );
    await PaymentTransaction.updateMany(
      { bookingId: booking._id, _id: { $ne: tx._id }, status: "pending" },
      { $set: { status: "expired" } },
    );
  }

  if (!updated) return { alreadyPaid: true, booking };

  // Backward compat: only increment voucher used_count if not atomically reserved on create
  if (updated.voucherCode && !updated.voucherReserved) {
    const codes = voucherStock.parseCodes(updated.voucherCode);
    if (codes.length) {
      await Voucher.updateMany(
        { code: { $in: codes } },
        { $inc: { used_count: 1 } },
      );
    }
  }

  try {
    await ledger.recordPaidBooking(updated);
  } catch (error) {
    console.error("ledger.recordPaidBooking error:", error);
  }

  await notifyBookingPaid(updated, updated.vnpTransactionNo);
  await invalidateFacility(updated.facilityId);
  return { alreadyPaid: false, booking: updated };
}

/** Đơn 0đ sau voucher — đã tạo status upcoming, chỉ ghi sổ + gửi mail */
async function recordFreeBooking(booking) {
  if (!booking) return null;
  try {
    await ledger.recordPaidBooking(booking);
  } catch (error) {
    console.error("ledger.recordPaidBooking (free) error:", error);
  }
  await notifyBookingPaid(booking, null, " (free)");
  clearCache();
  return booking;
}

async function recordLatePayment({
  booking,
  tx,
  txnRef,
  amount,
  transactionNo,
  payDate,
  bankCode,
  raw,
  source,
}) {
  const ownerId = await ownerIdOfFacility(booking.facilityId);
  const patch = {
    status: "late_paid",
    vnpResponseCode: "00",
    vnpTransactionNo: transactionNo || null,
    vnpPayDate: payDate || null,
    vnpBankCode: bankCode || null,
    paidAt: new Date(),
    refundAmount: amount,
    refundStatus: "pending",
    refundReason: "Thanh toán trễ sau khi đơn đã hết hạn giữ chỗ / bị hủy",
    ...gatewaySourcePatch(source, raw),
  };

  if (tx) {
    await PaymentTransaction.updateOne({ _id: tx._id }, { $set: patch });
  } else {
    await PaymentTransaction.create({
      txnRef,
      bookingId: booking._id,
      bookingCode: booking.code,
      userId: booking.userId || null,
      ownerId,
      provider: "vnpay",
      amount,
      attempt: (booking.paymentAttempts || 0) + 1,
      ...patch,
    });
  }
  clearCache();
}

async function markAttemptFailed({ booking, tx, responseCode, raw, source }) {
  if (tx) {
    await PaymentTransaction.updateOne(
      { _id: tx._id, status: "pending" },
      {
        $set: {
          status: "failed",
          vnpResponseCode: responseCode || "99",
          ...gatewaySourcePatch(source, raw),
        },
      },
    );
  }

  if (booking.status === "pending_payment") {
    const cancelled = await Booking.findOneAndUpdate(
      { _id: booking._id, status: "pending_payment" },
      {
        $set: {
          status: "cancelled",
          statusLabel: "THANH TOÁN THẤT BẠI",
          cancelledAt: new Date(),
          cancelledBy: "system",
          cancelReason: `Thanh toán thất bại (mã ${responseCode || "99"})`,
        },
      },
      { returnDocument: "after" },
    );
    if (cancelled) {
      await drinkService.releaseDrinks(cancelled._id);
      await voucherStock.releaseVouchers(cancelled._id);
      await invalidateFacility(cancelled.facilityId);
    }
  }
}

async function processGatewayResult({
  source,
  txnRef,
  amount,
  responseCode,
  transactionNo,
  payDate,
  bankCode,
  raw,
}) {
  const { booking, tx } = await findBookingByTxnRef(txnRef);
  if (!booking) {
    return {
      ok: false,
      bookingCode: txnRef || "",
      ipn: { RspCode: "01", Message: "Order not found" },
    };
  }
  if (Number(booking.amount) !== Number(amount)) {
    return {
      ok: false,
      bookingCode: booking.code,
      ipn: { RspCode: "04", Message: "Invalid amount" },
    };
  }

  if (booking.status === "upcoming" || booking.status === "completed") {
    if (tx && source === "ipn" && !tx.ipnReceivedAt) {
      await PaymentTransaction.updateOne(
        { _id: tx._id },
        { $set: gatewaySourcePatch("ipn", raw) },
      );
    }
    return {
      ok: true,
      bookingCode: booking.code,
      ipn: { RspCode: "02", Message: "Order already confirmed" },
    };
  }

  if (booking.status === "cancelled") {
    if (responseCode === "00") {
      await recordLatePayment({
        booking,
        tx,
        txnRef,
        amount,
        transactionNo,
        payDate,
        bankCode,
        raw,
        source,
      });
    }
    return {
      ok: false,
      bookingCode: booking.code,
      ipn: { RspCode: "02", Message: "Order already cancelled" },
    };
  }

  if (responseCode === "00") {
    await finalizePaidBooking({
      booking,
      tx,
      transactionNo,
      payDate,
      bankCode,
      raw,
      source,
    });
    return {
      ok: true,
      bookingCode: booking.code,
      ipn: { RspCode: "00", Message: "Success" },
    };
  }

  await markAttemptFailed({ booking, tx, responseCode, raw, source });
  return {
    ok: false,
    bookingCode: booking.code,
    ipn: { RspCode: "00", Message: "Confirmed" },
  };
}

async function handleReturn(verified) {
  return processGatewayResult({ ...verified, source: "return" });
}

async function handleIpn(verified) {
  const result = await processGatewayResult({ ...verified, source: "ipn" });
  return result.ipn;
}

/**
 * Reconciles a pending_payment booking against VNPay QueryDR before expiring it.
 * Returns true if the booking was actually paid on VNPay and recovered.
 */
async function reconcileBeforeExpire(booking) {
  if (!vnpay.hasGatewayApi() || !booking) return false;
  const txnRef = booking.latestTxnRef || booking.code;
  const tx = await PaymentTransaction.findOne({ txnRef });
  const txDate = tx?.vnpPayDate || booking.vnpPayDate;
  if (!txDate) return false;

  const check = await vnpay.queryTransaction({
    txnRef,
    transactionDate: txDate,
  });
  if (!check.skipped && check.ok && Number(check.amount) === Number(booking.amount)) {
    await finalizePaidBooking({
      booking,
      tx,
      transactionNo: check.transactionNo,
      payDate: txDate,
      bankCode: null,
      raw: check.raw,
      source: "ipn",
    });
    return true;
  }
  return false;
}

/**
 * Unified refund workflow for both user-initiated and owner-initiated cancellations.
 */
async function processRefund({
  booking,
  cancelledBy = "user",
  reason = "",
  ipAddr = "127.0.0.1",
}) {
  const policy = refundPolicy.calculateRefund(booking, cancelledBy);
  let refundStatus = policy.status;
  const finalReason = reason || policy.reason;

  if (policy.eligible && policy.amount > 0) {
    const succeededTx = await PaymentTransaction.findOne({
      bookingId: booking._id,
      status: "succeeded",
    }).sort({ createdAt: -1 });

    if (succeededTx && vnpay.hasGatewayApi()) {
      const gw = await vnpay.requestRefund({
        txnRef: succeededTx.txnRef,
        amount: policy.amount,
        transactionNo: succeededTx.vnpTransactionNo || booking.vnpTransactionNo,
        transactionDate: succeededTx.vnpPayDate || booking.vnpPayDate,
        isFull: policy.percent === 100,
        createBy: cancelledBy,
        ipAddr,
      });
      if (!gw.skipped && gw.ok) refundStatus = "completed";
    }

    if (succeededTx) {
      await PaymentTransaction.updateOne(
        { _id: succeededTx._id },
        {
          $set: {
            status: refundStatus === "completed" ? "refunded" : "refund_pending",
            refundAmount: policy.amount,
            refundStatus: refundStatus === "completed" ? "succeeded" : "pending",
            refundReason: finalReason,
            refundedAt: refundStatus === "completed" ? new Date() : null,
          },
        },
      );
    }

    try {
      await ledger.recordRefund(booking, {
        refundAmount: policy.amount,
        reason: finalReason,
      });
    } catch (error) {
      console.error("ledger.recordRefund error:", error);
    }
  }

  const cancelledAt = new Date();
  await Booking.updateOne(
    { _id: booking._id },
    {
      $set: {
        refundAmount: policy.amount,
        refundPercent: policy.percent,
        refundStatus,
        cancelledAt,
        cancelledBy,
        cancelReason: finalReason,
      },
    },
  );

  if (booking.status === "pending_payment" || policy.percent === 100) {
    await voucherStock.releaseVouchers(booking._id);
  }

  if (
    cancelledBy === "owner" ||
    policy.eligible ||
    booking.paidAt ||
    booking.status === "upcoming"
  ) {
    try {
      const rawUserId =
        booking.userId && typeof booking.userId === "object" && booking.userId._id
          ? booking.userId._id
          : booking.userId;
      let user = rawUserId
        ? await User.findById(rawUserId).select("fullName email").lean()
        : null;
      if (!user && booking.guestPhone) {
        user = await User.findOne({
          phone: booking.guestPhone,
          deleted_at: null,
        })
          .select("fullName email")
          .lean();
      }
      if (user?.email) {
        await mailService.sendBookingCancelledMail(user.email, {
          code: booking.code,
          customerName: user.fullName || booking.guestName || "Quý khách",
          facilityName: booking.facilityName,
          courtName: booking.courtName,
          date: booking.date,
          time:
            booking.time ||
            `${booking.timeStart || ""} - ${booking.timeEnd || ""}`.trim(),
          amount: booking.amount,
          refundAmount: policy.amount,
          refundPercent: policy.percent,
          refundStatus,
          cancelledBy,
          cancelledAt,
          cancelReason: finalReason,
          items: booking.items || [],
        });
      }
    } catch (error) {
      console.error("sendBookingCancelledMail error:", error);
    }
  }

  return {
    amount: policy.amount,
    percent: policy.percent,
    status: refundStatus,
    reason: finalReason,
  };
}

async function isPaid(code) {
  return (
    (await Booking.exists({
      code,
      status: { $in: ["upcoming", "completed"] },
    })) != null
  );
}

module.exports = {
  createAttempt,
  recordFreeBooking,
  handleReturn,
  handleIpn,
  reconcileBeforeExpire,
  processRefund,
  isPaid,
};
