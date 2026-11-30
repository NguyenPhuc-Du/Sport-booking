function normalizeList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
}

function validateCampaign(req, res, next, { requireVenues = true } = {}) {
  const { name, start_date, end_date } = req.body;
  const venueIds = normalizeList(req.body.venue_ids || req.body.venue_id);

  if (!name || !name.trim()) {
    req.flash("error", "Vui lòng nhập tên chương trình khuyến mãi");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (requireVenues && !venueIds.length) {
    req.flash("error", "Vui lòng chọn ít nhất 1 cơ sở áp dụng chương trình");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (!start_date) {
    req.flash("error", "Vui lòng chọn ngày và giờ bắt đầu chương trình");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (!end_date) {
    req.flash("error", "Vui lòng chọn ngày và giờ kết thúc chương trình");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  const start = new Date(start_date);
  const end = new Date(end_date);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    req.flash("error", "Thời gian bắt đầu hoặc kết thúc không đúng định dạng");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (end <= start) {
    req.flash("error", "Ngày kết thúc chương trình phải diễn ra sau ngày bắt đầu");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  next();
}

module.exports.createPost = (req, res, next) =>
  validateCampaign(req, res, next, { requireVenues: true });
module.exports.editPatch = (req, res, next) =>
  validateCampaign(req, res, next, { requireVenues: false });
