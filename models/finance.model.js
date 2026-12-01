const mongoose = require("mongoose");

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const voucherSchema = new mongoose.Schema(
  {
    campaign_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
      index: true,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    owner_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
    },
    venue_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Venue",
      required: true,
    },
    venue_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Venue",
      },
    ],
    court_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Court",
      },
    ],
    apply_scope: {
      type: String,
      enum: ["court", "drink", "order", "account"],
      default: "court",
      required: true,
    },
    /** Voucher account: mỗi userId chỉ dùng 1 lần */
    redeemed_user_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    day_type: {
      type: String,
      enum: ["all", "weekday", "weekend"],
      default: "all",
      required: true,
    },
    time_start: {
      type: String,
      default: "",
      validate: {
        validator(v) {
          return !v || HHMM.test(v);
        },
        message: "time_start phải dạng HH:mm",
      },
    },
    time_end: {
      type: String,
      default: "",
      validate: {
        validator(v) {
          return !v || HHMM.test(v);
        },
        message: "time_end phải dạng HH:mm",
      },
    },
    product_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Drink",
      },
    ],
    discount_type: {
      type: String,
      required: true,
      enum: ["percent", "fixed"],
    },
    deleted: {
      type: Boolean,
      default: false,
    },
    discount_value: {
      type: Number,
      required: true,
      min: 0,
    },
    max_discount: {
      type: Number,
      min: 0,
    },
    min_order_amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    quantity: {
      type: Number,
      required: true,
      min: 0,
    },
    used_count: {
      type: Number,
      default: 0,
      min: 0,
    },
    start_date: {
      type: Date,
      required: true,
    },
    end_date: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["active", "inactive", "expired"],
      default: "active",
    },
  },
  {
    timestamps: true,
  },
);

voucherSchema.index({ venue_id: 1, status: 1, deleted: 1 });
voucherSchema.index({ venue_ids: 1, status: 1, deleted: 1 });
voucherSchema.index({ court_ids: 1, status: 1, deleted: 1 });
voucherSchema.index({ owner_id: 1, deleted: 1 });
// Mỗi chủ sân tự quản lý mã riêng — không trùng trong cùng owner (bản chưa xoá)
voucherSchema.index(
  { owner_id: 1, code: 1 },
  { unique: true, partialFilterExpression: { deleted: false } },
);

const Voucher = mongoose.model("voucher", voucherSchema, "voucher");

module.exports = Voucher;
