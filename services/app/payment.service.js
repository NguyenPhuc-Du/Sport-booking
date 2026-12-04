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

  // Mark any older pending attempts for this booking as expired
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
  if (tx) {
    const booking = await Booking.findById(tx.bookingId);
    return { booking, tx };
  }
  const booking = await Booking.findOne({ code: txnRef });
  return { booking, tx: null };
}

async function finalizePaidBooking({
  booking,
  tx,
  txnRef,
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
    const updateTx = {
      status: "succeeded",
      vnpResponseCode: "00",
      vnpTransactionNo: transactionNo || tx.vnpTransactionNo,
      vnpPayDate: payDate || tx.vnpPayDate,
      vnpBankCode: bankCode || tx.vnpBankCode,
      paidAt: new Date(),
    };
    if (source === "ipn") {
      updateTx.ipnReceivedAt = new Date();
      updateTx.rawIpn = raw || null;
    } else {
      updateTx.rawCallback = raw || null;
    }
    await PaymentTransaction.updateOne({ _id: tx._id }, { $set: updateTx });
    await PaymentTransaction.updateMany(
      { bookingId: booking._id, _id: { $ne: tx._id }, status: "pending" },
      { $set: { status: "expired" } },
    );
  }

  if (!updated) {
    // Already transitioned earlier (idempotent)
    return { alreadyPaid: true, booking };
  }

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

  const user = updated.userId
    ? await User.findById(updated.userId).select("fullName email").lean()
    : null;
  if (user?.email) {
    try {
      await mailService.sendBookingMail(user.email, {
        code: updated.code,
        customerName: user.fullName || updated.guestName || "Quý khách",
        vnpTransactionNo: updated.vnpTransactionNo,
        facilityName: updated.facilityName,
        courtName: updated.courtName,
        date: updated.date,
        time: updated.time,
        courtPrice: updated.courtPrice,
        discount: updated.discount,
        subtotal: updated.subtotal,
        voucherCode: updated.voucherCode,
        drinks: updated.drinks,
        drinkTotal: updated.drinkTotal,
        amount: updated.amount,
        items: updated.items || [],
      });
    } catch (error) {
      console.error("sendBookingMail error:", error);
    }
  }

  try {
    const dash = require("../owner/dashboard.service");
    await dash.invalidateByFacilityId(updated.facilityId);
  } catch (_) {}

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
  const user = booking.userId
    ? await User.findById(booking.userId).select("fullName email").lean()
    : null;
  if (user?.email) {
    try {
      await mailService.sendBookingMail(user.email, {
        code: booking.code,
        customerName: user.fullName || booking.guestName || "Quý khách",
        vnpTransactionNo: null,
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
      console.error("sendBookingMail (free) error:", error);
    }
  }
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
  };
  if (source === "ipn") {
    patch.ipnReceivedAt = new Date();
    patch.rawIpn = raw || null;
  } else {
    patch.rawCallback = raw || null;
  }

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
    const patch = {
      status: "failed",
      vnpResponseCode: responseCode || "99",
    };
    if (source === "ipn") {
      patch.ipnReceivedAt = new Date();
      patch.rawIpn = raw || null;
    } else {
      patch.rawCallback = raw || null;
    }
    await PaymentTransaction.updateOne(
      { _id: tx._id, status: "pending" },
      { $set: patch },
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
      try {
        const dash = require("../owner/dashboard.service");
        await dash.invalidateByFacilityId(cancelled.facilityId);
      } catch (_) {}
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

  // Already paid previously (idempotent handling)
  if (booking.status === "upcoming" || booking.status === "completed") {
    if (tx && source === "ipn" && !tx.ipnReceivedAt) {
      await PaymentTransaction.updateOne(
        { _id: tx._id },
        { $set: { ipnReceivedAt: new Date(), rawIpn: raw || null } },
      );
    }
    return {
      ok: true,
      bookingCode: booking.code,
      ipn: { RspCode: "02", Message: "Order already confirmed" },
    };
  }

  // Booking already cancelled (e.g. 15-min hold expired before payment finished)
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

  // Booking is pending_payment
  if (responseCode === "00") {
    await finalizePaidBooking({
      booking,
      tx,
      txnRef,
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
  return processGatewayResult({
    source: "return",
    txnRef: verified.txnRef,
    amount: verified.amount,
    responseCode: verified.responseCode,
    transactionNo: verified.transactionNo,
    payDate: verified.payDate,
    bankCode: verified.bankCode,
    raw: verified.raw,
  });
}

async function handleIpn(verified) {
  const result = await processGatewayResult({
    source: "ipn",
    txnRef: verified.txnRef,
    amount: verified.amount,
    responseCode: verified.responseCode,
    transactionNo: verified.transactionNo,
    payDate: verified.payDate,
    bankCode: verified.bankCode,
    raw: verified.raw,
  });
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
      txnRef,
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
async function processRefund({ booking, cancelledBy = "user", reason = "", ipAddr = "127.0.0.1" }) {
  const policy = refundPolicy.calculateRefund(booking, cancelledBy);
  let refundStatus = policy.status;

  if (policy.eligible && policy.amount > 0) {
    const succeededTx = await PaymentTransaction.findOne({
      bookingId: booking._id,
      status: "succeeded",
    }).sort({ createdAt: -1 });

    // Try VNPay Refund API if configured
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
      if (!gw.skipped && gw.ok) {
        refundStatus = "completed";
      }
    }

    if (succeededTx) {
      await PaymentTransaction.updateOne(
        { _id: succeededTx._id },
        {
          $set: {
            status: refundStatus === "completed" ? "refunded" : "refund_pending",
            refundAmount: policy.amount,
            refundStatus: refundStatus === "completed" ? "succeeded" : "pending",
            refundReason: reason || policy.reason,
            refundedAt: refundStatus === "completed" ? new Date() : null,
          },
        },
      );
    }

    try {
      await ledger.recordRefund(booking, {
        refundAmount: policy.amount,
        reason: reason || policy.reason,
      });
    } catch (error) {
      console.error("ledger.recordRefund error:", error);
    }
  }

  await Booking.updateOne(
    { _id: booking._id },
    {
      $set: {
        refundAmount: policy.amount,
        refundPercent: policy.percent,
        refundStatus,
        cancelledAt: new Date(),
        cancelledBy,
        cancelReason: reason || policy.reason,
      },
    },
  );

  // Release voucher if booking was unpaid or refunded 100%
  if (booking.status === "pending_payment" || policy.percent === 100) {
    await voucherStock.releaseVouchers(booking._id);
  }

  const cancelledAt = new Date();
  const finalReason = reason || policy.reason;

  // Notify customer by email whenever Owner cancels a booking, or when a paid booking is cancelled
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
          time: booking.time || `${booking.timeStart || ""} - ${booking.timeEnd || ""}`.trim(),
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
