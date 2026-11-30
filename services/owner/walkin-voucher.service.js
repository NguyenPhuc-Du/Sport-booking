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
    status: { $ne: "inactive" },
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
      "code name campaign_id venue_id venue_ids court_ids apply_scope day_type time_start time_end product_ids discount_type discount_value max_discount min_order_amount quantity used_count",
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
        quantity: Number(voucher.quantity) || 0,
        usedCount: Number(voucher.used_count) || 0,
      };
    });
}

async function assignVoucherCodes(codes, slots, requestedPerSlot) {
  const directed = Array.isArray(requestedPerSlot);
  const unique = directed
    ? [...new Set(requestedPerSlot.map((code) => String(code || "").trim().toUpperCase()).filter(Boolean))]
    : [...new Set((codes || []).filter(Boolean))];
  const codesPerSlot = (slots || []).map(() => []);
  if (!unique.length) return codesPerSlot;

  const vouchers = await listUsableVouchers(
    [...new Set(slots.map((slot) => slot.venueId).filter(Boolean))],
  );
  const byCode = new Map(vouchers.map((voucher) => [voucher.code, voucher]));
  const missing = unique.filter((code) => !byCode.has(code));
  if (missing.length) {
    throw fail(`Mã giảm giá không hợp lệ hoặc đã hết hạn: ${missing.join(", ")}`);
  }

  if (directed) {
    requestedPerSlot.forEach((raw, index) => {
      const code = String(raw || "").trim().toUpperCase();
      if (!code) return;
      const voucher = byCode.get(code);
      if (!slotMatchesVoucher(voucher, slots[index], true)) {
        throw fail(`Mã ${code} không áp dụng cho sân đã chọn`);
      }
      if (Number(slots[index].amount) < (Number(voucher.minOrderAmount) || 0)) {
        throw fail(`Sân chưa đủ đơn tối thiểu để dùng mã ${code}`);
      }
    });
  }

  unique.forEach((code) => {
    const voucher = byCode.get(code);
    const scoped = [];
    const priced = [];
    slots.forEach((slot, index) => {
      if (directed && String(requestedPerSlot[index] || "").trim().toUpperCase() !== code) return;
      if (!slotMatchesVoucher(voucher, slot, true)) return;
      scoped.push(index);
      if (Number(slot.amount) >= (Number(voucher.minOrderAmount) || 0)) priced.push(index);
    });
    if (!scoped.length) {
      throw fail(`Mã ${code} không áp dụng cho sân nào trong lần đặt này`);
    }
    if (!priced.length) {
      throw fail(`Chưa có sân nào đủ đơn tối thiểu để dùng mã ${code}`);
    }
    const targets = !directed && voucher.applyScope === "account" ? priced.slice(0, 1) : priced;
    const left = Math.max(0, (Number(voucher.quantity) || 0) - (Number(voucher.usedCount) || 0));
    if (left < targets.length) {
      throw fail(`Mã ${code} chỉ còn ${left} lượt, trong khi có ${targets.length} sân đủ điều kiện`);
    }
    targets.forEach((index) => codesPerSlot[index].push(code));
  });
  return codesPerSlot;
}

function slotMatchesVoucher(voucher, slot, ignoreMin) {
  const venueId = String(slot.venueId || "");
  const venues = voucher.venueIds || [];
  if (!venues.includes(venueId)) return false;
  const courts = voucher.courtIds || [];
  if (courts.length && !courts.includes(String(slot.courtId))) return false;
  if (voucher.dayType && voucher.dayType !== "all" && voucher.dayType !== dayKind(slot.date)) return false;
  if (voucher.timeStart || voucher.timeEnd) {
    if (!voucher.timeStart || !voucher.timeEnd || !slot.timeStart) return false;
    const at = minutesOf(slot.timeStart);
    if (at < minutesOf(voucher.timeStart) || at >= minutesOf(voucher.timeEnd)) return false;
  }
  if (!ignoreMin && Number(slot.amount) < (Number(voucher.minOrderAmount) || 0)) return false;
  return true;
}

function dayKind(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? "weekend" : "weekday";
}

function minutesOf(value) {
  const [hour, minute] = String(value || "0:0").slice(0, 5).split(":").map(Number);
  return hour * 60 + (minute || 0);
}

/**
 * Bill walk-in: 1 mã/loại.
 * Stack: sân + tài khoản (1 lần/TK). Hoá đơn đứng một mình.
 */
async function pickBillVoucher(codes, slots) {
  const unique = [...new Set((codes || []).filter(Boolean))];
  if (!unique.length) return null;
  const vouchers = await listUsableVouchers(
    [...new Set(slots.map((slot) => slot.venueId).filter(Boolean))],
  );
  const byCode = new Map(vouchers.map((item) => [item.code, item]));
  const selected = [];
  const byScope = new Map();
  for (const code of unique) {
    const voucher = byCode.get(code);
    if (!voucher) throw fail(`Mã ${code} không hợp lệ hoặc đã hết hạn`);
    const scope = voucher.applyScope || "court";
    if (!["court", "order", "account"].includes(scope)) {
      throw fail(`Mã ${code} không dùng được khi đặt sân tại quầy`);
    }
    if (byScope.has(scope)) {
      throw fail("Mỗi loại voucher chỉ được chọn 1 mã (sân / hoá đơn / tài khoản)");
    }
    const match = slots.find((slot) => slotMatchesVoucher(voucher, slot, true));
    if (!match) throw fail(`Mã ${voucher.code} không áp dụng cho sân nào trong bill`);
    const left = Math.max(0, (Number(voucher.quantity) || 0) - (Number(voucher.usedCount) || 0));
    if (left < 1) throw fail(`Mã ${voucher.code} đã hết lượt sử dụng`);
    byScope.set(scope, voucher);
    selected.push({ voucher, match });
  }
  if (byScope.has("order") && (byScope.has("court") || byScope.has("account"))) {
    throw fail("Voucher hoá đơn phải dùng riêng, không cộng với voucher sân / tài khoản");
  }
  const total = slots.reduce((sum, slot) => sum + (Number(slot.amount) || 0), 0);
  for (const { voucher } of selected) {
    const scope = voucher.applyScope || "court";
    if ((scope === "order" || scope === "account")
      && total < (Number(voucher.minOrderAmount) || 0)) {
      throw fail(`Tổng bill chưa đủ điều kiện áp dụng mã ${voucher.code}`);
    }
  }
  const primary = selected.find((row) => row.voucher.applyScope === "court") || selected[0];
  return {
    voucher: primary.voucher,
    match: primary.match,
    codes: selected.map((row) => row.voucher.code),
    vouchers: selected.map((row) => row.voucher),
  };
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
    // Account: 1 lần/bill (không nhân theo số sân)
    if (doc.apply_scope === "account") continue;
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
      const now = new Date();
      const filter = {
        code,
        deleted: false,
        status: { $ne: "inactive" },
        start_date: { $lte: now },
        end_date: { $gte: now },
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
  assignVoucherCodes,
  pickBillVoucher,
  consumeVoucherUses,
  releaseVoucherUses,
};
