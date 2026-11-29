const mongoose = require("mongoose");

const paymentTransactionSchema = new mongoose.Schema(
  {
    txnRef: { type: String, required: true, unique: true, index: true },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      index: true,
    },
    bookingCode: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    provider: {
      type: String,
      enum: ["vnpay", "cash"],
      default: "vnpay",
    },
    amount: { type: Number, required: true, min: 0 },
    attempt: { type: Number, default: 1, min: 1 },
    status: {
      type: String,
      enum: [
        "pending",
        "succeeded",
        "failed",
        "expired",
        "late_paid",
        "refund_pending",
        "refunded",
      ],
      default: "pending",
      index: true,
    },
    vnpTransactionNo: { type: String, default: null },
    vnpResponseCode: { type: String, default: null },
    vnpPayDate: { type: String, default: null },
    vnpBankCode: { type: String, default: null },
    ipnReceivedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    refundAmount: { type: Number, default: 0, min: 0 },
    refundStatus: {
      type: String,
      enum: ["none", "pending", "succeeded", "failed"],
      default: "none",
    },
    refundReason: { type: String, default: "" },
    refundedAt: { type: Date, default: null },
    rawCallback: { type: mongoose.Schema.Types.Mixed, default: null },
    rawIpn: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

paymentTransactionSchema.index({ bookingId: 1, createdAt: -1 });
paymentTransactionSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model(
  "PaymentTransaction",
  paymentTransactionSchema,
  "payment_transactions",
);
