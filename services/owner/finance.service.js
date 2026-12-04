const { randomInt } = require("crypto");
const {
  voucherRepository: Voucher,
  campaignRepository: Campaign,
} = require("../../repositories/finance.repository");
const facilityService = require("./facility.service");
const {
  formatShortDateTime: formatDate,
  formatDateTimeLocal,
  formatVnd,
} = require("../../helpers/format");
const { escapeRegex } = require("../../helpers/query-filter");
const {
  mergeAdvanced,
  advFilterFields,
} = require("../../helpers/owner-advanced-filter");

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
const ACCOUNT_POOL = 100000;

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

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function normalizeIdList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
}

function normalizeVenueIds(raw, fallbackVenueId) {
  const cleaned = normalizeIdList(raw);
  if (cleaned.length) return cleaned;
  const fallback = fallbackVenueId
    ? String(fallbackVenueId._id || fallbackVenueId).trim()
    : "";
  return fallback ? [fallback] : [];
}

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
  throw badRequest("Không tạo được mã voucher không trùng. Vui lòng thử lại.");
}

async function resolveOwnerVenueIds(ownerId, rawVenueIds, fallbackVenueId) {
  const ownedVenues = await facilityService.getAllVenueByOwnerId(ownerId);
  const ownedSet = new Set(ownedVenues.map((v) => String(v._id)));
  const valid = normalizeVenueIds(rawVenueIds, fallbackVenueId).filter((id) =>
    ownedSet.has(String(id)),
  );
  if (valid.length) return valid;

  const fallback = fallbackVenueId
    ? String(fallbackVenueId._id || fallbackVenueId)
    : "";
  if (fallback && ownedSet.has(fallback)) return [fallback];
  throw badRequest("Vui lòng chọn ít nhất 1 cơ sở hợp lệ để áp dụng voucher");
}

async function resolveCampaignCourtIds(campaignVenueIds, rawCourtIds) {
  const venueIds = (campaignVenueIds || []).map(String).filter(Boolean);
  if (!venueIds.length) throw badRequest("Chương trình chưa có cơ sở áp dụng");

  const requested = normalizeIdList(rawCourtIds);
  if (!requested.length) {
    throw badRequest("Vui lòng chọn ít nhất 1 sân con áp dụng voucher");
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
    throw badRequest("Sân con đã chọn không thuộc các cơ sở của chương trình này");
  }

  return {
    courtIds: valid,
    venueIdsFromCourts: [
      ...new Set(valid.map((id) => allowed.get(id).venue_id)),
    ],
  };
}

function extractCourtMeta(item) {
  const courtIds = [];
  const courtNames = [];
  (Array.isArray(item.court_ids) ? item.court_ids : []).forEach((court) => {
    if (!court) return;
    const idStr = String(court._id || court);
    if (!courtIds.includes(idStr)) {
      courtIds.push(idStr);
      if (typeof court === "object" && court.name) courtNames.push(court.name);
    }
  });
  return {
    court_ids: courtIds,
    court_names: courtNames,
    court_names_label: courtNames.length ? courtNames.join(", ") : "—",
  };
}

function extractVenueMeta(item) {
  const rawVenues =
    Array.isArray(item.venue_ids) && item.venue_ids.length
      ? item.venue_ids
      : item.venue_id
        ? [item.venue_id]
        : [];
  const venueIds = [];
  const venueNames = [];
  rawVenues.forEach((v) => {
    if (!v) return;
    const idStr = String(v._id || v);
    if (!venueIds.includes(idStr)) {
      venueIds.push(idStr);
      if (typeof v === "object" && v.name) venueNames.push(v.name);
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
    venue_ids: venueIds,
    venue_names: venueNames,
    venue_name: venueNames.length ? venueNames.join(", ") : "—",
  };
}

function parseScopeFields(body) {
  return {
    apply_scope: ["court", "order", "account"].includes(body.apply_scope)
      ? body.apply_scope
      : "court",
    day_type: ["all", "weekday", "weekend"].includes(body.day_type)
      ? body.day_type
      : "all",
    time_start: (body.time_start || "").trim(),
    time_end: (body.time_end || "").trim(),
    product_ids: [],
  };
}

function mapCampaignDisplay(item, voucherCodes = null) {
  const isExpired = item.end_date && new Date(item.end_date) < new Date();
  let status = "active";
  let status_label = "hoạt động";
  if (isExpired || item.status === "expired") {
    status = "expired";
    status_label = "hết hạn";
  } else if (item.status === "inactive") {
    status = "inactive";
    status_label = "tạm ngưng";
  }

  const venueMeta = extractVenueMeta(item);
  const mapped = {
    ...item,
    status,
    status_label,
    venue_ids: venueMeta.venue_ids,
    venue_names: venueMeta.venue_names,
    venue_name: venueMeta.venue_name,
    start_date_display: formatDate(item.start_date),
    end_date_display: formatDate(item.end_date),
    start_date_formatted: formatDateTimeLocal(item.start_date),
    end_date_formatted: formatDateTimeLocal(item.end_date),
  };
  if (voucherCodes !== null) {
    mapped.voucher_count = voucherCodes.length;
    mapped.voucher_codes = voucherCodes;
    mapped.voucher_names = voucherCodes;
  }
  return mapped;
}

function mapVoucherDisplay(item) {
  const now = new Date();
  const isOutOfUses = item.quantity > 0 && item.used_count >= item.quantity;
  const isExpiredDate = item.end_date && new Date(item.end_date) < now;

  if (isExpiredDate) {
    item.status = "expired";
    item.status_label = "hết hạn";
  } else if (item.status === "inactive") {
    item.status = "inactive";
    item.status_label = "tạm ngưng";
  } else if (isOutOfUses) {
    item.status = "expired";
    item.status_label = "hết lượt";
  } else {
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
  item.time_label =
    item.time_start && item.time_end
      ? `${dayPart} · ${item.time_start}-${item.time_end}`
      : dayPart;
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

async function getOwnedCampaign(campaignId, ownerId) {
  return Campaign.findOne({
    _id: campaignId,
    owner_id: ownerId,
    deleted: false,
  });
}

async function ensureUniqueCampaignName(ownerId, cleanName, venueIds, excludeId) {
  const query = {
    owner_id: ownerId,
    name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    deleted: false,
    $or: [{ venue_ids: { $in: venueIds } }, { venue_id: { $in: venueIds } }],
  };
  if (excludeId) query._id = { $ne: excludeId };

  const exists = await Campaign.findOne(query);
  if (exists) {
    throw badRequest(
      `Tên chương trình "${cleanName}" đã tồn tại tại cơ sở đã chọn, vui lòng đặt tên khác!`,
    );
  }
}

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
    find.code = new RegExp(escapeRegex(filter.keyword), "i");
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
    andConditions.push({ name: new RegExp(escapeRegex(filter.keyword), "i") });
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
    if (!isNaN(fDate.getTime())) andConditions.push({ start_date: { $gte: fDate } });
    else filter.from_date = "";
  }

  if (filter.to_date) {
    const tDate = new Date(filter.to_date);
    if (!isNaN(tDate.getTime())) andConditions.push({ start_date: { $lte: tDate } });
    else filter.to_date = "";
  }

  if (andConditions.length) find.$and = andConditions;

  return { find: mergeAdvanced(find, query, CAMPAIGN_ADV_TYPES), filter };
}

async function autoSyncExpiredStatus(ownerId) {
  try {
    const now = new Date();
    await Campaign.updateMany(
      {
        owner_id: ownerId,
        deleted: false,
        status: { $ne: "expired" },
        end_date: { $lt: now },
      },
      { $set: { status: "expired" } },
    );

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

    // Gia hạn campaign/voucher rồi nhưng status vẫn "expired" → mở lại nếu còn hạn + còn lượt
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

/**
 * Chuẩn hoá và kiểm tra dữ liệu dùng chung cho tạo mới & cập nhật voucher.
 */
async function prepareVoucherData(body, campaign, ownerId, existing = null) {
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
    cleanCode =
      existing && existing.apply_scope === "account" && existing.code
        ? String(existing.code).trim().toUpperCase()
        : await generateAccountVoucherCode(ownerId, existing?._id);
  } else {
    cleanCode = (body.code || (existing ? existing.code : "")).trim().toUpperCase();
    if (!cleanCode) throw badRequest("Vui lòng nhập mã khuyến mãi (Code)");

    const codeQuery = { code: cleanCode, owner_id: ownerId, deleted: false };
    if (existing) codeQuery._id = { $ne: existing._id };
    if (await Voucher.findOne(codeQuery)) {
      throw badRequest(
        `Mã khuyến mãi "${cleanCode}" đã tồn tại trên tài khoản của bạn, vui lòng nhập mã khác!`,
      );
    }
  }

  const cleanName = (body.name || (existing ? existing.name : "")).trim();
  if (!cleanName) throw badRequest("Vui lòng nhập tiêu đề voucher");

  const nameQuery = {
    campaign_id: campaign._id,
    name: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
    deleted: false,
  };
  if (existing) nameQuery._id = { $ne: existing._id };
  if (await Voucher.findOne(nameQuery)) {
    throw badRequest(
      `Tiêu đề voucher "${cleanName}" đã tồn tại trong chương trình này, vui lòng đặt tên khác!`,
    );
  }

  const discountVal = parseInt(body.discount_value, 10) || 0;
  if (discountVal <= 0) throw badRequest("Giá trị giảm giá phải lớn hơn 0");
  if (body.discount_type === "percent" && discountVal > 100) {
    throw badRequest("Tỷ lệ giảm giá theo phần trăm không được vượt quá 100%");
  }
  if (scope.time_start && scope.time_end && scope.time_end <= scope.time_start) {
    throw badRequest(
      "Giờ kết thúc phải sau giờ bắt đầu (lưu ý chuẩn 24h: 12h đêm là 00:00, 1h sáng là 01:00)",
    );
  }

  const maxDiscount =
    body.discount_type === "fixed" ? 0 : parseInt(body.max_discount, 10) || 0;
  const quantity =
    scope.apply_scope === "account"
      ? existing
        ? Math.max(ACCOUNT_POOL, (existing.used_count || 0) + 1)
        : ACCOUNT_POOL
      : parseInt(body.quantity, 10) || 0;

  const primaryVenueId = selectedVenueIds.includes(String(campaign.venue_id))
    ? campaign.venue_id
    : selectedVenueIds[0];

  return {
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
    start_date: campaign.start_date,
    end_date: campaign.end_date,
  };
}

module.exports.buildVoucherFilter = buildVoucherFilter;
module.exports.buildCampaignFilter = buildCampaignFilter;

module.exports.countCampaignByOwnerId = async (ownerId, query = {}) => {
  await autoSyncExpiredStatus(ownerId);
  const { find } = buildCampaignFilter(query);
  find.owner_id = ownerId;
  return Campaign.countDocuments(find);
};

module.exports.getCampaignsByOwnerId = async (ownerId, pagination, query = {}) => {
  const { find } = buildCampaignFilter(query);
  find.owner_id = ownerId;
  let q = Campaign.find(find)
    .populate("venue_id", "name")
    .populate("venue_ids", "name")
    .sort({ createdAt: -1 });
  if (pagination) q = q.skip(pagination.skipPage).limit(pagination.limitPage);

  const campaigns = await q.lean();
  const ids = campaigns.map((c) => c._id);
  const voucherRows = ids.length
    ? await Voucher.find({ campaign_id: { $in: ids }, deleted: false })
        .select("campaign_id name code")
        .sort({ createdAt: -1 })
        .lean()
    : [];

  const voucherCodesMap = {};
  voucherRows.forEach((row) => {
    const key = String(row.campaign_id);
    const code = String(row.code || "").trim().toUpperCase();
    if (!code) return;
    if (!voucherCodesMap[key]) voucherCodesMap[key] = [];
    voucherCodesMap[key].push(code);
  });

  return campaigns.map((item) =>
    mapCampaignDisplay(item, voucherCodesMap[String(item._id)] || []),
  );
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
  return mapCampaignDisplay(campaign);
};

module.exports.createCampaign = async (body, ownerId) => {
  const cleanName = (body.name || "").trim();
  const selectedVenueIds = await resolveOwnerVenueIds(
    ownerId,
    body.venue_ids || body.venue_id,
  );
  await ensureUniqueCampaignName(ownerId, cleanName, selectedVenueIds);

  const campaign = Campaign.build({
    owner_id: ownerId,
    venue_id: selectedVenueIds[0],
    venue_ids: selectedVenueIds,
    name: cleanName,
    description: (body.description || "").trim(),
    start_date: new Date(body.start_date),
    end_date: new Date(body.end_date),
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
  await ensureUniqueCampaignName(ownerId, cleanName, lockedVenueIds, id);

  const start = new Date(body.start_date);
  const end = new Date(body.end_date);
  campaign.name = cleanName;
  campaign.description = (body.description || "").trim();
  campaign.venue_id = lockedVenueIds.includes(String(campaign.venue_id))
    ? campaign.venue_id
    : lockedVenueIds[0];
  campaign.venue_ids = lockedVenueIds;
  campaign.start_date = start;
  campaign.end_date = end;
  campaign.status = body.status || campaign.status;
  await campaign.save();

  const voucherSet = { start_date: start, end_date: end, owner_id: ownerId };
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
      { campaign_id: campaign._id, deleted: false, status: "inactive" },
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

module.exports.countVoucherByCampaignId = async (campaignId, ownerId, query = {}) => {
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
  if (pagination) q = q.skip(pagination.skipPage).limit(pagination.limitPage);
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

  const [venues, courts] = await Promise.all([
    facilityService.getAllVenueByOwnerId(ownerId),
    facilityService.getCourtsByVenueIds(venueIds),
  ]);
  const venueNameMap = new Map(venues.map((v) => [String(v._id), v.name]));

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
    .sort(
      (a, b) =>
        String(a.venueName).localeCompare(String(b.venueName), "vi") ||
        String(a.name).localeCompare(String(b.name), "vi"),
    );
};

module.exports.createVoucher = async (body, ownerId) => {
  const campaign = await getOwnedCampaign(body.campaign_id, ownerId);
  if (!campaign) {
    throw badRequest("Chương trình không tồn tại hoặc không thuộc quyền quản lý");
  }

  const data = await prepareVoucherData(body, campaign, ownerId);
  const voucher = Voucher.build({
    campaign_id: campaign._id,
    ...data,
    used_count: 0,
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
  return voucher ? mapVoucherDisplay(voucher) : null;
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
    throw badRequest("Chương trình của voucher này không tồn tại hoặc không hợp lệ");
  }

  const data = await prepareVoucherData(body, campaign, ownerId, voucher);
  const targetStatus = body.status === "inactive" ? "inactive" : "active";
  if (targetStatus === "active") {
    if (campaign.end_date && new Date(campaign.end_date) < new Date()) {
      throw badRequest(
        "Chương trình khuyến mãi này đã hết thời hạn, vui lòng gia hạn chương trình trước khi kích hoạt lại voucher!",
      );
    }
    if (data.quantity <= voucher.used_count) {
      throw badRequest(
        `Số lượng voucher (${data.quantity}) phải lớn hơn số lượt đã dùng (${voucher.used_count}) để có thể kích hoạt lại!`,
      );
    }
  }

  Object.assign(voucher, data, { status: targetStatus });
  await voucher.save();
  return voucher;
};
