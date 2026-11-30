const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    guestName: { type: String, default: "" },
    guestPhone: { type: String, default: "" },
    code: { type: String, required: true, unique: true, index: true },
    billCode: { type: String, default: "", index: true },
    status: {
      type: String,
      enum: ["pending_payment", "upcoming", "completed", "cancelled"],
      default: "pending_payment",
      index: true,
    },
    statusLabel: { type: String, default: "CHỜ THANH TOÁN" },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: "Venue", required: true },
    facilityName: { type: String, required: true },
    courtId: { type: mongoose.Schema.Types.ObjectId, ref: "Court", required: true },
    courtName: { type: String, required: true },
    date: { type: String, required: true },
    timeStart: { type: String, required: true },
    timeEnd: { type: String, required: true },
    time: { type: String, required: true },
    courtPrice: { type: Number, required: true },
    discount: { type: Number, default: 0 },
    drinks: {
      type: [
        {
          drinkId: { type: mongoose.Schema.Types.ObjectId, ref: "Drink" },
          name: { type: String, required: true },
          price: { type: Number, required: true, min: 0 },
          qty: { type: Number, required: true, min: 1 },
        },
      ],
      default: [],
    },
    drinkTotal: { type: Number, default: 0, min: 0 },
    /** Multi-court merge: mỗi phần tử = 1 sân/cơ sở. Top-level fields = item đầu (compat). */
    items: {
      type: [
        {
          facilityId: { type: mongoose.Schema.Types.ObjectId, ref: "Venue" },
          facilityName: { type: String, default: "" },
          courtId: { type: mongoose.Schema.Types.ObjectId, ref: "Court" },
          courtName: { type: String, default: "" },
          date: { type: String, required: true },
          timeStart: { type: String, required: true },
          timeEnd: { type: String, required: true },
          time: { type: String, required: true },
          hours: { type: Number, default: 1 },
          courtPrice: { type: Number, default: 0 },
          discount: { type: Number, default: 0 },
          drinkTotal: { type: Number, default: 0 },
          drinks: {
            type: [
              {
                drinkId: { type: mongoose.Schema.Types.ObjectId, ref: "Drink" },
                name: { type: String, required: true },
                price: { type: Number, required: true, min: 0 },
                qty: { type: Number, required: true, min: 1 },
              },
            ],
            default: [],
          },
          voucherCodes: { type: [String], default: [] },
          voucherDiscounts: {
            type: [
              {
                code: { type: String },
                applyScope: { type: String },
                discount: { type: Number, default: 0 },
              },
            ],
            default: [],
          },
        },
      ],
      default: [],
    },
    stockReleased: { type: Boolean, default: false },
    voucherReserved: { type: Boolean, default: false },
    voucherReleased: { type: Boolean, default: false },
    idempotencyKey: { type: String, default: null },
    paymentAttempts: { type: Number, default: 0 },
    latestTxnRef: { type: String, default: null },
    amount: { type: Number, required: true },
    /** Tổng trước giảm (court + drinks tất cả items) */
    subtotal: { type: Number, default: 0, min: 0 },
    voucherCode: { type: String, default: null },
    voucherCodes: { type: [String], default: [] },
    voucherDiscounts: {
      type: [
        {
          code: { type: String },
          applyScope: { type: String },
          discount: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    paymentMethod: { 
      type: String, 
      enum: ["vnpay", "cash", "voucher"],
      default: "vnpay" 
    },
    vnpTransactionNo: { type: String, default: null },
    vnpPayDate: { type: String, default: null },
    paidAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null }, 
    bookedAt: { type: String, default: "" },
    refundAmount: { type: Number, default: 0, min: 0 },
    refundPercent: { type: Number, default: 0, min: 0, max: 100 },
    refundStatus: {
      type: String,
      enum: ["none", "pending", "completed", "not_applicable"],
      default: "none",
    },
    cancelledAt: { type: Date, default: null },
    cancelledBy: {
      type: String,
      enum: ["user", "owner", "system", null],
      default: null,
    },
    cancelReason: { type: String, default: "" },
  },
  { timestamps: true }
);

bookingSchema.index({ facilityId: 1, createdAt: -1 });
bookingSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
    name: "uniq_user_idempotency",
  },
);

bookingSchema.index(
  { courtId: 1, date: 1, timeStart: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["pending_payment", "upcoming", "completed"] },
    },
    name: "uniq_active_slot",
  }
);

bookingSchema.index(
  { facilityId: 1, date: 1, status: 1 },
  { name: "facility_date_status" },
);

module.exports = mongoose.model("Booking", bookingSchema, "bookings");