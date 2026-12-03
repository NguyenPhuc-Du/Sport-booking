const Ledger = require("../../models/ledger-entry.model");
const Booking = require("../../models/booking.model");
const User = require("../../models/user.model");

const TZ = "Asia/Ho_Chi_Minh";
const CASHFLOW_TYPES = ["payment", "refund", "withdrawal"];

function aggregateByMonth(fromDate, toDate) {
  return Ledger.aggregate([
    {
      $match: {
        type: { $in: CASHFLOW_TYPES },
        created_at: { $gte: fromDate, $lte: toDate },
      },
    },
    {
      $group: {
        _id: {
          y: { $year: { date: "$created_at", timezone: TZ } },
          m: { $month: { date: "$created_at", timezone: TZ } },
          type: "$type",
        },
        total: { $sum: "$amount" },
      },
    },
  ]);
}

function aggregateByUser(fromDate, toDate) {
  return Ledger.aggregate([
    { $match: { type: "payment", created_at: { $gte: fromDate, $lte: toDate } } },
    {
      $group: {
        _id: {
          owner: "$owner_id",
          user: "$user_id",
          y: { $year: { date: "$created_at", timezone: TZ } },
        },
        total: { $sum: "$amount" },
      },
    },
  ]);
}

function aggregateByFacility(fromDate, toDate) {
  return Booking.aggregate([
    {
      $match: {
        status: { $in: ["upcoming", "completed"] },
        createdAt: { $gte: fromDate, $lte: toDate },
      },
    },
    {
      $group: {
        _id: {
          id: "$facilityId",
          name: { $ifNull: ["$facilityName", "Chưa rõ sân"] },
          m: { $month: { date: "$createdAt", timezone: TZ } },
        },
        total: { $sum: "$amount" },
      },
    },
  ]);
}

function aggregateByRange(fromDate, toDate) {
  return Ledger.aggregate([
    {
      $match: {
        type: { $in: CASHFLOW_TYPES },
        created_at: { $gte: fromDate, $lte: toDate },
      },
    },
    { $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } },
  ]);
}

function findUsersByIds(ids) {
  return User.find({ _id: { $in: ids } }).select("fullName email").lean();
}

module.exports = {
  aggregateByMonth,
  aggregateByUser,
  aggregateByFacility,
  aggregateByRange,
  findUsersByIds,
};
