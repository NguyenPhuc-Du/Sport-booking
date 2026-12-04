const asyncHandler = require("../../helpers/async-handler");
const analyticsService = require("../../services/admin/analytics.service");

const index = asyncHandler(async (req, res) => {
  const period = analyticsService.resolvePeriod(req.query);
  const groupMode = analyticsService.resolveGroupMode(req.query);
  const hasViewed =
    req.query.view === "1" || Boolean(req.query.format) || Boolean(req.query.table);
  if (!hasViewed) {
    return res.render("admin/pages/platform/analytics", {
      pageTitle: "Thống kê kinh doanh",
      hasViewed: false,
      groupMode,
      ...period,
    });
  }
  const data = await analyticsService.buildReport(req.query, req.query.refresh === "1");
  data.exportedBy = req.user && req.user.fullName ? req.user.fullName : "Quản trị";
  if (req.query.format === "excel") return analyticsService.exportExcel(res, data);
  if (req.query.format === "pdf") return analyticsService.exportPdf(res, data);
  return res.render("admin/pages/platform/analytics", {
    pageTitle: "Thống kê kinh doanh",
    hasViewed: true,
    ...data,
  });
});

module.exports = { index };
