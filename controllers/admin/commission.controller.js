const asyncHandler = require("../../middlewares/admin/async-handler");
const commission = require("../../services/admin/commission.service");
const { ServiceError } = require("../../services/admin/auth.service");

function fail(req, res, error) {
  const message =
    error instanceof ServiceError ? error.message : "Thao tác thất bại";
  req.flash("error", message);
  return res.redirect(req.get("Referrer") || "/admin/commissions");
}

const index = asyncHandler(async (req, res) => {
  const data = await commission.page(req.query);
  res.render("admin/pages/platform/commissions", {
    pageTitle: "Hoa hồng & Giải ngân",
    activeMenu: "commissions",
    ...data,
  });
});

const close = asyncHandler(async (req, res) => {
  try {
    const payout = await commission.closePeriod(req.user._id, req.body);
    req.flash("success", `Đã chốt đối soát và tạo phiếu ${payout.code}`);
  } catch (error) {
    return fail(req, res, error);
  }
  const query = new URLSearchParams({
    from: req.body.from,
    to: req.body.to,
    cycle: req.body.cycle || "",
  });
  return res.redirect(`/admin/commissions?${query.toString()}`);
});

const updatePayout = asyncHandler(async (req, res) => {
  try {
    const payout = await commission.updatePayoutStatus(
      req.user._id,
      req.params.id,
      req.body,
    );
    req.flash("success", `Đã cập nhật phiếu ${payout.code}`);
  } catch (error) {
    return fail(req, res, error);
  }
  return res.redirect(req.get("Referrer") || "/admin/commissions");
});

const completeRefund = asyncHandler(async (req, res) => {
  try {
    const tx = await commission.completeTransactionRefund(
      req.user._id,
      req.params.id,
      req.body,
    );
    req.flash("success", `Đã xác nhận hoàn tiền cho đơn ${tx.bookingCode}`);
  } catch (error) {
    return fail(req, res, error);
  }
  return res.redirect(req.get("Referrer") || "/admin/commissions");
});

module.exports = { index, close, updatePayout, completeRefund };
