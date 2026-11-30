const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
}

function normalizeProductIds(raw) {
  return normalizeList(raw);
}

function validateVoucher(req, res, next, isEdit = false) {
  const {
    code,
    name,
    discount_type,
    discount_value,
    quantity,
    campaign_id,
    apply_scope,
    day_type,
    time_start,
    time_end,
  } = req.body;

  if (!isEdit && (!campaign_id || !campaign_id.trim())) {
    req.flash("error", "Thiếu thông tin chương trình khuyến mãi");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  const venueIds = normalizeList(req.body.venue_ids || req.body.venue_id);
  if (req.body.venue_ids !== undefined && !venueIds.length) {
    req.flash("error", "Vui lòng chọn ít nhất 1 cơ sở để áp dụng voucher");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (!code || !code.trim()) {
    req.flash("error", "Vui lòng nhập mã khuyến mãi (Code)");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (!name || !name.trim()) {
    req.flash("error", "Vui lòng nhập tiêu đề voucher");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (!discount_type || !["percent", "fixed"].includes(discount_type)) {
    req.flash("error", "Vui lòng chọn loại giảm giá hợp lệ (Theo % hoặc Số tiền cố định)");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  const discountVal = Number(discount_value);
  if (
    discount_value === undefined ||
    discount_value === "" ||
    isNaN(discountVal) ||
    discountVal <= 0
  ) {
    req.flash("error", "Giá trị giảm giá phải lớn hơn 0");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (discount_type === "percent" && discountVal > 100) {
    req.flash("error", "Tỷ lệ giảm giá theo phần trăm không được vượt quá 100%");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  const qty = Number(quantity);
  if (
    quantity === undefined ||
    quantity === "" ||
    isNaN(qty) ||
    qty < 1
  ) {
    req.flash("error", "Số lượng voucher phải từ 1 trở lên");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  const scope = apply_scope || "court";
  if (!["court", "drink", "order"].includes(scope)) {
    req.flash("error", "Loại áp dụng không hợp lệ");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (day_type && !["all", "weekday", "weekend"].includes(day_type)) {
    req.flash("error", "Loại ngày áp dụng không hợp lệ");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  const start = (time_start || "").trim();
  const end = (time_end || "").trim();
  if ((start && !HHMM.test(start)) || (end && !HHMM.test(end))) {
    req.flash("error", "Khung giờ áp dụng phải đúng định dạng HH:mm (ví dụ: 08:00)");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }
  if ((start && !end) || (!start && end)) {
    req.flash("error", "Vui lòng nhập đủ cả giờ bắt đầu và kết thúc, hoặc để trống cả hai");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }
  if (start && end && end <= start) {
    req.flash("error", "Giờ kết thúc phải sau giờ bắt đầu (lưu ý chuẩn 24h: 12h đêm là 00:00, 1h sáng là 01:00)");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  if (scope === "drink" && !normalizeProductIds(req.body.product_ids).length) {
    req.flash("error", "Voucher đồ uống cần chọn ít nhất 1 sản phẩm áp dụng");
    return res.redirect(req.get("Referer") || "/owner/finance");
  }

  next();
}

module.exports.creatPost = (req, res, next) => validateVoucher(req, res, next, false);
module.exports.createPost = module.exports.creatPost;
module.exports.editPatch = (req, res, next) => validateVoucher(req, res, next, true);
