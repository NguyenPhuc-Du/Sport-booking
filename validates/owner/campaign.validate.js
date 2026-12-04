function normalizeList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
}

function fail(req, res, message) {
  req.flash("error", message);
  return res.redirect(req.get("Referer") || "/owner/finance");
}

function validateCampaign(req, res, next, { requireVenues = true } = {}) {
  const { name, start_date, end_date } = req.body;
  const venueIds = normalizeList(req.body.venue_ids || req.body.venue_id);

  if (!name || !name.trim()) {
    return fail(req, res, "Vui lòng nhập tên chương trình khuyến mãi");
  }
  if (requireVenues && !venueIds.length) {
    return fail(req, res, "Vui lòng chọn ít nhất 1 cơ sở áp dụng chương trình");
  }
  if (!start_date) {
    return fail(req, res, "Vui lòng chọn ngày và giờ bắt đầu chương trình");
  }
  if (!end_date) {
    return fail(req, res, "Vui lòng chọn ngày và giờ kết thúc chương trình");
  }

  const start = new Date(start_date);
  const end = new Date(end_date);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return fail(req, res, "Thời gian bắt đầu hoặc kết thúc không đúng định dạng");
  }
  if (end <= start) {
    return fail(req, res, "Ngày kết thúc chương trình phải diễn ra sau ngày bắt đầu");
  }

  next();
}

module.exports.createPost = (req, res, next) =>
  validateCampaign(req, res, next, { requireVenues: true });
module.exports.editPatch = (req, res, next) =>
  validateCampaign(req, res, next, { requireVenues: false });
