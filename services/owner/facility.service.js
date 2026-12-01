const Venues = require("../../models/facilities.model");
const Courts = require("../../models/court.model");
const CourtsType = require("../../models/court-types.model");
const cache = require("../../helpers/memory-cache");
const { parseClock } = require("../app/slot.service");

const TTL = 60 * 1000;

/** Chuẩn hoá giờ mở/đóng về HH:00 (khung đặt sân theo giờ chẵn). */
function normalizeVenueHours(body = {}) {
  const next = { ...body };
  if (Object.prototype.hasOwnProperty.call(body, "open_time")) {
    const clock = parseClock(body.open_time);
    if (clock) {
      const [h] = clock.split(":").map(Number);
      next.open_time = `${String(h).padStart(2, "0")}:00`;
    } else {
      next.open_time = "06:00";
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, "close_time")) {
    const clock = parseClock(body.close_time);
    if (clock) {
      let [h, m] = clock.split(":").map(Number);
      if (m > 0) h = Math.min(h + 1, 23);
      next.close_time = `${String(h).padStart(2, "0")}:00`;
    } else {
      next.close_time = "22:00";
    }
  }
  return next;
}

module.exports.getAllVenueByOwnerId = async (id) => {
  return cache.remember(`owner:venues:${id}`, TTL, () => {
    return Venues.find({ deleted: false, owner_id: id })
      .sort({ created_at: -1 })
      .lean();
  });
};

module.exports.getActiveVenuesByOwnerId = async (id) => {
  return cache.remember(`owner:venues:active:${id}`, TTL, () => {
    return Venues.find({
      deleted: false,
      owner_id: id,
      status: "active",
    }).lean();
  });
};
function requireVenueFields(body = {}) {
  const name = String(body.name || "").trim();
  const address = String(body.address || "").trim();
  const city = String(body.city || "").trim();
  const district = String(body.district || "").trim();
  if (!name) {
    const err = new Error("Vui lòng nhập tên cơ sở");
    err.status = 400;
    throw err;
  }
  if (!address) {
    const err = new Error("Vui lòng nhập địa chỉ cơ sở");
    err.status = 400;
    throw err;
  }
  if (!city) {
    const err = new Error("Vui lòng chọn tỉnh / thành phố");
    err.status = 400;
    throw err;
  }
  if (!district) {
    const err = new Error("Vui lòng chọn phường / xã");
    err.status = 400;
    throw err;
  }
  return { ...body, name, address, city, district };
}

module.exports.createOwner = async (body) => {
  const venues = new Venues(normalizeVenueHours(requireVenueFields(body)));
  await venues.save();
  cache.clearCatalog();
};
module.exports.getAllCourtTypes = async () => {
  return cache.remember("catalog:court-types", TTL, () =>
    CourtsType.find({}).lean(),
  );
};
module.exports.deleteVenues = async (id, ownerId) => {
  const result = await Venues.updateOne(
    { _id: id, owner_id: ownerId, deleted: false },
    { deleted: true },
  );
  if (result.modifiedCount > 0) cache.clearCatalog();
  return result.modifiedCount > 0;
};
module.exports.findVenuesById = async (id, ownerId) => {
  const filter = { _id: id, deleted: false };
  if (ownerId) filter.owner_id = ownerId;
  return Venues.findOne(filter);
};
module.exports.updateOneVenues = async (id, body, ownerId) => {
  const filter = { _id: id, deleted: false };
  if (ownerId) filter.owner_id = ownerId;
  const result = await Venues.updateOne(filter, normalizeVenueHours(body));
  if (result.matchedCount > 0) cache.clearCatalog();
  return result.matchedCount > 0;
};
async function venueIdsOf(userId) {
  const venues = await module.exports.getAllVenueByOwnerId(userId);
  return venues.map((venue) => venue._id);
}

function activeCourtFilter(venueIds) {
  return {
    venue_id: { $in: venueIds },
    deleted: { $ne: true },
  };
}

module.exports.findCourtsByOwnerId = async (userId, pagination) => {
  const venueIds = await venueIdsOf(userId);
  return Courts.find(activeCourtFilter(venueIds))
    .populate("court_type_id", "name icon_url description")
    .populate("venue_id", "name")
    .skip(pagination.skipPage)
    .limit(pagination.limitPage)
    .lean();
};

module.exports.getCourtsByVenueIds = async (venueIds) => {
  const key = [...venueIds].map(String).sort().join(",");
  return cache.remember(`owner:courts:${key}`, TTL, () => {
    return Courts.find({
      venue_id: { $in: venueIds },
      deleted: { $ne: true },
    }).lean();
  });
};
module.exports.countCourtsByOwner = async (userId) => {
  const venueIds = await venueIdsOf(userId);
  if (!venueIds.length) return 0;
  return Courts.countDocuments(activeCourtFilter(venueIds));
};
module.exports.countCourtsByVenue = async (venueId, userId) => {
  const venues = await module.exports.getAllVenueByOwnerId(userId);
  const owned = venues.find((v) => String(v._id) === String(venueId));
  if (!owned) return 0;
  return Courts.countDocuments(activeCourtFilter([owned._id]));
};
module.exports.findCourtsByIdVenue = async (venueId, pagination, userId) => {
  const venues = await module.exports.getAllVenueByOwnerId(userId);
  const owned = venues.find((v) => String(v._id) === String(venueId));
  if (!owned) return [];
  return Courts.find(activeCourtFilter([owned._id]))
    .populate("court_type_id", "name icon_url description")
    .populate("venue_id", "name")
    .skip(pagination.skipPage)
    .limit(pagination.limitPage)
    .lean();
};
module.exports.assertCourtOwnedBy = async (courtId, ownerId) => {
  const venueIds = await venueIdsOf(ownerId);
  return Courts.findOne({
    _id: courtId,
    venue_id: { $in: venueIds },
    deleted: { $ne: true },
  });
};

module.exports.updateStatusCourts = async (id, status, ownerId) => {
  const nextStatus = status == "active" ? "maintenance" : "active";
  const filter = { _id: id, deleted: { $ne: true } };
  if (ownerId) {
    const venueIds = await venueIdsOf(ownerId);
    filter.venue_id = { $in: venueIds };
  }
  const result = await Courts.updateOne(filter, { status: nextStatus });
  if (result.matchedCount > 0) cache.clearCatalog();
  return result.matchedCount > 0;
};
module.exports.getOneCourtsById = async (id, ownerId) => {
  if (!ownerId) return Courts.findById(id);
  return module.exports.assertCourtOwnedBy(id, ownerId);
};
module.exports.getCourtDetailById = async (id, ownerId) => {
  const filter = { _id: id, deleted: { $ne: true } };
  if (ownerId) {
    const venueIds = await venueIdsOf(ownerId);
    filter.venue_id = { $in: venueIds };
  }
  return Courts.findOne(filter)
    .populate("court_type_id", "name icon_url description")
    .populate(
      "venue_id",
      "name address district city open_time close_time image_url",
    )
    .lean();
};
module.exports.updateOneCourts = async (id, body, ownerId) => {
  const filter = { _id: id, deleted: { $ne: true } };
  if (ownerId) {
    const venueIds = await venueIdsOf(ownerId);
    filter.venue_id = { $in: venueIds };
  }
  const result = await Courts.updateOne(filter, body);
  if (result.matchedCount > 0) cache.clearCatalog();
  return result.matchedCount > 0;
};
module.exports.createCourtsForOwner = async (body, ownerId) => {
  const venue = await Venues.findOne({
    _id: body.venue_id,
    owner_id: ownerId,
    deleted: false,
  }).select("_id");
  if (!venue) {
    const err = new Error("Cơ sở không hợp lệ");
    err.status = 400;
    throw err;
  }
  const courts = new Courts(body);
  await courts.save();
  cache.clearCatalog();
  return courts;
};
