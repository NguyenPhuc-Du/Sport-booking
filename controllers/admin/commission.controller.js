const asyncHandler = require("../../helpers/async-handler");
const commission = require("../../services/admin/commission.service");
const rate = require("../../services/admin/rate.service");
const { paginateArray, attachPaginationLinks } = require("../../helpers/admin-pagination");
const { ServiceError } = require("../../services/admin/auth.service");

function fail(req, res, error) {
  const message =
    error instanceof ServiceError ? error.message : "Thao tác thất bại";
  req.flash("error", message);
  return res.redirect(req.get("Referrer") || "/admin/commissions");
}

function summarizePeriodTotals(rows) {
  return rows.reduce(
    (sum, row) => {
      sum.revenue += row.revenue || 0;
      sum.fee += row.fee || 0;
      sum.collected += row.collected || 0;
      sum.open += row.open || 0;
      sum.pending += row.pendingBalance || 0;
      sum.available += row.availableBalance || 0;
      sum.netPayout += row.netPayout || 0;
      return sum;
    },
    {
      revenue: 0,
      fee: 0,
      collected: 0,
      open: 0,
      pending: 0,
      available: 0,
      netPayout: 0,
    },
  );
}

const index = asyncHandler(async (req, res) => {
  if (req.query.xemJson === "1") {
    const xem =
      req.query.sua && req.query.tyLe
        ? await rate.previewRateImpact(req.query.sua, req.query.tyLe)
        : null;
    return res.json({ xem });
  }
  const tab = req.query.tab === "cau-hinh" ? "cau-hinh" : "doi-soat";
  const [data, rateConfig] = await Promise.all([
    commission.page(req.query),
    tab === "cau-hinh" ? rate.getRateConfigTable(req.query) : null,
  ]);
  const keyword = String(req.query.q || "").trim().toLowerCase();
  const filteredRows =
    tab === "cau-hinh" || !keyword
      ? data.rows
      : data.rows.filter((row) => {
          const ownerName = String(row.ownerName || "").toLowerCase();
          const email = String(row.ownerEmail || "").toLowerCase();
          return ownerName.includes(keyword) || email.includes(keyword);
        });
  const periodTotals = summarizePeriodTotals(data.rows);
  const pagination = attachPaginationLinks(
    paginateArray(filteredRows, req.query.page, req.query.pageSize),
    "/admin/commissions",
    {
      from: data.period.fromInput,
      to: data.period.toInput,
      cycle: data.period.cycle,
      pageSize: req.query.pageSize || "",
      q: req.query.q || "",
    },
  );
  const filteredConfig = rateConfig ? rate.filterRateConfigTable(rateConfig, req.query) : null;
  const selectedParam = String(req.query.selectedOwnerId || req.query.selected || req.query.chon || "");
  const selectedRow =
    pagination.items.find((item) => String(item.ownerId) === selectedParam) ||
    pagination.items[0] ||
    null;
  res.render("admin/pages/platform/commissions", {
    pageTitle: "Hoa hồng và đối soát",
    activeMenu: "commissions",
    tab,
    rateConfig,
    ...data,
    periodTotals,
    rows: pagination.items,
    pagination,
    selectedOwnerId: selectedRow ? String(selectedRow.ownerId) : "",
    selectedRow,
    ownerRatePage: filteredConfig ? filteredConfig.phanChu : null,
    rateLogPage: filteredConfig ? filteredConfig.phanLog : null,
    hasOwnerFilter: filteredConfig ? filteredConfig.coLocChu : false,
    hasLogFilter: filteredConfig ? filteredConfig.coLocLog : false,
    logError: filteredConfig ? filteredConfig.loiLog : "",
    pageSize: pagination.pageSize,
    q: req.query.q || "",
    rateType: req.query.rateType || req.query.loai || "",
    logQ: req.query.logQ || "",
    logTu: req.query.logTu || "",
    logDen: req.query.logDen || "",
  });
});

const saveRateConfig = asyncHandler(async (req, res) => {
  try {
    await rate.saveRateSetting(req.body, req.user._id);
    req.flash(
      "success",
      "Đã lưu tỷ lệ. Chỉ giao dịch sau ngày hiệu lực dùng tỷ lệ mới.",
    );
  } catch (error) {
    req.flash("error", error.message || "Không lưu được tỷ lệ");
  }
  return res.redirect("/admin/commissions?tab=cau-hinh");
});

const close = asyncHandler(async (req, res) => {
  try {
    const payout = await commission.closePeriod(req.user._id, req.body);
    req.flash(
      "success",
      payout && payout.code
        ? `Đã chốt đối soát và tạo phiếu ${payout.code}`
        : "Đã chốt giá kỳ này",
    );
  } catch (error) {
    return fail(req, res, error);
  }
  const query = new URLSearchParams({
    from: req.body.from || "",
    to: req.body.to || "",
    cycle: req.body.cycle || "",
  });
  return res.redirect(`/admin/commissions?${query.toString()}`);
});

const collect = asyncHandler(async (req, res) => {
  try {
    const count = await commission.markCommissionCollected(req.body.ownerId, req.body);
    req.flash(
      "success",
      count
        ? `Đã đánh dấu đã thu ${count} dòng`
        : "Không còn dòng nào cần đánh dấu",
    );
  } catch (error) {
    return fail(req, res, error);
  }
  const query = new URLSearchParams({
    from: req.body.from || "",
    to: req.body.to || "",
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

module.exports = {
  index,
  close,
  collect,
  saveRateConfig,
  updatePayout,
  completeRefund,
};
