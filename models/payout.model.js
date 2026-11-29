const mongoose = require("mongoose");

const payoutSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    periodFrom: { type: String, required: true },
    periodTo: { type: String, required: true },
    cycle: { type: String, default: "weekly" },
    grossOnline: { type: Number, default: 0 },
    onlineFee: { type: Number, default: 0 },
    cashDebt: { type: Number, default: 0 },
    netPayout: { type: Number, default: 0 },
    ownerOwes: { type: Number, default: 0 },
    bookingIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Booking" }],
      default: [],
    },
    bankSnapshot: {
      bankName: { type: String, default: "" },
      accountNumber: { type: String, default: "" },
      accountName: { type: String, default: "" },
      branch: { type: String, default: "" },
    },
    status: {
      type: String,
      enum: ["pending", "processing", "paid", "failed"],
      default: "pending",
      index: true,
    },
    transferRef: { type: String, default: "" },
    note: { type: String, default: "" },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true },
);

payoutSchema.index({ ownerId: 1, createdAt: -1 });
payoutSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model("Payout", payoutSchema, "payouts");
