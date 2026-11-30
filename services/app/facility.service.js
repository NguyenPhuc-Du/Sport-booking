const mongoose = require("mongoose");
const Venue = require("../../models/facilities.model");
const Court = require("../../models/court.model");
const CourtType = require("../../models/court-types.model");
const Campaign = require("../../models/campaign.model");
const Voucher = require("../../models/finance.model");
const drinkService = require("./drink.service");
const reviewService = require("./review.service");
const cache = require("../../helpers/memory-cache");

const TTL = 60 * 1000;

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

const ACTIVE_VENUE = { deleted: { $ne: true }, status: "active" };
const ACTIVE_COURT = { deleted: { $ne: true }, status: "active" };

function locationOf(v) {
  return [v.address, v.district, v.city].filter(Boolean).join(", ");
}

function hoursOf(v) {
  if (v.open_time && v.close_time) return `${v.open_time} - ${v.close_time}`;
  return "06:00 - 22:00 hàng ngày";
}

async function courtTypes() {
  return cache.remember("catalog:app-court-types", TTL, () => {
    return CourtType.find().sort({ name: 1 }).lean();
  });
}

async function courtTypeMap() {
  const types = await courtTypes();
  return new Map(types.map((t) => [String(t._id), t.name]));
}

async function listSports() {
  const types = await courtTypes();
  return [
    { id: "all", label: "Tất cả" },
    ...types.map((t) => ({ id: String(t._id), label: t.name })),
  ];
}

function sportsOf(courts, typeNames) {
  const ids = [...new Set(courts.map((c) => String(c.court_type_id)).filter((id) => typeNames.has(id)))];
  return { sportIds: ids, sports: ids.map((id) => typeNames.get(id)) };
}

async function listForHome({ sport = "all", q = "" } = {}) {
  const cacheKey = `app:home:${sport}:${q.trim().toLowerCase()}`;
  return cache.remember(cacheKey, TTL, () => loadHome({ sport, q }));
}

async function loadHome({ sport = "all", q = "" } = {}) {
  const filter = { ...ACTIVE_VENUE };
  if (q.trim()) {
    const re = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: re }, { address: re }, { city: re }, { district: re }];
  }

  const venues = await Venue.find(filter)
    .select("name address district city is_featured image_url")
    .sort({ is_featured: -1, created_at: -1 })
    .lean();
  const venueIds = venues.map((v) => v._id);
  const [courts, typeNames, stats] = await Promise.all([
    venueIds.length
      ? Court.find({
          ...ACTIVE_COURT,
          venue_id: { $in: venueIds },
        })
          .select("venue_id court_type_id")
          .lean()
      : [],
    courtTypeMap(),
    reviewService.aggregatesForFacilities(venueIds),
  ]);

  const byVenue = new Map();
  for (const c of courts) {
    const k = String(c.venue_id);
    if (!byVenue.has(k)) byVenue.set(k, []);
    byVenue.get(k).push(c);
  }

  let facilities = venues.map((v) => {
    const { sports, sportIds } = sportsOf(byVenue.get(String(v._id)) || [], typeNames);
    const agg = stats.get(String(v._id)) || { count: 0, avg: 0 };
    return {
      id: String(v._id),
      name: v.name,
      location: locationOf(v),
      rating: agg.avg,
      reviews: agg.count,
      badge: v.is_featured ? "featured" : null,
      sports,
      sportIds,
      image: v.image_url || "",
    };
  });

  if (sport && sport !== "all") {
    facilities = facilities.filter((f) => f.sportIds.includes(sport));
  }
  return facilities;
}

async function getDetail(id) {
  if (!OBJECT_ID.test(id || "")) return null;
  return cache.remember(`app:facility:${id}`, TTL, () => loadDetail(id));
}

async function loadDetail(id) {
  const v = await Venue.findOne({ _id: id, ...ACTIVE_VENUE }).lean();
  if (!v) return null;

  const [courts, typeNames, reviewList] = await Promise.all([
    Court.find({ ...ACTIVE_COURT, venue_id: v._id })
      .select("name surface capacity court_type_id")
      .lean(),
    courtTypeMap(),
    reviewService.listForFacility(v._id),
  ]);
  const { sports, sportIds } = sportsOf(courts, typeNames);
  const reviewCount = reviewList.length;
  const ratingAvg = reviewCount
    ? Math.round(
        (reviewList.reduce((sum, r) => sum + Number(r.rating || 0), 0) /
          reviewCount) *
          10,
      ) / 10
    : 0;

  return {
    id: String(v._id),
    name: v.name,
    location: locationOf(v),
    hours: hoursOf(v),
    phone: v.phone || "",
    rating: ratingAvg,
    reviews: reviewCount,
    badge: v.is_featured ? "featured" : null,
    description: v.description || "",
    sports,
    sportIds,
    image: v.image_url || "",
    images: v.image_url ? [v.image_url] : [],
    courts: courts.map((c) => ({
      id: String(c._id),
      name: c.name,
      surface: c.surface || "",
      capacity: c.capacity || "",
    })),
    reviewList: reviewList.map((r) => ({
      id: r.id,
      author: r.author,
      rating: r.rating,
      date: r.createdAt,
      text: r.text,
      ownerReply: r.ownerReply,
      ownerReplyDate: r.ownerReplyAt,
    })),
  };
}

async function getVenue(id) {
  if (!OBJECT_ID.test(id || "")) return null;
  return cache.remember(`app:venue:${id}`, TTL, () => {
    return Venue.findOne({ _id: id, ...ACTIVE_VENUE }).lean();
  });
}

async function getCourt(venueId, courtId) {
  if (courtId && !OBJECT_ID.test(courtId)) return null;
  const filter = { ...ACTIVE_COURT, venue_id: venueId };
  if (courtId) filter._id = courtId;
  return Court.findOne(filter).lean();
}

async function getVenueAndCourt(facilityId, courtId) {
  if (!courtId) return null;
  const venue = await getVenue(facilityId);
  if (!venue) return null;
  const court = await getCourt(venue._id, courtId);
  if (!court) return null;
  return { venue, court };
}

async function listCheckoutOptions(facilityId, courtId = null, userId = null) {
  if (!facilityId || !mongoose.Types.ObjectId.isValid(facilityId)) {
    const err = new Error("Thiếu cơ sở");
    err.status = 400;
    throw err;
  }

  const now = new Date();
  const campaignIds = await Campaign.find({
    deleted: false,
    status: "active",
    $or: [{ venue_ids: facilityId }, { venue_id: facilityId }],
  }).distinct("_id");
  const [vouchers, drinks] = await Promise.all([
    Voucher.find({
      deleted: false,
      // Không lấy inactive; expired nhưng còn hạn+còn lượt vẫn hiện (lệch sync sau gia hạn)
      status: { $ne: "inactive" },
      $or: [
        { venue_ids: facilityId },
        { venue_id: facilityId },
        ...(campaignIds.length ? [{ campaign_id: { $in: campaignIds } }] : []),
      ],
      start_date: { $lte: now },
      end_date: { $gte: now },
      $expr: { $lt: ["$used_count", "$quantity"] },
    })
      .select(
        "code name apply_scope day_type time_start time_end discount_type discount_value max_discount min_order_amount quantity used_count product_ids court_ids redeemed_user_ids",
      )
      .lean(),
    drinkService.listForVenue(facilityId),
  ]);

  const venueDrinkIds = new Set((drinks || []).map((d) => String(d.id)));
  const uid = userId ? String(userId) : "";

  const scopeLabel = {
    court: "tiền sân",
    drink: "đồ uống",
    order: "hoá đơn",
    account: "1 lần/tài khoản",
  };
  const dayLabel = {
    all: "mọi ngày",
    weekday: "T2–T6",
    weekend: "T7–CN",
  };

  const selectedCourtId = courtId ? String(courtId) : "";
  const visibleVouchers = vouchers.filter((v) => {
    const scope = v.apply_scope || "court";
    // Voucher 1 lần/TK: đã dùng thì không hiện lại cho user đó
    if (scope === "account" && uid) {
      const redeemed = (v.redeemed_user_ids || []).map(String);
      if (redeemed.includes(uid)) return false;
    }
    // Voucher đồ uống: chỉ hiện nếu còn món khớp tại cơ sở (hoặc không giới hạn món)
    if (scope === "drink") {
      const rawProducts = (v.product_ids || []).map(String).filter(Boolean);
      if (rawProducts.length && !rawProducts.some((id) => venueDrinkIds.has(id))) {
        return false;
      }
    }
    const scopedCourts = Array.isArray(v.court_ids)
      ? v.court_ids.map(String).filter(Boolean)
      : [];
    if (!selectedCourtId || !scopedCourts.length) return true;
    return scopedCourts.includes(selectedCourtId);
  });

  return {
    vouchers: visibleVouchers.map((v) => {
      const scope = v.apply_scope || "court";
      const day = dayLabel[v.day_type || "all"] || "mọi ngày";
      const time =
        v.time_start && v.time_end
          ? `${v.time_start}-${v.time_end}`
          : "cả ngày";
      const isFullPercent =
        v.discount_type === "percent" && Number(v.discount_value) >= 100;
      const effectiveMax = isFullPercent ? 0 : Number(v.max_discount) || 0;
      const valueText =
        v.discount_type === "percent"
          ? `Giảm ${v.discount_value}%${effectiveMax > 0 ? ` tối đa ${effectiveMax.toLocaleString("vi-VN")}đ` : ""}`
          : `Giảm ${Number(v.discount_value || 0).toLocaleString("vi-VN")}đ`;
      const rawProducts = (v.product_ids || []).map(String).filter(Boolean);
      const localProducts = rawProducts.filter((id) => venueDrinkIds.has(id));
      // Nếu voucher đồ uống áp dụng nhiều cơ sở mà cơ sở hiện tại có sản phẩm khác ID, cho phép áp dụng toàn bộ nước tại cơ sở này
      const effectiveProductIds =
        rawProducts.length > 0 && localProducts.length > 0 ? localProducts : [];
      const globalRemaining = Math.max((v.quantity || 0) - (v.used_count || 0), 0);
      // Với mã 1 lần/TK: mỗi user còn đúng 1 lượt (nếu còn trong pool)
      const remaining =
        scope === "account" ? (globalRemaining > 0 ? 1 : 0) : globalRemaining;
      return {
        code: v.code,
        name: v.name,
        description: `${v.name} · giảm ${scopeLabel[scope] || scope} · ${day} · ${time}`,
        applyScope: scope,
        discountType: v.discount_type,
        discountValue: v.discount_value,
        maxDiscount: effectiveMax,
        minOrderAmount: v.min_order_amount || 0,
        dayType: v.day_type || "all",
        timeStart: v.time_start || "",
        timeEnd: v.time_end || "",
        productIds: effectiveProductIds,
        courtIds: (v.court_ids || []).map(String),
        valueText,
        remaining,
      };
    }),
    payments: [
      { id: "vnpay", title: "VNPay", description: "ATM / thẻ / QR ngân hàng" },
    ],
    drinks,
  };
}

module.exports = {
  listSports,
  listForHome,
  getDetail,
  getVenue,
  getCourt,
  getVenueAndCourt,
  listCheckoutOptions,
};
