const { prefixOwner } = require("../../config/system");

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function fail(req, res, message, fallback) {
  req.flash("error", message);
  return res.redirect(req.get("Referer") || fallback);
}

function validateVenueHours(req, res, fallback) {
  const open_time = String(req.body.open_time || "").trim().slice(0, 5);
  const close_time = String(req.body.close_time || "").trim().slice(0, 5);

  if (!open_time || !HHMM.test(open_time)) {
    fail(req, res, "Vui lòng chọn giờ mở cửa hợp lệ", fallback);
    return false;
  }
  if (!close_time || !HHMM.test(close_time)) {
    fail(req, res, "Vui lòng chọn giờ đóng cửa hợp lệ", fallback);
    return false;
  }
  if (close_time <= open_time) {
    fail(req, res, "Giờ đóng cửa phải sau giờ mở cửa", fallback);
    return false;
  }

  req.body.open_time = open_time;
  req.body.close_time = close_time;
  return true;
}

module.exports.createVenuePost = (req, res, next) => {
  const fallback = `${prefixOwner}/facilities/venues/create`;
  const name = String(req.body.name || "").trim();
  const address = String(req.body.address || "").trim();
  const city = String(req.body.city || "").trim();
  const district = String(req.body.district || "").trim();

  if (!name) return fail(req, res, "Vui lòng nhập tên cơ sở", fallback);
  if (!address) return fail(req, res, "Vui lòng nhập địa chỉ cơ sở", fallback);
  if (!city) return fail(req, res, "Vui lòng chọn tỉnh / thành phố", fallback);
  if (!district) return fail(req, res, "Vui lòng chọn phường / xã", fallback);
  if (!validateVenueHours(req, res, fallback)) return;

  req.body.name = name;
  req.body.address = address;
  req.body.city = city;
  req.body.district = district;
  next();
};

module.exports.editVenuePost = (req, res, next) => {
  const fallback = `${prefixOwner}/facilities/venues`;
  if (!validateVenueHours(req, res, fallback)) return;
  next();
};

module.exports.courtPost = (req, res, next) => {
  const fallback = `${prefixOwner}/facilities`;
  const raw = String(req.body.capacity ?? "").trim();

  if (!raw) {
    return fail(req, res, "Vui lòng nhập sức chứa sân con", fallback);
  }
  if (!/^\d+$/.test(raw) || Number(raw) < 1) {
    return fail(
      req,
      res,
      "Sức chứa phải là số nguyên dương (không chứa chữ)",
      fallback,
    );
  }

  req.body.capacity = String(Number(raw));
  next();
};
