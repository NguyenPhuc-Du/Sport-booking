const { remember } = require("./admin-cache");
const Role = require("../../models/role.model");
const Permission = require("../../models/permission.model");
const RolePermission = require("../../models/role-permission.model");
const UserRole = require("../../models/user-role.model");

/**
 * [DB] Ghép một vai trò với danh sách mã quyền.
 * Mục đích: biết vai trò đó được những mã nào (commission:payments, ...).
 * Tham số: roleId — ObjectId trong collection roles.
 * Trả về: { role, permissions } với permissions là mảng chuỗi code.
 *          role null và permissions rỗng nếu không còn document vai trò.
 * Được gọi từ: accessOf, sau khi đã biết role_id của user.
 * Gọi tới: Role.findById, RolePermission.find, Permission.find.
 *
 * Hai lượt truy vấn cố ý nối tiếp: lượt hai cần danh sách permission_id
 * từ lượt một. Lượt một chạy song song role và bảng nối.
 */
async function loadRolePermissions(roleId) {
  /* ===== [DB] TRUY VẤN 1 và 2 (chạy song song): vai trò + bảng nối quyền =====
   * Mục đích      : lấy document vai trò và các permission_id của vai trò đó.
   * Dòng RUN      : Role.findById và RolePermission.find trong Promise.all bên dưới.
   * Chuỗi kết nối : request /admin -> authenticate -> load-access
   *     -> accessOf -> UserRole.findOne -> loadRolePermissions -> hai lệnh này
   *     -> pool config/database.js
   * Tham số       : role_id lấy từ user_roles, không lấy từ query string.
   * Kết quả trả về: role (lean) và mảng { permission_id }.
   * Tần suất chạy : theo cache session:<userId>, tối đa một lần mỗi 60 giây mỗi user.
   * Chi phí       : nhẹ, tìm theo _id và role_id. Nên có index trên role_permissions.role_id.
   * Ví dụ SQL tương đương:
   *     SELECT * FROM roles WHERE _id = ?
   *     SELECT permission_id FROM role_permissions WHERE role_id = ?
   */
  const [role, joins] = await Promise.all([
    Role.findById(roleId).lean(),
    RolePermission.find({ role_id: roleId }).select("permission_id").lean(),
  ]);
  if (!role) return { role: null, permissions: [] };
  /* ===== [DB] TRUY VẤN 3 (chạy sau 1 và 2): đổi id quyền thành mã =====
   * Mục đích      : sidebar và authorize so khớp bằng chuỗi code, không bằng ObjectId.
   * Dòng RUN      : Permission.find bên dưới.
   * Tham số       : $in là danh sách _id lấy từ truy vấn 2. Mongoose gửi dạng mảng,
   *                 không nối chuỗi, nên không có SQL injection.
   * Kết quả trả về: các document chỉ có cột code, rồi map thành mảng chuỗi.
   * Tần suất      : cùng nhịp với truy vấn 1 và 2, ngay sau khi hai lệnh kia xong.
   * Chi phí       : nhẹ. SQL tương đương:
   *     SELECT code FROM permissions WHERE _id IN (?)
   */
  const rows = await Permission.find({
    _id: { $in: joins.map((row) => row.permission_id) },
  })
    .select("code")
    .lean();
  return { role, permissions: rows.map((row) => row.code) };
}

/**
 * [CACHE] Quyền của một user, nhớ 60 giây.
 * Mục đích: load-access.middleware.js hỏi một lần mỗi request mà không
 *           đụng 3 collection mỗi lần F5 trong cùng một phút.
 * Tham số: userId — _id của req.user.
 * Trả về: { role, permissions }. permissions là mảng mã quyền.
 * Được gọi từ: middlewares/admin/load-access.middleware.js.
 * Gọi tới: remember, UserRole.findOne, loadRolePermissions.
 *
 * [LƯU Ý] Đổi quyền trên giao diện phải clearCache(), nếu không user vẫn
 *         dùng mảng quyền cũ đến hết 60 giây.
 */
async function accessOf(userId) {
  return remember(`session:${userId}`, 60000, async () => {
    /* ===== [DB] TRUY VẤN 0 (chạy trước loadRolePermissions): vai trò của user =====
     * Mục đích      : một user console gắn một dòng user_roles. Không có dòng thì
     *                 permissions rỗng và require-admin trả 403.
     * Dòng RUN      : UserRole.findOne bên dưới. Chỉ chạy khi cache session:<userId> hết 60 giây.
     * Chuỗi kết nối : load-access.middleware.js -> accessOf -> remember -> dòng này
     *     -> loadRolePermissions -> res.locals.can và res.locals.menu
     * Tham số       : user_id là _id đã xác thực từ JWT, không lấy từ ô tìm kiếm.
     * Kết quả trả về: { role_id } hoặc null.
     * Tần suất chạy : mỗi request admin đọc cache; DB tối đa 1 lần / phút / user.
     * Chi phí       : một findOne. Nên có index user_roles.user_id.
     * Ví dụ SQL tương đương:
     *     SELECT role_id FROM user_roles WHERE user_id = ? LIMIT 1
     */
    const link = await UserRole.findOne({ user_id: userId }).select("role_id").lean();
    if (!link) return { role: null, permissions: [] };
    return loadRolePermissions(link.role_id);
  });
}

/**
 * [LOGIC] Hỏi một mã quyền có nằm trong mảng đã nạp hay không.
 * Tham số: permissions — mảng chuỗi; code — mã cần kiểm.
 * Trả về: boolean. Mảng rỗng hoặc null thì false.
 * Được gọi từ: load-access (gắn thành res.locals.can cho Pug).
 * Gọi tới: Array.includes. Không gọi DB.
 */
function can(permissions, code) {
  return (permissions || []).includes(code);
}

/**
 * [DB] Gom mã quyền theo từng vai trò, phục vụ màn danh sách vai trò.
 * Tham số: không. Trả về: Map roleId -> mảng code.
 * Được gọi từ: services/admin/user.service.js khi dựng bảng vai trò.
 * Gọi tới: RolePermission.find, Permission.find (chạy song song).
 * Ghép mã làm trong RAM bằng Map, không dùng $lookup.
 */
async function permissionCodesByRole() {
  const [joins, permissions] = await Promise.all([
    RolePermission.find().select("role_id permission_id").lean(),
    Permission.find().select("code").lean(),
  ]);
  const codeOf = new Map(permissions.map((item) => [String(item._id), item.code]));
  const grouped = new Map();
  joins.forEach((join) => {
    const code = codeOf.get(String(join.permission_id));
    if (!code) return;
    const key = String(join.role_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(code);
  });
  return grouped;
}

/**
 * [DB] Mã quyền của một vai trò khi mở form sửa.
 * Tham số: roleId. Trả về: mảng code.
 * Được gọi từ: role.service.js khi mở form vai trò, user.service.js khi gán quyền.
 * Gọi tới: RolePermission.find rồi Permission.find.
 * Khác loadRolePermissions ở chỗ hàm này không trả document vai trò.
 */
async function permissionsOfRole(roleId) {
  const joins = await RolePermission.find({ role_id: roleId }).lean();
  const ids = joins.map((row) => row.permission_id);
  const rows = await Permission.find({ _id: { $in: ids } })
    .select("code")
    .lean();
  return rows.map((row) => row.code);
}

/**
 * [DB] Đếm user đang giữ vai trò được bảo vệ (is_protected).
 * Mục đích: chặn xóa hoặc hạ quyền người super admin cuối cùng.
 * Tham số: exceptUserId — bỏ qua chính user đang sửa, để họ vẫn lưu được hồ sơ của mình.
 * Trả về: số nguyên.
 * Được gọi từ: user.service.js khi đổi vai trò hoặc khóa tài khoản quản trị.
 * Gọi tới: Role.find rồi UserRole.countDocuments.
 */
async function countProtectedUsers(exceptUserId) {
  const roles = await Role.find({ is_protected: true }).select("_id").lean();
  const roleIds = roles.map((row) => row._id);
  const filter = { role_id: { $in: roleIds } };
  if (exceptUserId) filter.user_id = { $ne: exceptUserId };
  return UserRole.countDocuments(filter);
}

module.exports = {
  accessOf,
  can,
  permissionCodesByRole,
  permissionsOfRole,
  countProtectedUsers,
};
