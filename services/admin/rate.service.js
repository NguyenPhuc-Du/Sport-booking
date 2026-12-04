const mongoose = require("mongoose");
const {
  commissionSettingRepository: Setting,
  commissionSettingLogRepository: Log,
} = require("../../repositories/commission.repository");
const { userRepository: User } = require("../../repositories/user.repository");
const { facilityRepository: Venue } = require("../../repositories/facility.repository");
const { ledgerRepository: Ledger } = require("../../repositories/ledger.repository");
const { clearCache, remember, SESSION_TTL_MS } = require("./admin-cache");
const { percentLabel } = require("./present");
const { paginateArray, attachPaginationLinks } = require("../../helpers/admin-pagination");

const COMMISSION_RATE = 0.05;
const SCOPE_DEFAULT = "mac-dinh";
const SCOPE_OWNER = "chu";
const SCOPE_FACILITY = "san";
const MIN_RATE_PERCENT = 0;
const MAX_RATE_PERCENT = 100;
const MAX_NOTE_LENGTH = 300;
const MAX_LOG_ROWS = 20;
const PREVIEW_DAYS = 30;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function resolveRate() {
  return COMMISSION_RATE;
}

function selectEffectiveRate(rows, ownerId, facilityId) {
  const facilityRow = rows.find(
    (row) => row.scope === SCOPE_FACILITY && facilityId && String(row.facility_id) === String(facilityId),
  );
  const ownerRow = rows.find(
    (row) => row.scope === SCOPE_OWNER && ownerId && String(row.owner_id) === String(ownerId),
  );
  const defaultRow = rows.find((row) => row.scope === SCOPE_DEFAULT);
  const isValid = (row) => row && !row.ke_thua && row.rate != null;
  const chosen = [facilityRow, ownerRow, defaultRow].find(isValid);
  return chosen ? chosen.rate : COMMISSION_RATE;
}

async function getRateFor(ownerId, facilityId, when) {
  const targetDate = when || new Date();
  const validOwnerId = mongoose.isValidObjectId(ownerId) ? ownerId : null;
  const validFacilityId = mongoose.isValidObjectId(facilityId) ? facilityId : null;
  const or = [{ scope: SCOPE_DEFAULT }];
  if (validOwnerId) or.push({ scope: SCOPE_OWNER, owner_id: validOwnerId });
  if (validFacilityId) or.push({ scope: SCOPE_FACILITY, facility_id: validFacilityId });
  const rows = await Setting.find({ effective_from: { $lte: targetDate }, $or: or })
    .sort({ effective_from: -1 })
    .lean();
  return selectEffectiveRate(rows, validOwnerId, validFacilityId);
}

function indexLatestSettings(settings) {
  const chu = new Map();
  const san = new Map();
  let mac = null;
  settings.forEach((row) => {
    if (row.scope === SCOPE_DEFAULT && !mac) mac = row;
    if (row.scope === SCOPE_OWNER && row.owner_id && !chu.has(String(row.owner_id))) {
      chu.set(String(row.owner_id), row);
    }
    if (row.scope === SCOPE_FACILITY && row.facility_id && !san.has(String(row.facility_id))) {
      san.set(String(row.facility_id), row);
    }
  });
  return { mac, chu, san };
}

async function loadBaseRateConfig() {
  const [owners, venues, settings, logs] = await Promise.all([
    User.find({ role: "OWNER", deleted_at: null })
      .select("fullName email")
      .sort({ fullName: 1 })
      .lean(),
    Venue.find({ deleted: { $ne: true } }).select("name owner_id").lean(),
    Setting.find({}).sort({ effective_from: -1 }).lean(),
    Log.find({}).sort({ created_at: -1 }).limit(MAX_LOG_ROWS).lean(),
  ]);
  const muc = indexLatestSettings(settings);
  const mac = muc.mac && muc.mac.rate != null ? muc.mac.rate : COMMISSION_RATE;
  const userIds = [
    ...new Set(
      [
        ...settings.map((row) => row.updated_by),
        ...logs.map((row) => row.actor_id),
      ]
        .filter(Boolean)
        .map(String),
    ),
  ];
  const editors = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select("fullName").lean()
    : [];
  const editorNameMap = new Map(editors.map((row) => [String(row._id), row.fullName]));
  const venuesByOwner = new Map();
  venues.forEach((item) => {
    const key = String(item.owner_id);
    if (!venuesByOwner.has(key)) venuesByOwner.set(key, []);
    venuesByOwner.get(key).push(item);
  });
  const dong = owners.map((owner) =>
    buildOwnerRateRow(owner, muc, mac, editorNameMap, venuesByOwner),
  );
  const ownerNameMap = new Map(owners.map((row) => [String(row._id), row.fullName]));
  const venueNameMap = new Map(venues.map((row) => [String(row._id), row.name]));
  const formatDateOnly = (value) =>
    value
      ? new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Ho_Chi_Minh",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }).format(new Date(value))
      : "";
  const formatDateTime = (value) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(new Date(value))
      .replace(",", "");
  const toIso = (value) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
  const nhatKy = logs.map((row) => ({
    luc: formatDateTime(row.created_at),
    ngayIso: toIso(row.created_at),
    hieuLuc: formatDateOnly(row.effective_from),
    phamVi: row.scope === "san" ? "Sân" : row.scope === "chu" ? "Chủ sân" : "Toàn sàn",
    doiTuong:
      row.scope === "san"
        ? venueNameMap.get(String(row.facility_id)) || "Sân"
        : row.scope === "chu"
          ? ownerNameMap.get(String(row.owner_id)) || "Chủ sân"
          : "Toàn sàn",
    cu: row.rate_cu == null ? "mức trước" : percentLabel(row.rate_cu),
    moi: row.rate_moi == null ? "về mặc định" : percentLabel(row.rate_moi),
    lyDo: row.note || "",
    nguoi: row.actor_id ? editorNameMap.get(String(row.actor_id)) || "" : "",
  }));
  return {
    mac: percentLabel(mac),
    macSo: Math.round(mac * 1000) / 10,
    macLuc: formatDateOnly(muc.mac && muc.mac.effective_from),
    macNguoi:
      muc.mac && muc.mac.updated_by
        ? editorNameMap.get(String(muc.mac.updated_by)) || ""
        : "",
    dong,
    nhatKy,
  };
}

async function getRateConfigTable(query = {}) {
  const [baseConfig, preview] = await Promise.all([
    remember("commission:config", SESSION_TTL_MS, loadBaseRateConfig),
    query.sua && query.tyLe ? previewRateImpact(query.sua, query.tyLe) : null,
  ]);
  return { ...baseConfig, xem: preview };
}

function buildOwnerRateRow(owner, muc, mac, editorNameMap, venuesByOwner) {
  const customOwnerRate = muc.chu.get(String(owner._id));
  const hasCustomOwnerRate =
    customOwnerRate && !customOwnerRate.ke_thua && customOwnerRate.rate != null;
  const san = (venuesByOwner.get(String(owner._id)) || []).map((item) => {
    const facilityOverride = muc.san.get(String(item._id));
    const hasOverride =
      facilityOverride && !facilityOverride.ke_thua && facilityOverride.rate != null;
    return {
      id: String(item._id),
      ten: item.name,
      tyLe: hasOverride ? percentLabel(facilityOverride.rate) : "Theo chủ sân",
    };
  });
  return {
    id: String(owner._id),
    ten: owner.fullName,
    email: owner.email,
    tyLe: hasCustomOwnerRate
      ? percentLabel(customOwnerRate.rate)
      : percentLabel(mac),
    loai: hasCustomOwnerRate ? "Riêng" : "Mặc định",
    tu: hasCustomOwnerRate
      ? new Date(customOwnerRate.effective_from).toLocaleDateString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
        })
      : "",
    nguoi:
      hasCustomOwnerRate && customOwnerRate.updated_by
        ? editorNameMap.get(String(customOwnerRate.updated_by)) || ""
        : "",
    san,
  };
}

async function previewRateImpact(ownerId, ratePercent) {
  const fromDate = new Date(Date.now() - PREVIEW_DAYS * ONE_DAY_MS);
  const rows = await Ledger.aggregate([
    {
      $match: {
        type: "payment",
        owner_id: new mongoose.Types.ObjectId(String(ownerId)),
        created_at: { $gte: fromDate },
      },
    },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  const revenue = rows[0] ? rows[0].total : 0;
  const oldRate = await getRateFor(ownerId, null, new Date());
  const newRate = Number(ratePercent) / 100;
  const formatMoney = (n) => `${new Intl.NumberFormat("vi-VN").format(Math.round(n))} đ`;
  return {
    doanhThu: formatMoney(revenue),
    cu: formatMoney(revenue * oldRate),
    moi: formatMoney(revenue * newRate),
  };
}

async function saveRateSetting(body, actorId) {
  const scope =
    body.scope === SCOPE_FACILITY || body.scope === SCOPE_OWNER
      ? body.scope
      : SCOPE_DEFAULT;
  const inheritRate = body.keThua === "1";
  const rateNum = Number(String(body.rate || "").replace(",", "."));
  if (
    !inheritRate &&
    (!Number.isFinite(rateNum) || rateNum < MIN_RATE_PERCENT || rateNum > MAX_RATE_PERCENT)
  ) {
    const error = new Error("Tỷ lệ phải từ 0 đến 100");
    error.status = 400;
    throw error;
  }
  const when = body.effectiveFrom
    ? new Date(`${body.effectiveFrom}T00:00:00+07:00`)
    : new Date();
  const ownerId = scope === SCOPE_DEFAULT ? null : body.ownerId || null;
  const facilityId = scope === SCOPE_FACILITY ? body.facilityId || null : null;
  const note = String(body.note || "").slice(0, MAX_NOTE_LENGTH);
  const previous = await Setting.findOne({
    scope,
    owner_id: ownerId,
    facility_id: facilityId,
  })
    .sort({ effective_from: -1 })
    .lean();
  const rate = inheritRate ? null : rateNum / 100;
  await Setting.create({
    scope,
    owner_id: ownerId,
    facility_id: facilityId,
    rate,
    ke_thua: inheritRate,
    effective_from: when,
    note,
    updated_by: actorId,
  });
  await Log.create({
    scope,
    owner_id: ownerId,
    facility_id: facilityId,
    rate_cu: previous ? previous.rate : null,
    rate_moi: rate,
    effective_from: when,
    note,
    actor_id: actorId,
  });
  clearCache();
}

function normalizeIsoDate(text) {
  const raw = String(text || "").trim();
  const vnMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (vnMatch) return `${vnMatch[3]}-${vnMatch[2]}-${vnMatch[1]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return "";
}

function filterRateConfigTable(configTable, query) {
  const q = String(query.q || "").trim().toLowerCase();
  const loai = String(query.loai || "");
  const dong = (configTable.dong || []).filter((row) => {
    if (loai && row.loai !== loai) return false;
    if (q && !`${row.ten} ${row.email}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const logQ = String(query.logQ || "").trim().toLowerCase();
  const fromDate = normalizeIsoDate(query.logTu);
  const toDate = normalizeIsoDate(query.logDen);
  const nhatKy = (configTable.nhatKy || []).filter((row) => {
    if (logQ && !`${row.doiTuong} ${row.phamVi}`.toLowerCase().includes(logQ)) {
      return false;
    }
    if (fromDate && row.ngayIso < fromDate) return false;
    if (toDate && row.ngayIso > toDate) return false;
    return true;
  });
  const preserved = {
    tab: "cau-hinh",
    q: query.q || "",
    loai,
    logQ: query.logQ || "",
    logTu: query.logTu || "",
    logDen: query.logDen || "",
    page: query.page || "",
    logPage: query.logPage || "",
    pageSize: query.pageSize || "",
    mo: query.mo || "",
  };
  return {
    phanChu: attachPaginationLinks(
      paginateArray(dong, query.page, query.pageSize),
      "/admin/commissions",
      preserved,
      "page",
    ),
    phanLog: attachPaginationLinks(
      paginateArray(nhatKy, query.logPage, query.pageSize),
      "/admin/commissions",
      preserved,
      "logPage",
    ),
    coLocChu: Boolean(q || loai),
    coLocLog: Boolean(logQ || fromDate || toDate),
    loiLog:
      fromDate && toDate && fromDate > toDate
        ? "Từ ngày phải trước hoặc trùng đến ngày."
        : "",
  };
}

module.exports = {
  COMMISSION_RATE,
  resolveRate,
  getRateFor,
  getRateConfigTable,
  previewRateImpact,
  saveRateSetting,
  filterRateConfigTable,
  normalizeIsoDate,
};
