const systemConfig = require("../../config/system");
const localsAdmin = require("../../middlewares/admin/locals.middleware");
const authenticate = require("../../middlewares/admin/authenticate.middleware");
const loadAccess = require("../../middlewares/admin/load-access.middleware");
const requireConsole = require("../../middlewares/admin/require-admin.middleware");

const authRoutes = require("./auth.route");
const dashboardRoutes = require("./platform-dashboard.route");
const userRoutes = require("./user.route");
const commissionRoutes = require("./commission.route");
const roleRoutes = require("./role.route");
const accountRoutes = require("./account.route");
const paymentRoutes = require("./payment.route");
const reportRoutes = require("./report.route");
const analyticsRoutes = require("./analytics.route");
const { verifyCsrfToken } = require("../../middlewares/admin/csrf.middleware");
const requestTimingMiddleware = require("../../middlewares/admin/timing.middleware");

/**
 * [LOGIC] Gắn toàn bộ khu /admin vào ứng dụng Express. Đây là cổng MVC của web quản trị.
 *
 * Mục đích       : một chỗ quy định thứ tự middleware, rồi chia từng module
 *                  sang route con. Route con gọi controller, controller gọi service.
 * Tham số        : app — đối tượng Express tạo ở index.js.
 * Giá trị trả về : không. Chỉ đăng ký middleware và route.
 * Được gọi từ    : index.js, dòng routeAdmin(app), sau database.connect().
 * Gọi tới        : middleware timing, locals, csrf, authenticate, load-access,
 *                  require-admin, và các file routes/admin/*.route.js.
 *
 * [HỌC] Express xét app.use theo thứ tự đăng ký.
 *       /admin/auth đứng TRƯỚC lớp authenticate. Đảo hai dòng thì trang đăng nhập
 *       cũng bị đòi cookie và redirect vòng.
 * Sơ đồ đầy đủ: docs/LUONG_DU_LIEU_MVC_ADMIN.md
 */
module.exports = (app) => {
  // [UI] PATH = "/admin", lấy từ config/system.js để route và view dùng cùng tiền tố.
  const PATH = systemConfig.prefixAdmin;

  // [LOGIC] Mọi URL /admin, kể cả login: đo thời gian (nếu bật) và gắn biến Pug + token CSRF.
  // Chưa kiểm tra đăng nhập.
  app.use(PATH, requestTimingMiddleware, localsAdmin);
  // [LOGIC] Nhánh công khai. verifyCsrfToken chặn POST đăng nhập giả từ web khác.
  app.use(PATH + "/auth", verifyCsrfToken, authRoutes);

  // [LOGIC] Từ dòng này, request /admin/* (trừ /admin/auth đã xử lý xong) đi qua:
  //   1. authenticate   — cookie JWT, nhớ user trong RAM tối đa 60 giây
  //   2. loadAccess     — vai trò, quyền, cây menu
  //   3. requireConsole — mảng quyền rỗng thì 403 (chặn OWNER và khách)
  //   4. verifyCsrfToken — POST/PUT/PATCH/DELETE phải có token
  // Chưa biết user thì chưa nạp được quyền, nên authenticate đứng trước.
  app.use(PATH, authenticate, loadAccess, requireConsole, verifyCsrfToken);

  /**
   * [UI] GET /admin không có trang riêng.
   * Đưa người vừa đăng nhập tới mục menu đầu tiên họ được phép thấy.
   * Super admin và quản trị hoa hồng không cùng một màn hình mở đầu.
   */
  app.get(PATH, (req, res) => {
    // menu do load-access gắn. Mỗi group là một mục sidebar.
    const groups = res.locals.menu || [];
    // Nhóm có path thì lấy chính nó. Nhóm cha (không path) thì lấy các con.
    // Phần tử [0] là đích redirect.
    const first = groups.flatMap((group) => (group.path ? [group] : group.children || []))[0];
    if (!first) {
      // [UI] Cookie hợp lệ nhưng không còn mục menu nào: 403, không redirect vòng.
      return res.status(403).render("admin/pages/errors/403", {
        pageTitle: "Không có quyền",
      });
    }
    return res.redirect(first.path);
  });

  // [LOGIC] Mỗi dòng là một module MVC. Middleware phía trên đã chạy xong
  // vì các route này được đăng ký sau. Route con tự gắn authorize("mã-quyền").
  app.use(PATH + "/dashboard", dashboardRoutes);
  app.use(PATH + "/users", userRoutes);
  app.use(PATH + "/roles", roleRoutes);
  app.use(PATH + "/commissions", commissionRoutes);
  app.use(PATH + "/accounts", accountRoutes);
  app.use(PATH + "/payments", paymentRoutes);
  app.use(PATH + "/reconciliation", reportRoutes.reconcile);
  app.use(PATH + "/reports", reportRoutes.reports);
  app.use(PATH + "/analytics", analyticsRoutes);
  // [UI] Bí danh tiếng Việt, cùng bộ route thống kê, để /admin/thong-ke vẫn mở được.
  app.use(PATH + "/thong-ke", analyticsRoutes);
  app.use(PATH + "/admins", accountRoutes.admins);
  app.use(PATH + "/profile", accountRoutes.profile);

  // [UI] URL /admin/... không khớp module nào. Đặt sau cùng để không nuốt route thật.
  app.use(PATH, (req, res) => {
    res.status(404).render("admin/pages/errors/404", { pageTitle: "Không tìm thấy" });
  });

  // [LOGIC] Error handler của Express nhận 4 tham số. Chỉ xử lý path /admin.
  // Lỗi của /owner và /api được next(error) chuyển cho handler khác.
  app.use((error, req, res, next) => {
    if (!req.path || !req.path.startsWith(PATH)) return next(error);
    console.error(error);
    // headersSent: response đã gửi dở. Render thêm sẽ ném lỗi thứ hai.
    if (res.headersSent) return next(error);
    res.status(500).render("admin/pages/errors/500", { pageTitle: "Lỗi hệ thống" });
  });
};
