const asyncHandler = require("../../helpers/async-handler");
const analyticsService = require("../../services/admin/analytics.service");

const index = asyncHandler(async (req, res) => {
  const period = analyticsService.resolvePeriod(req.query);
  const groupMode = analyticsService.resolveGroupMode(req.query);
  const hasViewed =
    req.query.xem === "1" || Boolean(req.query.dang) || Boolean(req.query.bang);
  if (!hasViewed) {
    return res.render("admin/pages/platform/analytics", {
      pageTitle: "Thống kê kinh doanh",
      daXem: false,
      nhom: groupMode,
      ...period,
    });
  }
  const data = await analyticsService.buildReport(req.query, req.query.lamMoi === "1");
  data.nguoi = req.user && req.user.fullName ? req.user.fullName : "Quản trị";
  if (req.query.dang === "excel") return analyticsService.exportExcel(res, data);
  if (req.query.dang === "pdf") return analyticsService.exportPdf(res, data);
  return res.render("admin/pages/platform/analytics", {
    pageTitle: "Thống kê kinh doanh",
    daXem: true,
    ...data,
  });
});

module.exports = { index };
