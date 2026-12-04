const { ledgerRepository } = require("./ledger.repository");
const { bookingRepository } = require("./booking.repository");
const { userRepository } = require("./user.repository");
const { TZ } = require("./base.repository");

const CASHFLOW_TYPES = ["payment", "refund", "withdrawal"];

function aggregateByMonth(fromDate, toDate) {
  return ledgerRepository.aggregate([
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
  return ledgerRepository.aggregate([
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
  return bookingRepository.aggregate([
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
          ten: { $ifNull: ["$facilityName", "Chưa rõ sân"] },
          m: { $month: { date: "$createdAt", timezone: TZ } },
        },
        total: { $sum: "$amount" },
      },
    },
  ]);
}

function aggregateByRange(fromDate, toDate) {
  return ledgerRepository.aggregate([
    {
      $match: {
        type: { $in: CASHFLOW_TYPES },
        created_at: { $gte: fromDate, $lte: toDate },
      },
    },
    { $group: { _id: "$type", total: { $sum: "$amount" }, dem: { $sum: 1 } } },
  ]);
}

function findUsersByIds(ids) {
  return userRepository.find({ _id: { $in: ids } }).select("fullName email").lean();
}

module.exports = {
  CASHFLOW_TYPES,
  aggregateByMonth,
  aggregateByUser,
  aggregateByFacility,
  aggregateByRange,
  findUsersByIds,
};
