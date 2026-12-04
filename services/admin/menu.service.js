const { menuItemRepository: MenuItem } = require("../../repositories/rbac.repository");
const { remember, SESSION_TTL_MS } = require("./admin-cache");

/**
 * [LOGIC] Dựng cây menu sidebar từ danh sách phẳng, theo quyền của user.
 * Mục đích: sider.pug chỉ lặp cây đã lọc. User không thấy mục mình không có mã quyền.
 * Tham số: permissions — mảng mã quyền từ rbac.service;
 *          items — mọi dòng menu_items, đã sort theo order.
 * Trả về: mảng nhóm cấp một. Nhóm có path thì là link. Nhóm không path thì là cha,
 *         children là các mục con cùng parentCode.
 * Được gọi từ: getMenuForUser.
 * Gọi tới: không gọi DB. Lọc trên mảng trong RAM.
 *
 * [HỌC] Mục không khai báo requiredPermission thì ai cũng thấy.
 *       Nhóm cha bị bỏ nếu không có path và không còn con nào sau khi lọc.
 */
function buildMenuTreeForPermissions(permissions, items) {
  const allowed = new Set(permissions || []);
  const rows = items || [];
  const visible = rows.filter((item) => {
    if (!item.requiredPermission) return true;
    return allowed.has(item.requiredPermission);
  });
  const childrenOf = new Map();
  visible.forEach((item) => {
    const key = item.parentCode || "";
    if (!childrenOf.has(key)) childrenOf.set(key, []);
    childrenOf.get(key).push(item);
  });
  childrenOf.forEach((list) => list.sort((a, b) => a.order - b.order));
  return (childrenOf.get("") || [])
    .map((item) => ({
      ...item,
      children: item.path ? [] : childrenOf.get(item.code) || [],
    }))
    .filter((item) => item.path || item.children.length);
}

/**
 * [CACHE] Lấy menu cho một user.
 * Mục đích: mọi trang admin dùng chung một sidebar.
 * Tham số: permissions — mã quyền của user hiện tại.
 * Trả về: cây menu đã lọc.
 * Được gọi từ: middlewares/admin/load-access.middleware.js.
 * Gọi tới: remember("menu"), MenuItem.find, buildMenuTreeForPermissions.
 *
 * [CACHE] Danh sách menu gốc nhớ tới 10 phút (SESSION_TTL_MS), dùng chung mọi user.
 *         Bước lọc theo quyền chạy mỗi request, trên bản trong RAM, không thêm truy vấn.
 *         Seed menu mới cần clearCache hoặc đợi hết hạn thì sidebar mới đổi.
 *
 * ===== [DB] TRUY VẤN: Danh sách mục menu =====
 * Mục đích      : lấy toàn bộ menu_items để dựng sidebar.
 * Dòng RUN      : MenuItem.find bên trong loader. remember bỏ qua dòng này
 *                 khi bản "menu" còn trong hạn (5 phút tươi, đến 10 phút trả cũ).
 * Chuỗi kết nối : Trình duyệt mở bất kỳ trang /admin đã đăng nhập
 *     -> authenticate -> load-access.middleware.js
 *     -> getMenuForUser -> remember -> MenuItem.find
 *     -> pool config/database.js -> buildMenuTreeForPermissions
 *     -> res.locals.menu -> views/admin/partials/sider.pug
 * Tham số       : find() không có filter. sort({ order: 1 }) chỉ sắp xếp.
 * Kết quả trả về: mảng plain object (lean), mọi cột của menu item.
 * Tần suất chạy : DB tối đa một lần mỗi 5–10 phút cho cả process, không phải mỗi click.
 * Chi phí       : nhẹ. Collection nhỏ, không JOIN. Nên có index không bắt buộc.
 * Ví dụ SQL tương đương: SELECT * FROM menu_items ORDER BY "order" ASC
 */
async function getMenuForUser(permissions) {
  const items = await remember("menu", SESSION_TTL_MS, () =>
    MenuItem.find().sort({ order: 1 }).lean(),
  );
  return buildMenuTreeForPermissions(permissions, items);
}

module.exports = {
  buildMenuTreeForPermissions,
  getMenuForUser,
};
