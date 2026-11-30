const Campaign = require("../../models/campaign.model");
const Voucher = require("../../models/finance.model");
const { nowInVietnam } = require("../app/slot.service");

const ADVANCE_MONTHS = 1;

function fail(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function addCalendarMonths(isoDate, months) {
  const [year, month, day] = String(isoDate).split("-").map(Number);
  const anchor = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const result = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), Math.min(day, lastDay)),
  );
  return result.toISOString().slice(0, 10);
}

function advanceDateMax(today) {
  return addCalendarMonths(today || nowInVietnam().date, ADVANCE_MONTHS);
}

async function listUsableVouchers(venueIds) {
  const ids = (venueIds || []).filter(Boolean);
  if (!ids.length) return [];
  const now = new Date();
  const campaigns = await Campaign.find({
    deleted: false,
    status: "active",
    $or: [{ venue_ids: { $in: ids } }, { venue_id: { $in: ids } }],
  })
    .select("_id venue_id venue_ids")
    .lean();
  const campaignIds = campaigns.map((c) => c._id);
  const campaignVenuesMap = new Map(
    campaigns.map((c) => [
      String(c._id),
      [
        ...new Set(
          (Array.isArray(c.venue_ids) && c.venue_ids.length
            ? c.venue_ids
            : [c.venue_id]
          )
            .filter(Boolean)
            .map(String),
        ),
      ],
    ]),
  );
  const rows = await Voucher.find({
    deleted: false,
    status: "active",
    $or: [
      { venue_ids: { $in: ids } },
      { venue_id: { $in: ids } },
      ...(campaignIds.length ? [{ campaign_id: { $in: campaignIds } }] : []),
    ],
    start_date: { $lte: now },
    end_date: { $gte: now },
    $expr: { $lt: ["$used_count", "$quantity"] },
  })
    .select(
      "code name campaign_id venue_id venue_ids court_ids apply_scope day_type time_start time_end product_ids discount_type discount_value max_discount min_order_amount",
    )
    .sort({ code: 1 })
    .lean();

  return rows
    .filter((voucher) => (voucher.apply_scope || "court") !== "drink")
    .map((voucher) => {
      const fromCampaign = campaignVenuesMap.get(String(voucher.campaign_id)) || [];
      const vIds = [
        ...new Set(
          [
            ...fromCampaign,
            ...(Array.isArray(voucher.venue_ids) && voucher.venue_ids.length
              ? voucher.venue_ids
              : [voucher.venue_id]),
          ]
            .filter(Boolean)
            .map(String),
        ),
      ];
      return {
        code: voucher.code,
        name: voucher.name,
        venueId: String(voucher.venue_id || vIds[0] || ""),
        venueIds: vIds,
        courtIds: (voucher.court_ids || []).map(String),
        applyScope: voucher.apply_scope || "court",
        dayType: voucher.day_type || "all",
        timeStart: voucher.time_start || "",
        timeEnd: voucher.time_end || "",
        productIds: (voucher.product_ids || []).map(String),
        discountType: voucher.discount_type,
        discountValue: Number(voucher.discount_value) || 0,
        maxDiscount: voucher.max_discount == null ? null : Number(voucher.max_discount),
        minOrderAmount: Number(voucher.min_order_amount) || 0,
      };
    });
}

async function assertVoucherCapacity(codes, times) {
  const unique = [...new Set((codes || []).filter(Boolean))];
  const count = Number(times) || 1;
  if (!unique.length || count <= 1) return;
  const docs = await Voucher.find({ code: { $in: unique }, deleted: false })
    .select("code quantity used_count apply_scope")
    .lean();
  for (const code of unique) {
    const doc = docs.find((item) => item.code === code);
    if (!doc) throw fail(`Mã ${code} không hợp lệ`);
    if (doc.apply_scope === "account") {
      throw fail(`Mã ${code} chỉ dùng 1 lần cho mỗi tài khoản, không áp dụng khi đặt nhiều sân`);
    }
    const left = Math.max(0, (Number(doc.quantity) || 0) - (Number(doc.used_count) || 0));
    if (left < count) {
      throw fail(`Mã ${code} chỉ còn ${left} lượt, không đủ cho ${count} sân`);
    }
  }
}

async function assertVoucherScopes(codes, allowed, message) {
  const unique = [...new Set((codes || []).filter(Boolean))];
  if (!unique.length) return;
  const docs = await Voucher.find({ code: { $in: unique }, deleted: false })
    .select("code apply_scope")
    .lean();
  const scopes = new Map(docs.map((doc) => [doc.code, doc.apply_scope || "court"]));
  for (const code of unique) {
    const scope = scopes.get(code);
    if (scope && !allowed.includes(scope)) throw fail(message);
  }
}

async function releaseVoucherUses(codes) {
  const list = (codes || []).filter(Boolean);
  if (!list.length) return;
  const counts = new Map();
  list.forEach((code) => counts.set(code, (counts.get(code) || 0) + 1));
  await Promise.all([...counts.entries()].map(([code, times]) => Voucher.updateOne(
    { code, used_count: { $gte: times } },
    { $inc: { used_count: -times } },
  )));
}

async function consumeVoucherUses(codes, userId = null) {
  const unique = [...new Set((codes || []).filter(Boolean))];
  const consumed = [];
  try {
    for (const code of unique) {
      const current = await Voucher.findOne({ code, deleted: false }).lean();
      if (!current) throw fail(`Mã ${code} không hợp lệ`);
      if (current.apply_scope === "account") {
        if (!userId) throw fail(`Mã ${code} dành cho tài khoản đã đăng nhập`);
        if ((current.redeemed_user_ids || []).map(String).includes(String(userId))) {
          throw fail(`Tài khoản đã dùng mã ${code}`);
        }
      }
      const filter = {
        code,
        deleted: false,
        status: "active",
        $expr: { $lt: ["$used_count", "$quantity"] },
      };
      const update = { $inc: { used_count: 1 } };
      if (current.apply_scope === "account" && userId) {
        filter.redeemed_user_ids = { $ne: userId };
        update.$addToSet = { redeemed_user_ids: userId };
      }
      const updated = await Voucher.findOneAndUpdate(filter, update);
      if (!updated) throw fail(`Mã ${code} đã hết lượt sử dụng`);
      consumed.push(code);
    }
    return consumed;
  } catch (error) {
    await releaseVoucherUses(consumed);
    if (userId && consumed.length) {
      await Voucher.updateMany(
        { code: { $in: consumed }, apply_scope: "account" },
        { $pull: { redeemed_user_ids: userId } },
      );
    }
    throw error;
  }
}

module.exports = {
  advanceDateMax,
  listUsableVouchers,
  assertVoucherScopes,
  assertVoucherCapacity,
  consumeVoucherUses,
  releaseVoucherUses,
};
