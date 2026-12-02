const mongoose = require("mongoose");
const { isValidIsoDate, parseBoundaryDate } = require("./format");

function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function objectIds(ids) {
  return [
    ...new Set(
      (ids || [])
        .map((id) => String(id && id._id ? id._id : id || ""))
        .filter((id) => mongoose.Types.ObjectId.isValid(id)),
    ),
  ].map((id) => new mongoose.Types.ObjectId(id));
}

function facilityMatch(venueIds) {
  const ids = objectIds(venueIds);
  return { $in: [...ids, ...ids.map(String)] };
}

function moneyAmount(value) {
  if (value == null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function applyRange(find, field, from, to) {
  if (!from && !to) return;
  find[field] = {};
  if (from) find[field].$gte = from;
  if (to) find[field].$lte = to;
}

function applyAmountRange(find, query) {
  const minAmount = moneyAmount(query.minAmount ?? query.amountMin ?? query.soTu);
  const maxAmount = moneyAmount(query.maxAmount ?? query.amountMax ?? query.soDen);
  if (minAmount != null || maxAmount != null) {
    find.amount = {};
    if (minAmount != null) find.amount.$gte = minAmount;
    if (maxAmount != null) find.amount.$lte = maxAmount;
  }
  return {
    minAmount: minAmount == null ? "" : String(minAmount),
    maxAmount: maxAmount == null ? "" : String(maxAmount),
  };
}

function applyDateAndAmount(find, query, dateField) {
  const from = isValidIsoDate(query.from);
  const to = isValidIsoDate(query.to);
  applyRange(
    find,
    dateField,
    from ? parseBoundaryDate(from, false) : "",
    to ? parseBoundaryDate(to, true) : "",
  );
  return { from, to, ...applyAmountRange(find, query) };
}

function applyVenue(find, field, venueIds, rawId) {
  const ids = objectIds(venueIds);
  const chosen = objectIds([rawId]);
  if (chosen.length && ids.some((id) => String(id) === String(chosen[0]))) {
    find[field] = chosen[0];
    return String(chosen[0]);
  }
  find[field] = { $in: ids };
  return "";
}

function uniqueOwnedIds(ownedIds, raw) {
  const owned = new Set(objectIds(ownedIds).map((id) => String(id)));
  const parts = Array.isArray(raw) ? raw : String(raw || "").split(",");
  const picked = [];
  for (const part of parts) {
    const id = String(part || "").trim();
    if (!owned.has(id) || picked.includes(id)) continue;
    picked.push(id);
  }
  return picked;
}

function applyVenueScope(find, field, ownedIds, singleRaw, orRaw) {
  const owned = objectIds(ownedIds);
  const orIds = uniqueOwnedIds(owned, orRaw);
  const single = String(singleRaw || "").trim();
  const singleOk = owned.some((id) => String(id) === single) ? single : "";

  let ids;
  if (orIds.length && singleOk) ids = orIds.includes(singleOk) ? [singleOk] : [];
  else if (orIds.length) ids = orIds;
  else if (singleOk) ids = [singleOk];
  else ids = owned.map((id) => String(id));

  if (!ids.length) {
    find[field] = { $in: [] };
  } else if (orIds.length > 1 && !singleOk) {
    find.$and = [
      ...(find.$and || []),
      { $or: ids.map((id) => ({ [field]: new mongoose.Types.ObjectId(id) })) },
    ];
  } else if (ids.length === 1) {
    find[field] = new mongoose.Types.ObjectId(ids[0]);
  } else {
    find[field] = { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) };
  }

  return { venueId: singleOk, cs: orIds.join(",") };
}

function listDocs(Model, find, pagination) {
  let query = Model.find(find).sort({ createdAt: -1 });
  if (pagination) query = query.skip(pagination.skipPage).limit(pagination.limitPage);
  return query.lean();
}

async function sumAmount(Model, find, countKey) {
  const rows = await Model.aggregate([
    { $match: find },
    { $group: { _id: null, count: { $sum: 1 }, totalAmount: { $sum: "$amount" } } },
  ]);
  const count = rows.length ? rows[0].count : 0;
  const totalAmount = rows.length ? rows[0].totalAmount : 0;
  return { [countKey]: count, totalAmount, tongTien: totalAmount };
}

function findByVenue(Model, id, venueIds) {
  if (!mongoose.Types.ObjectId.isValid(String(id || ""))) return null;
  return Model.findOne({ _id: id, venueId: { $in: objectIds(venueIds) } }).lean();
}

module.exports = {
  escapeRegex,
  objectIds,
  asObjectIds: objectIds,
  facilityMatch,
  validDate: isValidIsoDate,
  moneyAmount,
  applyRange,
  applyDateAndAmount,
  applyAmountRange,
  applyVenue,
  applyVenueScope,
  listDocs,
  sumAmount,
  findByVenue,
};
