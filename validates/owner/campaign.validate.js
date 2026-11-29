function validateCampaign(req, res, next) {
  const { name, venue_id, start_date, end_date } = req.body;

  if (!name || !name.trim()) {
    req.flash("error", "Vui lòng nhập tên chương trình khuyến mãi");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (!venue_id || !venue_id.trim()) {
    req.flash("error", "Vui lòng chọn cơ sở áp dụng chương trình");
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

module.exports.createPost = validateCampaign;
module.exports.editPatch = validateCampaign;
