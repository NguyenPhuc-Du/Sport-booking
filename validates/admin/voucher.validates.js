const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeList(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
}

function fail(req, res, message) {
  req.flash("error", message);
  return res.redirect(req.get("Referer") || "/owner/finance");
}

function validateVoucher(req, res, next, isEdit = false) {
  const {
    code,
    name,
    discount_type,
    discount_value,
    campaign_id,
    apply_scope,
    day_type,
    time_start,
    time_end,
  } = req.body;

  if (!isEdit && (!campaign_id || !campaign_id.trim())) {
    return fail(req, res, "Thiếu thông tin chương trình khuyến mãi");
  }

  const scope = apply_scope || "court";
  if (!["court", "order", "account"].includes(scope)) {
    return fail(req, res, "Loại áp dụng không hợp lệ");
  }

  // 1 lần / tài khoản: mã do hệ thống sinh, ô nhập bị khóa nên không gửi lên.
  if (scope !== "account" && (!code || !String(code).trim())) {
    return fail(req, res, "Vui lòng nhập mã khuyến mãi (Code)");
  }

  if (!name || !name.trim()) {
    return fail(req, res, "Vui lòng nhập tiêu đề voucher");
  }

  if (!discount_type || !["percent", "fixed"].includes(discount_type)) {
    return fail(
      req,
      res,
      "Vui lòng chọn loại giảm giá hợp lệ (Theo % hoặc Số tiền cố định)",
    );
  }

  const discountVal = Number(discount_value);
  if (
    discount_value === undefined ||
    discount_value === "" ||
    isNaN(discountVal) ||
    discountVal <= 0
  ) {
    return fail(req, res, "Giá trị giảm giá phải lớn hơn 0");
  }

  if (discount_type === "percent" && discountVal > 100) {
    return fail(req, res, "Tỷ lệ giảm giá theo phần trăm không được vượt quá 100%");
  }

  // Mã 1 lần / tài khoản: mỗi user đúng 1 lần (cố định trên form)
  if (scope === "account") req.body.quantity = "1";
  // Giảm cố định: không dùng trần giảm tối đa (% kể cả 100% vẫn dùng được)
  if (discount_type === "fixed") req.body.max_discount = "0";

  const qty = Number(req.body.quantity);
  if (
    req.body.quantity === undefined ||
    req.body.quantity === "" ||
    isNaN(qty) ||
    qty < 1
  ) {
    return fail(req, res, "Số lượng voucher phải từ 1 trở lên");
  }

  if (day_type && !["all", "weekday", "weekend"].includes(day_type)) {
    return fail(req, res, "Loại ngày áp dụng không hợp lệ");
  }

  const start = (time_start || "").trim();
  const end = (time_end || "").trim();
  if ((start && !HHMM.test(start)) || (end && !HHMM.test(end))) {
    return fail(req, res, "Khung giờ áp dụng phải đúng định dạng HH:mm (ví dụ: 08:00)");
  }
  if ((start && !end) || (!start && end)) {
    return fail(
      req,
      res,
      "Vui lòng nhập đủ cả giờ bắt đầu và kết thúc, hoặc để trống cả hai",
    );
  }
  if (start && end && end <= start) {
    return fail(
      req,
      res,
      "Giờ kết thúc phải sau giờ bắt đầu (lưu ý chuẩn 24h: 12h đêm là 00:00, 1h sáng là 01:00)",
    );
  }

  if (!normalizeList(req.body.court_ids).length) {
    return fail(req, res, "Vui lòng chọn ít nhất 1 sân con áp dụng voucher");
  }

  next();
}

module.exports.creatPost = (req, res, next) => validateVoucher(req, res, next, false);
module.exports.createPost = module.exports.creatPost;
module.exports.editPatch = (req, res, next) => validateVoucher(req, res, next, true);
