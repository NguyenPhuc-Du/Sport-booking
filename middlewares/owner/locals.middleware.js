const systemConfig = require("../../config/system");
const facilityService = require("../../services/owner/facility.service");

function resolveActiveMenu(path) {
  if (path.startsWith("/facilities")) return "facilities";
  if (path.startsWith("/finance/bank-account")) return "bank-account";
  if (path.startsWith("/finance/payouts")) return "payouts";
  if (path.startsWith("/finance")) return "finance";
  if (path.startsWith("/bookings/list")) return "booking-list";
  if (path.startsWith("/bookings")) return "bookings";
  if (path.startsWith("/drinks")) return "drinks";
  if (path.startsWith("/reviews")) return "reviews";
  if (path.startsWith("/profile")) return "profile";
  if (path.startsWith("/dashboard/reports")) return "reports";
  if (path.startsWith("/dashboard") || path === "/" || path === "") {
    return "dashboard";
  }
  return "";
}

module.exports = async (req, res, next) => {
  res.locals.prefixOwner = systemConfig.prefixOwner;
  // Giữ alias để view cũ dùng prefixAdmin không gãy link
  res.locals.prefixAdmin = systemConfig.prefixOwner;
  res.locals.panelRole = "owner";
  res.locals.panelHome = systemConfig.prefixOwner + "/dashboard";
  res.locals.activeMenu = resolveActiveMenu(req.path || "");
  res.locals.sidebarVenueName = "Cơ sở của bạn";
  res.locals.sidebarVenueExtra = "";

  try {
    const ownerId = res.locals.user && res.locals.user.id;
    if (ownerId) {
      const venues = await facilityService.getAllVenueByOwnerId(ownerId);
      if (venues && venues.length) {
        res.locals.sidebarVenueName = venues[0].name;
        res.locals.sidebarVenueExtra =
          venues.length > 1 ? `+${venues.length - 1} cơ sở khác` : "";
      }
    }
  } catch (error) {
    // giữ fallback
  }
  next();
};
