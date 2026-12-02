const { randomInt } = require("crypto");
const Voucher = require("../../models/finance.model");
const Campaign = require("../../models/campaign.model");
const Drink = require("../../models/drink.model");
const facilityService = require("./facility.service");
const {
  formatShortDateTime: formatDate,
  formatDateTimeLocal,
  formatVnd,
} = require("../../helpers/format");
const { escapeRegex } = require("../../helpers/query-filter");
const { mergeAdvanced, advFilterFields } = require("../../helpers/owner-advanced-filter");

const SCOPE_LABEL = {
  court: "Tiền sân",
  order: "Hoá đơn",
  account: "1 lần / tài khoản",
};
const DAY_LABEL = {
  all: "Mọi ngày",
  weekday: "T2–T6",
  weekend: "T7–CN",
};
const ACCOUNT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ACCOUNT_CODE_LENGTH = 10;

function randomAccountCode() {
  let code = "";
  for (let i = 0; i < ACCOUNT_CODE_LENGTH; i += 1) {
    code += ACCOUNT_CODE_ALPHABET[randomInt(ACCOUNT_CODE_ALPHABET.length)];
  }
  return code;
}

async function generateAccountVoucherCode(ownerId, exceptId) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = randomAccountCode();
    const find = { owner_id: ownerId, code };
    if (exceptId) find._id = { $ne: exceptId };
    const exists = await Voucher.exists(find);
    if (!exists) return code;
  }
  const err = new Error("Không tạo được mã voucher không trùng. Vui lòng thử lại.");
  err.status = 400;
  throw err;
}

function normalizeProductIds(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map(String).filter(Boolean))];
}

function normalizeVenueIds(raw, fallbackVenueId) {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cleaned = [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
  if (cleaned.length) return cleaned;
  const fallback = fallbackVenueId
    ? String(fallbackVenueId._id || fallbackVenueId).trim()
    : "";
  return fallback ? [fallback] : [];
}

function normalizeCourtIds(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
}

async function resolveCampaignCourtIds(campaignVenueIds, rawCourtIds) {
  const venueIds = (campaignVenueIds || []).map(String).filter(Boolean);
  if (!venueIds.length) {
    const err = new Error("Chương trình chưa có cơ sở áp dụng");
    err.status = 400;
    throw err;
  }
  const requested = normalizeCourtIds(rawCourtIds);
  if (!requested.length) {
    const err = new Error("Vui lòng chọn ít nhất 1 sân con áp dụng voucher");
    err.status = 400;
    throw err;
  }
  const courts = await facilityService.getCourtsByVenueIds(venueIds);
  const allowed = new Map(
    (courts || []).map((court) => [
      String(court._id),
      {
        _id: String(court._id),
        venue_id: String(court.venue_id._id || court.venue_id),
        name: court.name,
      },
    ]),
  );
  const valid = requested.filter((id) => allowed.has(id));
  if (!valid.length) {
    const err = new Error(
      "Sân con đã chọn không thuộc các cơ sở của chương trình này",
    );
    err.status = 400;
    throw err;
  }
  return {
    courtIds: valid,
    venueIdsFromCourts: [
      ...new Set(valid.map((id) => allowed.get(id).venue_id)),
    ],
  };
}

function extractCourtMeta(item) {
  const rawCourts = Array.isArray(item.court_ids) ? item.court_ids : [];
  const courtIds = [];
  const courtNames = [];
  rawCourts.forEach((court) => {
    if (!court) return;
    const idStr = String(court._id || court);
    if (!courtIds.includes(idStr)) {
      courtIds.push(idStr);
      if (typeof court === "object" && court.name) {
        courtNames.push(court.name);
      }
    }
  });
  return {
    court_ids: courtIds,
    court_names: courtNames,
    court_names_label: courtNames.length ? courtNames.join(", ") : "—",
  };
}

async function resolveOwnerVenueIds(ownerId, rawVenueIds, fallbackVenueId) {
  const ownedVenues = await facilityService.getAllVenueByOwnerId(ownerId);
  const ownedSet = new Set(ownedVenues.map((v) => String(v._id)));
  const requested = normalizeVenueIds(rawVenueIds, fallbackVenueId);
  const valid = requested.filter((id) => ownedSet.has(String(id)));
  if (!valid.length) {
    const fallback = fallbackVenueId
      ? String(fallbackVenueId._id || fallbackVenueId)
      : "";
    if (fallback && ownedSet.has(fallback)) return [fallback];
    const err = new Error("Vui lòng chọn ít nhất 1 cơ sở hợp lệ để áp dụng voucher");
    err.status = 400;
    throw err;
  }
  return valid;
}

async function expandDrinkProductsAcrossVenues(productIds, venueIds) {
  const ids = normalizeProductIds(productIds);
  if (!ids.length || !venueIds || venueIds.length <= 1) return ids;
  const selectedDrinks = await Drink.find({
    _id: { $in: ids },
    status: "active",
  })
    .select("name")
    .lean();
  const names = [
    ...new Set(
      selectedDrinks
        .map((d) => String(d.name || "").trim())
        .filter(Boolean),
    ),
  ];
  if (!names.length) return ids;
  const regexes = names.map((n) => new RegExp(`^${escapeRegex(n)}$`, "i"));
  const siblingDrinks = await Drink.find({
    venueId: { $in: venueIds },
    status: "active",
    $or: regexes.map((r) => ({ name: r })),
  })
    .select("_id")
    .lean();
  return [
    ...new Set([
      ...ids,
      ...siblingDrinks.map((d) => String(d._id)),
    ]),
  ];
}

function parseScopeFields(body) {
  const apply_scope = ["court", "order", "account"].includes(body.apply_scope)
    ? body.apply_scope
    : "court";
  const day_type = ["all", "weekday", "weekend"].includes(body.day_type)
    ? body.day_type
    : "all";
  const time_start = (body.time_start || "").trim();
  const time_end = (body.time_end || "").trim();
  return { apply_scope, day_type, time_start, time_end, product_ids: [] };
}

function mapVoucherDisplay(item) {
  const now = new Date();
  const isOutOfUses = item.quantity > 0 && item.used_count >= item.quantity;
  const isExpiredDate = item.end_date && new Date(item.end_date) < now;

  // 1. Quá hạn ngày kết thúc -> Luôn là hết hạn
  if (isExpiredDate) {
    item.status = "expired";
    item.status_label = "hết hạn";
  } else if (item.status === "inactive") {
    // 2. Còn thời hạn nhưng chủ sân chủ động tạm ngưng -> Tạm ngưng
    item.status = "inactive";
    item.status_label = "tạm ngưng";
  } else if (isOutOfUses) {
    // 3. Còn thời hạn nhưng hết lượt dùng -> Hết lượt
    item.status = "expired";
    item.status_label = "hết lượt";
  } else {
    // 4. Đang hoạt động
    item.status = "active";
    item.status_label = "hoạt động";
  }

  item.display_value = formatVnd(item.discount_value);
  item.display_minorder = formatVnd(item.min_order_amount || 0);
  item.percentUsed =
    item.apply_scope === "account"
      ? 0
      : item.quantity > 0
        ? (item.used_count / item.quantity) * 100
        : 0;
  item.start_date_display = formatDate(item.start_date);
  item.end_date_display = formatDate(item.end_date);
  item.apply_scope = item.apply_scope || "court";
  item.day_type = item.day_type || "all";
  item.scope_label = SCOPE_LABEL[item.apply_scope] || item.apply_scope;
  const dayPart = DAY_LABEL[item.day_type] || item.day_type;
  if (item.time_start && item.time_end) {
    item.time_label = `${dayPart} · ${item.time_start}-${item.time_end}`;
  } else {
    item.time_label = dayPart;
  }
  item.product_ids = (item.product_ids || []).map(String);
  item.redeemed_count = Array.isArray(item.redeemed_user_ids)
    ? item.redeemed_user_ids.length
    : 0;
  const venueMeta = extractVenueMeta(item);
  item.venue_ids = venueMeta.venue_ids;
  item.venue_names = venueMeta.venue_names;
  item.venue_names_label = venueMeta.venue_name;
  const courtMeta = extractCourtMeta(item);
  item.court_ids = courtMeta.court_ids;
  item.court_names = courtMeta.court_names;
  item.court_names_label = courtMeta.court_names_label;
  return item;
}

function extractVenueMeta(item) {
  const rawVenues =
    Array.isArray(item.venue_ids) && item.venue_ids.length
      ? item.venue_ids
      : item.venue_id
        ? [item.venue_id]
        : [];
  const venueIdStrings = [];
  const venueNames = [];
  rawVenues.forEach((v) => {
    if (!v) return;
    const idStr = String(v._id || v);
    if (!venueIdStrings.includes(idStr)) {
      venueIdStrings.push(idStr);
      if (typeof v === "object" && v.name) {
        venueNames.push(v.name);
      }
    }
  });
  if (
    !venueNames.length &&
    item.venue_id &&
    typeof item.venue_id === "object" &&
    item.venue_id.name
  ) {
    venueNames.push(item.venue_id.name);
  }
  return {
    venue_ids: venueIdStrings,
    venue_names: venueNames,
    venue_name: venueNames.length ? venueNames.join(", ") : "—",
  };
}

module.exports.listDrinksByVenue = async (venueId) => {
  if (!venueId) return [];
  return Drink.find({
    venueId,
    status: "active",
  })
    .select("name price stock venueId")
    .sort({ name: 1 })
    .lean();
};

module.exports.listDrinksByVenues = async (venueIds) => {
  const ids = (venueIds || []).filter(Boolean);
  if (!ids.length) return [];
  const rows = await Drink.find({
    venueId: { $in: ids },
    status: "active",
  })
    .populate("venueId", "name")
    .select("name price stock venueId")
    .sort({ name: 1 })
    .lean();
  return rows.map((d) => ({
    _id: d._id,
    name: d.name,
    price: d.price,
    stock: d.stock,
    venueId: d.venueId && d.venueId._id ? String(d.venueId._id) : String(d.venueId || ""),
    venueName: d.venueId && d.venueId.name ? d.venueId.name : "",
  }));
};

async function getOwnedCampaign(campaignId, ownerId) {
  return Campaign.findOne({
    _id: campaignId,
    owner_id: ownerId,
    deleted: false,
  });
}

const VOUCHER_ADV_TYPES = {
  code: "chu",
  name: "chu",
  apply_scope: "chu",
  used_count: "so",
  quantity: "so",
  discount_value: "so",
  start_date: "ngay",
  end_date: "ngay",
  createdAt: "ngay",
};

const CAMPAIGN_ADV_TYPES = {
  name: "chu",
  description: "chu",
  status: "chu",
  start_date: "ngay",
  end_date: "ngay",
  createdAt: "ngay",
};

function buildVoucherFilter(query = {}) {
  const find = { deleted: false };
  const filter = {
    keyword: String(query.keyword || "").trim(),
    status: String(query.status || "").trim(),
    apply_scope: String(query.apply_scope || "").trim(),
    discount_type: String(query.discount_type || "").trim(),
    day_type: String(query.day_type || "").trim(),
    ...advFilterFields(query),
  };

  if (filter.keyword) {
    const regex = new RegExp(escapeRegex(filter.keyword), "i");
    find.$or = [{ code: regex }, { name: regex }];
  }

  const now = new Date();
  if (filter.status === "active") {
    find.status = "active";
    find.end_date = { $gte: now };
    find.$expr = { $lt: ["$used_count", "$quantity"] };
  } else if (filter.status === "inactive") {
    find.status = "inactive";
    find.end_date = { $gte: now };
  } else if (filter.status === "expired") {
    find.$or = [
      { status: "expired" },
      { end_date: { $lt: now } },
      { $expr: { $gte: ["$used_count", "$quantity"] } },
    ];
  } else {
    filter.status = "";
  }

  if (filter.apply_scope === "court") {
    // Tiền sân là mặc định của hệ thống, bao gồm cả các voucher cũ chưa có trường apply_scope
    find.apply_scope = { $in: ["court", null] };
  } else if (["order", "account"].includes(filter.apply_scope)) {
    find.apply_scope = filter.apply_scope;
  } else {
    filter.apply_scope = "";
  }

  if (["percent", "fixed"].includes(filter.discount_type)) {
    find.discount_type = filter.discount_type;
  } else {
    filter.discount_type = "";
  }

  if (filter.day_type === "all") {
    find.day_type = { $in: ["all", null] };
  } else if (["weekday", "weekend"].includes(filter.day_type)) {
    find.day_type = filter.day_type;
  } else {
    filter.day_type = "";
  }

  return { find: mergeAdvanced(find, query, VOUCHER_ADV_TYPES), filter };
}

module.exports.buildVoucherFilter = buildVoucherFilter;

function buildCampaignFilter(query = {}) {
  const find = { deleted: false };
  const filter = {
    keyword: String(query.keyword || "").trim(),
    status: String(query.status || "").trim(),
    from_date: String(query.from_date || "").trim(),
    to_date: String(query.to_date || "").trim(),
    ...advFilterFields(query),
  };

  const andConditions = [];

  if (filter.keyword) {
    const regex = new RegExp(escapeRegex(filter.keyword), "i");
    andConditions.push({ $or: [{ name: regex }, { description: regex }] });
  }

  const now = new Date();
  if (filter.status === "active") {
    andConditions.push({ status: "active", end_date: { $gte: now } });
  } else if (filter.status === "inactive") {
    andConditions.push({ status: "inactive", end_date: { $gte: now } });
  } else if (filter.status === "expired") {
    andConditions.push({
      $or: [{ status: "expired" }, { end_date: { $lt: now } }],
    });
  } else {
    filter.status = "";
  }

  if (filter.from_date) {
    const fDate = new Date(filter.from_date);
    if (!isNaN(fDate.getTime())) {
      andConditions.push({ start_date: { $gte: fDate } });
    } else {
      filter.from_date = "";
    }
  }

  if (filter.to_date) {
    const tDate = new Date(filter.to_date);
    if (!isNaN(tDate.getTime())) {
      andConditions.push({ start_date: { $lte: tDate } });
    } else {
      filter.to_date = "";
    }
  }

  if (andConditions.length > 0) {
    find.$and = andConditions;
  }

  return { find: mergeAdvanced(find, query, CAMPAIGN_ADV_TYPES), filter };
}

async function autoSyncExpiredStatus(ownerId) {
  try {
    const now = new Date();
    // 1. Tự động đồng bộ các Campaign đã quá hạn sang "expired" trong DB
    await Campaign.updateMany(
      {
        owner_id: ownerId,
        deleted: false,
        status: { $ne: "expired" },
        end_date: { $lt: now },
      },
      { $set: { status: "expired" } },
    );

    // 2. Tự động đồng bộ các Voucher đã quá hạn hoặc hết lượt dùng sang "expired" trong DB
    await Voucher.updateMany(
      {
        owner_id: ownerId,
        deleted: false,
        status: { $ne: "expired" },
        $or: [
          { end_date: { $lt: now } },
          { $expr: { $gte: ["$used_count", "$quantity"] } },
        ],
      },
      { $set: { status: "expired" } },
    );

    // 3. Gia hạn campaign/voucher rồi nhưng status vẫn "expired" → mở lại nếu còn hạn + còn lượt
    // (không đụng voucher đang tạm ngưng / inactive)
    await Voucher.updateMany(
      {
        owner_id: ownerId,
        deleted: false,
        status: "expired",
        end_date: { $gte: now },
        start_date: { $lte: now },
        $expr: { $lt: ["$used_count", "$quantity"] },
      },
      { $set: { status: "active" } },
    );
  } catch (err) {
    console.error("autoSyncExpiredStatus error:", err.message);
  }
}

module.exports.buildCampaignFilter = buildCampaignFilter;

module.exports.countCampaignByOwnerId = async (ownerId, query = {}) => {
  await autoSyncExpiredStatus(ownerId);
  const { find } = buildCampaignFilter(query);
  find.owner_id = ownerId;
  return Campaign.countDocuments(find);
};

module.exports.getCampaignsByOwnerId = async (
  ownerId,
  pagination,
  query = {},
) => {
  const { find } = buildCampaignFilter(query);
  find.owner_id = ownerId;
  let q = Campaign.find(find)
    .populate("venue_id", "name")
    .populate("venue_ids", "name")
    .sort({ createdAt: -1 });

  if (pagination) {
    q = q.skip(pagination.skipPage).limit(pagination.limitPage);
  }

  const campaigns = await q.lean();

  const ids = campaigns.map((c) => c._id);
  const voucherRows = ids.length
    ? await Voucher.find({
        campaign_id: { $in: ids },
        deleted: false,
      })
        .select("campaign_id name code")
        .sort({ createdAt: -1 })
        .lean()
    : [];
  const voucherCodesMap = {};
  voucherRows.forEach((row) => {
    const key = String(row.campaign_id);
    if (!voucherCodesMap[key]) voucherCodesMap[key] = [];
    const code = String(row.code || "").trim().toUpperCase();
    if (code) voucherCodesMap[key].push(code);
  });

  return campaigns.map((item) => {
    const now = new Date();
    const isExpired = item.end_date && new Date(item.end_date) < now;
    let status = item.status;
    let status_label = "hoạt động";
    if (isExpired || item.status === "expired") {
      status = "expired";
      status_label = "hết hạn";
    } else if (item.status === "inactive") {
      status = "inactive";
      status_label = "tạm ngưng";
    } else {
      status = "active";
      status_label = "hoạt động";
    }
    const venueMeta = extractVenueMeta(item);
    const voucher_codes = voucherCodesMap[String(item._id)] || [];

    return {
      ...item,
      status,
      status_label,
      venue_ids: venueMeta.venue_ids,
      venue_names: venueMeta.venue_names,
      venue_name: venueMeta.venue_name,
      voucher_count: voucher_codes.length,
      voucher_codes,
      voucher_names: voucher_codes,
      start_date_display: formatDate(item.start_date),
      end_date_display: formatDate(item.end_date),
      start_date_formatted: formatDateTimeLocal(item.start_date),
      end_date_formatted: formatDateTimeLocal(item.end_date),
    };
  });
};

module.exports.findCampaignById = async (id, ownerId) => {
  const campaign = await Campaign.findOne({
    _id: id,
    owner_id: ownerId,
    deleted: false,
  })
    .populate("venue_id", "name")
    .populate("venue_ids", "name")
    .lean();
  if (!campaign) return null;
  const venueMeta = extractVenueMeta(campaign);
  campaign.venue_ids = venueMeta.venue_ids;
  campaign.venue_names = venueMeta.venue_names;
  campaign.venue_name = venueMeta.venue_name;
  campaign.start_date_display = formatDate(campaign.start_date);
  campaign.end_date_display = formatDate(campaign.end_date);
  campaign.start_date_formatted = formatDateTimeLocal(campaign.start_date);
  campaign.end_date_formatted = formatDateTimeLocal(campaign.end_date);
  return campaign;
};

module.exports.createCampaign = async (body, ownerId) => {
  const cleanName = (body.name || "").trim();
  const selectedVenueIds = await resolveOwnerVenueIds(
    ownerId,
    body.venue_ids || body.venue_id,
  );
  const primaryVenueId = selectedVenueIds[0];

  const existCampaign = await Campaign.findOne({
    owner_id: ownerId,
    name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    deleted: false,
    $or: [
      { venue_ids: { $in: selectedVenueIds } },
      { venue_id: { $in: selectedVenueIds } },
    ],
  });
  if (existCampaign) {
    const err = new Error(`Tên chương trình "${cleanName}" đã tồn tại tại cơ sở đã chọn, vui lòng đặt tên khác!`);
    err.status = 400;
    throw err;
  }

  const start = new Date(body.start_date);
  const end = new Date(body.end_date);
  const campaign = new Campaign({
    owner_id: ownerId,
    venue_id: primaryVenueId,
    venue_ids: selectedVenueIds,
    name: cleanName,
    description: (body.description || "").trim(),
    start_date: start,
    end_date: end,
    status: body.status || "active",
  });
  await campaign.save();
  return campaign;
};

module.exports.updateCampaign = async (id, ownerId, body) => {
  const campaign = await getOwnedCampaign(id, ownerId);
  if (!campaign) return null;

  const cleanName = (body.name || "").trim();
  // Cơ sở đã chọn lúc tạo là bất biến — tránh làm lệch sân con của voucher.
  const lockedVenueIds = await resolveOwnerVenueIds(
    ownerId,
    campaign.venue_ids,
    campaign.venue_id,
  );
  const primaryVenueId = lockedVenueIds.includes(String(campaign.venue_id))
    ? campaign.venue_id
    : lockedVenueIds[0];

  const existCampaign = await Campaign.findOne({
    owner_id: ownerId,
    name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    deleted: false,
    _id: { $ne: id },
    $or: [
      { venue_ids: { $in: lockedVenueIds } },
      { venue_id: { $in: lockedVenueIds } },
    ],
  });
  if (existCampaign) {
    const err = new Error(`Tên chương trình "${cleanName}" đã tồn tại tại cơ sở đã chọn, vui lòng đặt tên khác!`);
    err.status = 400;
    throw err;
  }

  const start = new Date(body.start_date);
  const end = new Date(body.end_date);

  campaign.name = cleanName;
  campaign.description = (body.description || "").trim();
  campaign.venue_id = primaryVenueId;
  campaign.venue_ids = lockedVenueIds;
  campaign.start_date = start;
  campaign.end_date = end;
  campaign.status = body.status || campaign.status;
  await campaign.save();

  const voucherSet = {
    start_date: start,
    end_date: end,
    owner_id: ownerId,
  };
  // Gia hạn chương trình đang active → kích hoạt lại voucher còn lượt (trừ inactive)
  if (campaign.status === "active" && end >= new Date()) {
    await Voucher.updateMany(
      {
        campaign_id: campaign._id,
        deleted: false,
        status: { $ne: "inactive" },
        $expr: { $lt: ["$used_count", "$quantity"] },
      },
      { $set: { ...voucherSet, status: "active" } },
    );
    await Voucher.updateMany(
      {
        campaign_id: campaign._id,
        deleted: false,
        status: "inactive",
      },
      { $set: voucherSet },
    );
  } else {
    await Voucher.updateMany(
      { campaign_id: campaign._id, deleted: false },
      { $set: voucherSet },
    );
  }

  return campaign;
};

module.exports.deleteCampaign = async (id, ownerId) => {
  const campaign = await getOwnedCampaign(id, ownerId);
  if (!campaign) return false;
  await Campaign.updateOne({ _id: id }, { deleted: true });
  await Voucher.updateMany({ campaign_id: id }, { deleted: true });
  return true;
};

module.exports.countVoucherByCampaignId = async (
  campaignId,
  ownerId,
  query = {},
) => {
  await autoSyncExpiredStatus(ownerId);
  const { find } = buildVoucherFilter(query);
  find.campaign_id = campaignId;
  find.owner_id = ownerId;
  return Voucher.countDocuments(find);
};

module.exports.getVouchersByCampaignId = async (
  campaignId,
  ownerId,
  pagination,
  query = {},
) => {
  const { find } = buildVoucherFilter(query);
  find.campaign_id = campaignId;
  find.owner_id = ownerId;
  let q = Voucher.find(find)
    .populate("venue_id", "name")
    .populate("venue_ids", "name")
    .populate("court_ids", "name venue_id")
    .sort({ createdAt: -1 });
  if (pagination) {
    q = q.skip(pagination.skipPage).limit(pagination.limitPage);
  }
  const vouchers = await q.lean();
  return vouchers.map(mapVoucherDisplay);
};

module.exports.listCourtsForCampaign = async (campaign, ownerId) => {
  const venueIds = await resolveOwnerVenueIds(
    ownerId,
    campaign.venue_ids,
    campaign.venue_id,
  );
  if (!venueIds.length) return [];
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venueNameMap = new Map(
    venues.map((venue) => [String(venue._id), venue.name]),
  );
  const courts = await facilityService.getCourtsByVenueIds(venueIds);
  return (courts || [])
    .filter((court) => court.status !== "inactive")
    .map((court) => {
      const venueId = String(court.venue_id._id || court.venue_id);
      return {
        _id: String(court._id),
        name: court.name,
        venue_id: venueId,
        venueName: venueNameMap.get(venueId) || "",
        status: court.status,
      };
    })
    .sort((a, b) => {
      const byVenue = String(a.venueName).localeCompare(String(b.venueName), "vi");
      if (byVenue !== 0) return byVenue;
      return String(a.name).localeCompare(String(b.name), "vi");
    });
};

module.exports.createVoucher = async (body, ownerId) => {
  const campaign = await getOwnedCampaign(body.campaign_id, ownerId);
  if (!campaign) {
    const err = new Error("Chương trình không tồn tại hoặc không thuộc quyền quản lý");
    err.status = 400;
    throw err;
  }

  const campaignVenueIds = await resolveOwnerVenueIds(
    ownerId,
    campaign.venue_ids,
    campaign.venue_id,
  );
  const { courtIds, venueIdsFromCourts } = await resolveCampaignCourtIds(
    campaignVenueIds,
    body.court_ids,
  );
  const selectedVenueIds = venueIdsFromCourts.length
    ? venueIdsFromCourts
    : campaignVenueIds;

  const scope = parseScopeFields(body);
  let cleanCode;
  if (scope.apply_scope === "account") {
    cleanCode = await generateAccountVoucherCode(ownerId);
  } else {
    cleanCode = (body.code || "").trim().toUpperCase();
    if (!cleanCode) {
      const err = new Error("Vui lòng nhập mã khuyến mãi (Code)");
      err.status = 400;
      throw err;
    }
    const existCode = await Voucher.findOne({
      code: cleanCode,
      owner_id: ownerId,
      deleted: false,
    });
    if (existCode) {
      const err = new Error(`Mã khuyến mãi "${cleanCode}" đã tồn tại trên tài khoản của bạn, vui lòng nhập mã khác!`);
      err.status = 400;
      throw err;
    }
  }

  const cleanName = (body.name || "").trim();
  if (!cleanName) {
    const err = new Error("Vui lòng nhập tiêu đề voucher");
    err.status = 400;
    throw err;
  }

  const existName = await Voucher.findOne({
    campaign_id: campaign._id,
    name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    deleted: false,
  });
  if (existName) {
    const err = new Error(`Tiêu đề voucher "${cleanName}" đã tồn tại trong chương trình này, vui lòng đặt tên khác!`);
    err.status = 400;
    throw err;
  }

  const discountVal = parseInt(body.discount_value, 10) || 0;
  if (discountVal <= 0) {
    const err = new Error("Giá trị giảm giá phải lớn hơn 0");
    err.status = 400;
    throw err;
  }

  if (body.discount_type === "percent" && discountVal > 100) {
    const err = new Error("Tỷ lệ giảm giá theo phần trăm không được vượt quá 100%");
    err.status = 400;
    throw err;
  }

  if (scope.time_start && scope.time_end && scope.time_end <= scope.time_start) {
    const err = new Error("Giờ kết thúc phải sau giờ bắt đầu (lưu ý chuẩn 24h: 12h đêm là 00:00, 1h sáng là 01:00)");
    err.status = 400;
    throw err;
  }

  // Account voucher: 1 lần/user; pool lớn để nhiều user đều nhận được 1 lượt
  const ACCOUNT_POOL = 100000;
  let maxDiscount = parseInt(body.max_discount, 10) || 0;
  if (body.discount_type === "fixed") {
    maxDiscount = 0;
  }
  let quantity =
    scope.apply_scope === "account"
      ? ACCOUNT_POOL
      : parseInt(body.quantity, 10) || 0;

  const primaryVenueId = selectedVenueIds.includes(String(campaign.venue_id))
    ? campaign.venue_id
    : selectedVenueIds[0];

  const voucher = new Voucher({
    campaign_id: campaign._id,
    code: cleanCode,
    name: cleanName,
    owner_id: ownerId,
    venue_id: primaryVenueId,
    venue_ids: selectedVenueIds,
    court_ids: courtIds,
    ...scope,
    discount_type: body.discount_type,
    discount_value: discountVal,
    max_discount: maxDiscount,
    min_order_amount: parseInt(body.min_order_amount, 10) || 0,
    quantity,
    used_count: 0,
    start_date: campaign.start_date,
    end_date: campaign.end_date,
    status: body.status || "active",
  });
  await voucher.save();
  return voucher;
};

module.exports.deleteVoucher = async (id, ownerId) => {
  const result = await Voucher.updateOne(
    { _id: id, owner_id: ownerId },
    { deleted: true },
  );
  return result.modifiedCount > 0;
};

module.exports.findOneVoucherById = async (id, ownerId) => {
  const voucher = await Voucher.findOne({
    _id: id,
    owner_id: ownerId,
    deleted: false,
  })
    .populate("venue_id", "name")
    .populate("venue_ids", "name")
    .populate("court_ids", "name venue_id")
    .lean();
  if (!voucher) return null;
  mapVoucherDisplay(voucher);
  return voucher;
};

module.exports.updateOneVoucher = async (id, ownerId, body) => {
  const voucher = await Voucher.findOne({
    _id: id,
    owner_id: ownerId,
    deleted: false,
  });
  if (!voucher) return null;

  const campaign = await getOwnedCampaign(voucher.campaign_id, ownerId);
  if (!campaign) {
    const err = new Error("Chương trình của voucher này không tồn tại hoặc không hợp lệ");
    err.status = 400;
    throw err;
  }

  const campaignVenueIds = await resolveOwnerVenueIds(
    ownerId,
    campaign.venue_ids,
    campaign.venue_id,
  );
  const { courtIds, venueIdsFromCourts } = await resolveCampaignCourtIds(
    campaignVenueIds,
    body.court_ids,
  );
  const selectedVenueIds = venueIdsFromCourts.length
    ? venueIdsFromCourts
    : campaignVenueIds;

  const scope = parseScopeFields(body);
  let cleanCode;
  if (scope.apply_scope === "account") {
    cleanCode = voucher.apply_scope === "account" && voucher.code
      ? String(voucher.code).trim().toUpperCase()
      : await generateAccountVoucherCode(ownerId, voucher._id);
  } else {
    cleanCode = (body.code || voucher.code).trim().toUpperCase();
    if (!cleanCode) {
      const err = new Error("Vui lòng nhập mã khuyến mãi (Code)");
      err.status = 400;
      throw err;
    }
    const existCode = await Voucher.findOne({
      code: cleanCode,
      owner_id: ownerId,
      deleted: false,
      _id: { $ne: id },
    });
    if (existCode) {
      const err = new Error(`Mã khuyến mãi "${cleanCode}" đã tồn tại trên tài khoản của bạn, vui lòng nhập mã khác!`);
      err.status = 400;
      throw err;
    }
  }

  const cleanName = (body.name || voucher.name).trim();
  if (!cleanName) {
    const err = new Error("Vui lòng nhập tiêu đề voucher");
    err.status = 400;
    throw err;
  }

  const existName = await Voucher.findOne({
    campaign_id: campaign._id,
    name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    deleted: false,
    _id: { $ne: id },
  });
  if (existName) {
    const err = new Error(`Tiêu đề voucher "${cleanName}" đã tồn tại trong chương trình này, vui lòng đặt tên khác!`);
    err.status = 400;
    throw err;
  }

  const discountVal = parseInt(body.discount_value, 10) || 0;
  if (discountVal <= 0) {
    const err = new Error("Giá trị giảm giá phải lớn hơn 0");
    err.status = 400;
    throw err;
  }

  if (body.discount_type === "percent" && discountVal > 100) {
    const err = new Error("Tỷ lệ giảm giá theo phần trăm không được vượt quá 100%");
    err.status = 400;
    throw err;
  }

  if (scope.time_start && scope.time_end && scope.time_end <= scope.time_start) {
    const err = new Error("Giờ kết thúc phải sau giờ bắt đầu (lưu ý chuẩn 24h: 12h đêm là 00:00, 1h sáng là 01:00)");
    err.status = 400;
    throw err;
  }

  const ACCOUNT_POOL = 100000;
  let maxDiscount = parseInt(body.max_discount, 10) || 0;
  if (body.discount_type === "fixed") {
    maxDiscount = 0;
  }
  let quantity =
    scope.apply_scope === "account"
      ? Math.max(ACCOUNT_POOL, (voucher.used_count || 0) + 1)
      : parseInt(body.quantity, 10) || 0;

  const targetStatus = body.status === "inactive" ? "inactive" : "active";
  if (targetStatus === "active") {
    if (campaign.end_date && new Date(campaign.end_date) < new Date()) {
      const err = new Error("Chương trình khuyến mãi này đã hết thời hạn, vui lòng gia hạn chương trình trước khi kích hoạt lại voucher!");
      err.status = 400;
      throw err;
    }
    if (quantity <= voucher.used_count) {
      const err = new Error(`Số lượng voucher (${quantity}) phải lớn hơn số lượt đã dùng (${voucher.used_count}) để có thể kích hoạt lại!`);
      err.status = 400;
      throw err;
    }
  }

  const primaryVenueId = selectedVenueIds.includes(String(campaign.venue_id))
    ? campaign.venue_id
    : selectedVenueIds[0];

  voucher.code = cleanCode;
  voucher.name = cleanName;
  voucher.apply_scope = scope.apply_scope;
  voucher.day_type = scope.day_type;
  voucher.time_start = scope.time_start;
  voucher.time_end = scope.time_end;
  voucher.product_ids = scope.product_ids;
  voucher.discount_type = body.discount_type;
  voucher.discount_value = discountVal;
  voucher.max_discount = maxDiscount;
  voucher.min_order_amount = parseInt(body.min_order_amount, 10) || 0;
  voucher.quantity = quantity;
  voucher.status = targetStatus;
  voucher.owner_id = ownerId;
  voucher.venue_id = primaryVenueId;
  voucher.venue_ids = selectedVenueIds;
  voucher.court_ids = courtIds;
  voucher.start_date = campaign.start_date;
  voucher.end_date = campaign.end_date;
  await voucher.save();
  return voucher;
};

module.exports.getOwnedVenues = async (ownerId) => {
  return facilityService.getAllVenueByOwnerId(ownerId);
};
