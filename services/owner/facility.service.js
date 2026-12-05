const {
  facilityRepository: Venues,
  courtRepository: Courts,
  courtTypeRepository: CourtsType,
} = require("../../repositories/facility.repository");
const cache = require("../../helpers/memory-cache");

const TTL = 60 * 1000; //60 giây

module.exports.getAllVenueByOwnerId = async (id) => {
  return cache.remember(`owner:venues:${id}`, TTL, () => {
    return Venues.find({ deleted: false, owner_id: id })
      .sort({ created_at: -1 }) //sắp xếp thời gian tạo giảm dần
      .lean(); //tối ưu bộ  nhớ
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
function requireVenueHours(body = {}) {
  const open_time = String(body.open_time || "").trim().slice(0, 5);
  const close_time = String(body.close_time || "").trim().slice(0, 5);
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!open_time || !hhmm.test(open_time)) {
    const err = new Error("Vui lòng chọn giờ mở cửa hợp lệ");
    err.status = 400;
    throw err;
  }
  if (!close_time || !hhmm.test(close_time)) {
    const err = new Error("Vui lòng chọn giờ đóng cửa hợp lệ");
    err.status = 400;
    throw err;
  }
  if (close_time <= open_time) {
    const err = new Error("Giờ đóng cửa phải sau giờ mở cửa");
    err.status = 400;
    throw err;
  }
  return { open_time, close_time };
}

function requireVenueFields(body = {}) {
  const name = String(body.name || "").trim();
  const address = String(body.address || "").trim();
  const city = String(body.city || "").trim();
  const district = String(body.district || "").trim(); //xoá khảong trắng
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
  const { open_time, close_time } = requireVenueHours(body);
  return { ...body, name, address, city, district, open_time, close_time };
}

module.exports.createVenue = async (body) => {
  const venues = Venues.build(requireVenueFields(body)); //làm sạch dữ liệu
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
  const { open_time, close_time } = requireVenueHours(body);
  const filter = { _id: id, deleted: false };
  if (ownerId) filter.owner_id = ownerId;
  const result = await Venues.updateOne(filter, { ...body, open_time, close_time });
  if (result.matchedCount > 0) cache.clearCatalog();
  return result.matchedCount > 0;
};
async function venueIdsOf(userId) {
  //lấy tất cả cơ sở của ng dùng
  const venues = await module.exports.getAllVenueByOwnerId(userId);
  return venues.map((venue) => venue._id); //chỉ lấy id
}

function activeCourtFilter(venueIds) {
  return {
    venue_id: { $in: venueIds }, // sân thuộc các cơ sở này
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
  const owned = venues.find((v) => String(v._id) === String(venueId)); //ép kiểu
  if (!owned) return 0;
  return Courts.countDocuments(activeCourtFilter([owned._id]));
};
module.exports.findCourtsByIdVenue = async (venueId, pagination, userId) => {
  const venues = await module.exports.getAllVenueByOwnerId(userId);
  const owned = venues.find((v) => String(v._id) === String(venueId));
  if (!owned) return [];
  return Courts.find(activeCourtFilter([owned._id]))
    .populate("court_type_id", "name icon_url description") // join vs court_type chỉ lấy name,....
    .populate("venue_id", "name")
    .skip(pagination.skipPage)
    .limit(pagination.limitPage)
    .lean();
};
module.exports.assertCourtOwnedBy = async (courtId, ownerId) => {
  //kiểm tra xem sân con này có thuộc owner đso  ko
  const venueIds = await venueIdsOf(ownerId);
  return Courts.findOne({
    _id: courtId,
    venue_id: { $in: venueIds }, //sân con này phải nằm trong danh sách cơ sở tạo bởi owner hay ko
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
function requireCourtCapacity(body = {}) {
  const raw = String(body.capacity ?? "").trim();
  if (!raw) {
    const err = new Error("Vui lòng nhập sức chứa sân con");
    err.status = 400;
    throw err;
  }
  if (!/^\d+$/.test(raw) || Number(raw) < 1) {
    const err = new Error("Sức chứa phải là số nguyên dương (không chứa chữ)");
    err.status = 400;
    throw err;
  }
  return String(Number(raw));
}

module.exports.updateOneCourts = async (id, body, ownerId) => {
  const capacity = requireCourtCapacity(body);
  const filter = { _id: id, deleted: { $ne: true } }; // ne là not equal
  if (ownerId) {
    const venueIds = await venueIdsOf(ownerId); //lấy danh sách id cơ sở dc tạo bởi ng dùng
    filter.venue_id = { $in: venueIds };
  }
  const result = await Courts.updateOne(filter, { ...body, capacity });
  if (result.matchedCount > 0) cache.clearCatalog(); // nếu số lượng bản ghi >0( đã tìm được thì xoá cache cũ), matched count : số bản ghi khớp tìm thấy,modifile là thay đổi
  return result.matchedCount > 0; //trả vè true/false để biết thành công không
};
module.exports.createCourtsForOwner = async (body, ownerId) => {
  const capacity = requireCourtCapacity(body);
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
  const courts = Courts.build({ ...body, capacity });
  await courts.save();
  cache.clearCatalog();
  return courts;
}; //done
