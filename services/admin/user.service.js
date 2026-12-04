const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const { userRepository: User } = require("../../repositories/user.repository");
const {
  userRoleRepository: UserRole,
  roleRepository: Role,
  rolePermissionRepository: RolePermission,
  permissionRepository: Permission,
} = require("../../repositories/rbac.repository");
const { ServiceError } = require("./auth.service");
const ledger = require("./ledger.service");
const { STATUS_CODES } = require("./catalog");
const policy = require("./rbac-policy");
const rbac = require("./rbac.service");
const { facilityRepository: Venue } = require("../../repositories/facility.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { buildCondition, combineConditions } = require("../../helpers/advanced-search");
const { clearCache, remember, SESSION_TTL_MS } = require("./admin-cache");
const { escapeRegex } = require("../../helpers/query-filter");

const { paginateModel, attachPaginationLinks } = require("../../helpers/admin-pagination");
const ADMIN_ROLE_CODES = ["SUPER_ADMIN", "ADMIN", "ACCOUNT_ADMIN", "COMMISSION_ADMIN"];
const USER_ROLE_ENUM = ["OWNER", "ADMIN", "USER", "SUPER_ADMIN"];

function mapUserRoleColumn(code) {
  return USER_ROLE_ENUM.includes(code) ? code : "ADMIN";
}

function isId(value) {
  return mongoose.Types.ObjectId.isValid(value);
}

function normalizePhone(value) {
  let phone = String(value || "").replace(/[\s.-]/g, "");
  if (phone.startsWith("+84")) phone = "0" + phone.slice(3);
  if (phone.startsWith("84") && phone.length === 11) phone = "0" + phone.slice(2);
  return phone;
}

function readProfile(body) {
  const fullName = String(body.fullName || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const phone = normalizePhone(body.phone);
  if (!fullName) throw new ServiceError("Nhập họ và tên");
  if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
    throw new ServiceError("Email không đúng định dạng");
  }
  if (!/^0(3|5|7|8|9)\d{8}$/.test(phone)) {
    throw new ServiceError(
      "Số điện thoại Việt Nam gồm 10 số, đầu 03, 05, 07, 08 hoặc 09",
    );
  }
  return { fullName, email, phone };
}

function endOldSessions(user) {
  user.token_version = (Number(user.token_version) || 0) + 1;
}

async function mustFindUser(id) {
  if (!isId(id)) throw new ServiceError("Định danh không hợp lệ");
  const user = await User.findById(id);
  if (!user) throw new ServiceError("Không có tài khoản này");
  return user;
}

async function roleOf(userId) {
  const link = await UserRole.findOne({ user_id: userId }).lean();
  if (!link) return null;
  return Role.findById(link.role_id).lean();
}

async function actorMayTouch(actorId, role) {
  const actor = await rbac.accessOf(actorId);
  policy.assertCanTouchProtected(actor.permissions, role && role.is_protected);
  return actor;
}

async function ensureUnique(profile, exceptId) {
  const filter = { $or: [{ email: profile.email }, { phone: profile.phone }] };
  if (exceptId) filter._id = { $ne: exceptId };
  const existed = await User.findOne(filter).lean();
  if (existed) throw new ServiceError("Email hoặc số điện thoại đã có");
}

function rethrowDuplicate(error) {
  if (error && error.code === 11000) {
    throw new ServiceError("Email hoặc số điện thoại đã có");
  }
  throw error;
}

const TRUONG_TAI_KHOAN = {
  fullName: "chu",
  email: "chu",
  phone: "chu",
  status: "chu",
  createdAt: "ngay",
};

/**
 * Hai điều kiện tìm nâng cao. Thành phố lấy từ sân của chủ sân.
 * @param {object} query t1, o1, v1, t2, o2, v2, l2.
 * @returns {Promise<object|null>}
 */
async function buildAdvancedAccountFilter(query) {
  async function singleClause(field, op, raw) {
    const val = String(raw || "").trim();
    if (!field || !val) return null;
    if (field === "thanhPho" || field === "tinh") {
      const escaped = escapeRegex(val);
      const re =
        op === "eq"
          ? new RegExp(`^${escaped}$`, "i")
          : op === "starts"
            ? new RegExp(`^${escaped}`, "i")
            : new RegExp(escaped, "i");
      const negate = op === "ne" || op === "ncontains";
      if (field === "thanhPho") {
        const ids = await Venue.find({ city: re, deleted: { $ne: true } }).distinct(
          "owner_id",
        );
        return negate ? { _id: { $nin: ids } } : { _id: { $in: ids } };
      }
      const venues = await Venue.find({ city: re, deleted: { $ne: true } }).distinct(
        "_id",
      );
      const ids = await Booking.find({ facilityId: { $in: venues } }).distinct("userId");
      return negate ? { _id: { $nin: ids } } : { _id: { $in: ids } };
    }
    return buildCondition(field, op, val, TRUONG_TAI_KHOAN[field]);
  }
  const a = await singleClause(query.t1, query.o1, query.v1);
  const b = await singleClause(query.t2, query.o2, query.v2);
  return combineConditions(a, b, query.l2);
}

async function buildUserFilter(query, forcedRole) {
  const q = String(query.q || "").trim();
  const status = STATUS_CODES.includes(query.status) ? query.status : "";
  const roleCode = forcedRole || (/^[A-Z0-9_]+$/.test(query.role || "") ? query.role : "");
  const parts = [{ deleted_at: null }];
  let ids = query.ids;
  if (typeof ids === "string") {
    ids = ids
      .split(",")
      .map((item) => item.trim())
      .filter((item) => mongoose.isValidObjectId(item));
  }
  if (Array.isArray(ids) && ids.length) parts.push({ _id: { $in: ids } });
  if (status) parts.push({ status });
  if (query.ky === "thang") {
    const month = new Date();
    month.setDate(1);
    month.setHours(0, 0, 0, 0);
    parts.push({ createdAt: { $gte: month } });
  }
  if (roleCode && !Array.isArray(roleCode)) parts.push({ role: roleCode });
  if (q) {
    const regex = new RegExp(escapeRegex(q), "i");
    parts.push({ $or: [{ fullName: regex }, { email: regex }, { phone: regex }] });
  }
  const advanced = await buildAdvancedAccountFilter(query);
  if (advanced) parts.push(advanced);
  return {
    filter: parts.length === 1 ? parts[0] : { $and: parts },
    q,
    status,
    roleCode,
    ky: query.ky === "thang" ? "thang" : "",
    tim: {
      t1: query.t1 || "",
      o1: query.o1 || "",
      v1: query.v1 || "",
      t2: query.t2 || "",
      o2: query.o2 || "",
      v2: query.v2 || "",
      l2: query.l2 || "and",
    },
  };
}

async function list(query, forcedRole) {
  const sortField = ["fullName", "email", "createdAt"].includes(query.sort)
    ? query.sort
    : "createdAt";
  const dir = query.dir === "asc" ? 1 : -1;
  const idKey = Array.isArray(query.ids)
    ? query.ids.map(String).sort().join(".")
    : String(query.ids || "");
  const parsed = await buildUserFilter(query, forcedRole);
  // >>> TRUY VẤN CHẠY Ở ĐÂY: danh sách tài khoản, qua bộ nhớ tạm rồi tới Mongo users.
  const data = await remember(
    `users:${query.path || ""}:${parsed.roleCode}:${parsed.status}:${parsed.ky}:${parsed.q}:${query.page}:${query.pageSize}:${sortField}:${dir}:${idKey}:${parsed.tim.t1}:${parsed.tim.o1}:${parsed.tim.v1}:${parsed.tim.t2}:${parsed.tim.o2}:${parsed.tim.v2}:${parsed.tim.l2}`,
    SESSION_TTL_MS,
    () =>
      paginateModel({
        model: User,
        filter: parsed.filter,
        sort: { [sortField]: dir },
        page: query.page,
        pageSize: query.pageSize,
        select: "fullName email phone role status createdAt",
      }),
  );
  const path = query.path || "/admin/users";
  return {
    users: data.items,
    page: data.page,
    pages: data.totalPages,
    total: data.total,
    q: parsed.q,
    status: parsed.status,
    ky: parsed.ky,
    sort: sortField,
    dir: dir === 1 ? "asc" : "desc",
    pageSize: data.pageSize,
    role: Array.isArray(parsed.roleCode) ? "" : parsed.roleCode,
    ...parsed.tim,
    pagination: attachPaginationLinks(data, path, {
      q: parsed.q,
      status: parsed.status,
      ky: parsed.ky,
      role: Array.isArray(parsed.roleCode) ? "" : parsed.roleCode,
      sort: sortField,
      dir: dir === 1 ? "asc" : "desc",
      pageSize: data.pageSize,
      ...parsed.tim,
    }),
  };
}

async function exportUserList(query, forcedRole) {
  const { filter } = await buildUserFilter(query, forcedRole);
  return User.find(filter)
    .sort({ createdAt: -1 })
    .limit(2000)
    .select("fullName email phone status createdAt")
    .lean();
}

/**
 * Danh sách người có vai trò quản trị. Không nhận id từ query.
 * @param {object} query Bộ lọc tìm kiếm và trang.
 * @returns {Promise<object>}
 */
async function listAdmins(query = {}) {
  const allConsoleRoles = await Role.find({ code: { $nin: ["OWNER", "USER"] } })
    .select("_id code name is_system is_protected")
    .sort({ is_system: -1, name: 1 })
    .lean();
  const roleFilter = String(query.roleFilter || "").trim().toUpperCase();
  const matchedRoles = roleFilter
    ? allConsoleRoles.filter((r) => r.code === roleFilter)
    : allConsoleRoles;

  const allLinks = await UserRole.find({
    role_id: { $in: allConsoleRoles.map((item) => item._id) },
  })
    .select("user_id role_id")
    .lean();
  const allAdminIds = allLinks.map((item) => item.user_id);

  const filteredLinks = roleFilter
    ? allLinks.filter((l) =>
        matchedRoles.some((r) => String(r._id) === String(l.role_id)),
      )
    : allLinks;
  const filteredIds = filteredLinks.map((item) => item.user_id);

  // If roleFilter matched 0 users, pass a dummy ObjectId so list() returns 0 items instead of all users
  const dummyId = new mongoose.Types.ObjectId("000000000000000000000000");
  const cleanQuery = { ...query, role: "" };
  const [data, totalAdmins, activeAdmins, lockedAdmins] = await Promise.all([
    list({
      ...cleanQuery,
      ids: filteredIds.length ? filteredIds : [dummyId],
      path: "/admin/admins",
    }),
    User.countDocuments({ _id: { $in: allAdminIds }, deleted_at: null }),
    User.countDocuments({
      _id: { $in: allAdminIds },
      status: "active",
      deleted_at: null,
    }),
    User.countDocuments({
      _id: { $in: allAdminIds },
      status: "inactive",
      deleted_at: null,
    }),
  ]);

  const [named, activePerms] = await Promise.all([
    UserRole.find({
      user_id: { $in: data.users.map((item) => item._id) },
    })
      .populate("role_id", "name code is_protected")
      .lean(),
    Permission.find({ code: { $not: /^ledger:/ } }).select("_id").lean(),
  ]);
  const permGroups = activePerms.length
    ? await RolePermission.aggregate([
        { $match: { permission_id: { $in: activePerms.map((item) => item._id) } } },
        { $group: { _id: "$role_id", n: { $sum: 1 } } },
      ])
    : [];
  const permOf = new Map(permGroups.map((row) => [String(row._id), row.n]));
  const byUser = new Map(
    named.map((item) => [String(item.user_id), item.role_id]),
  );
  data.users = data.users.map((item) => {
    const role = byUser.get(String(item._id));
    return {
      ...item,
      roleName: role ? role.name : item.role,
      roleCode: role ? role.code : item.role,
      roleId: role ? String(role._id) : "",
      roleProtected: Boolean(role && role.is_protected),
      permissionCount: role ? permOf.get(String(role._id)) || 0 : 0,
      permissionTotal: activePerms.length,
    };
  });
  if (data.pagination) {
    data.pagination = attachPaginationLinks(data.pagination, "/admin/admins", {
      q: data.q,
      status: data.status,
      roleFilter,
      pageSize: data.pageSize,
    });
  }
  data.roleFilter = roleFilter;
  data.adminStats = {
    totalAdmins,
    activeAdmins,
    lockedAdmins,
    roleCount: allConsoleRoles.length,
  };
  return data;
}

async function create(actorId, body, meta) {
  const profile = readProfile(body);
  const password = String(body.password || "");
  if (password.length < 6) throw new ServiceError("Mật khẩu tối thiểu 6 ký tự");

  const role = await Role.findOne({ code: body.role }).lean();
  if (!role) throw new ServiceError("Chọn một vai trò hợp lệ");
  const actor = await actorMayTouch(actorId, role);
  policy.assertCanGrant(actor.permissions, await rbac.permissionsOfRole(role._id));
  await ensureUnique(profile);

  try {
    const user = await User.create({
      ...profile,
      password_hash: await bcrypt.hash(password, 10),
      role: mapUserRoleColumn(role.code),
      status: "active",
    });
    await UserRole.create({ user_id: user._id, role_id: role._id });
    clearCache();
  } catch (error) {
    rethrowDuplicate(error);
  }
}

async function updateProfile(actorId, targetId, body, meta) {
  const profile = readProfile(body);
  const target = await mustFindUser(targetId);
  await ensureUnique(profile, targetId);
  target.fullName = profile.fullName;
  target.email = profile.email;
  target.phone = profile.phone;
  try {
    await target.save();
    clearCache();
  } catch (error) {
    rethrowDuplicate(error);
  }
}

async function resetPassword(actorId, targetId, password, meta) {
  if (String(password || "").length < 8) throw new ServiceError("Mật khẩu mới tối thiểu 8 ký tự");
  const target = await mustFindUser(targetId);
  target.password_hash = await bcrypt.hash(password, 10);
  endOldSessions(target);
  await target.save();
  clearCache();
}

async function changeRole(actorId, targetId, roleCode, meta) {
  policy.assertSelf(actorId, targetId, "Không thể tự đổi vai trò của chính mình");
  const target = await mustFindUser(targetId);
  const next = await Role.findOne({ code: roleCode }).lean();
  if (!next) throw new ServiceError("Không có vai trò này");

  const current = await roleOf(targetId);
  const actor = await actorMayTouch(actorId, current);
  policy.assertCanTouchProtected(actor.permissions, next.is_protected);
  policy.assertCanGrant(actor.permissions, await rbac.permissionsOfRole(next._id));
  policy.assertKeepLastProtected({
    wasProtected: current && current.is_protected,
    willBeProtected: next.is_protected,
    protectedCount: await rbac.countProtectedUsers(),
  });

  await UserRole.findOneAndUpdate(
    { user_id: target._id },
    { user_id: target._id, role_id: next._id },
    { upsert: true },
  );
  target.role = mapUserRoleColumn(next.code);
  endOldSessions(target);
  await target.save();
  clearCache();
}

async function changeStatus(actorId, targetId, status, meta) {
  if (!STATUS_CODES.includes(status)) throw new ServiceError("Trạng thái không hợp lệ");
  if (policy.sameId(actorId, targetId) && status === "inactive") {
    throw new ServiceError("Không thể tự khóa tài khoản đang đăng nhập");
  }

  const target = await mustFindUser(targetId);
  const current = await roleOf(targetId);
  await actorMayTouch(actorId, current);
  if (status === "inactive") {
    policy.assertKeepLastProtected({
      wasProtected: current && current.is_protected,
      willBeProtected: false,
      protectedCount: await rbac.countProtectedUsers(),
    });
  }

  target.status = status;
  endOldSessions(target);
  await target.save();
  clearCache();
}

async function rolesActorMayAssign(actorId) {
  const actor = await rbac.accessOf(actorId);
  const [roles, codesOf] = await Promise.all([
    Role.find().sort({ name: 1 }).lean(),
    rbac.permissionCodesByRole(),
  ]);
  return roles
    .filter((role) => {
      const codes = codesOf.get(String(role._id)) || [];
      const tooHigh =
        !actor.permissions.includes("system:override") &&
        !policy.includesAll(actor.permissions, codes);
      const hiddenProtected =
        role.is_protected && !actor.permissions.includes("system:override");
      return !tooHigh && !hiddenProtected;
    })
    .map((role) => ({ code: role.code, label: role.name }));
}

async function detail(id) {
  if (!isId(id)) throw new ServiceError("Định danh không hợp lệ");
  const user = await User.findById(id).select("-password_hash").lean();
  if (!user) throw new ServiceError("Không có tài khoản này");
  const position = user.role === "OWNER" ? await ledger.ownerPosition(user._id) : null;
  return { user, position };
}

/**
 * Hồ sơ của chính người đang đăng nhập.
 * @param {string} userId Id user.
 * @returns {Promise<object|null>}
 */
async function profileOf(userId) {
  return User.findById(userId).select("-password_hash").lean();
}

/**
 * Sửa tên, email, số điện thoại của chính mình.
 * @param {string} userId Id user.
 * @param {object} body Dữ liệu form.
 * @returns {Promise<object>}
 */
/**
 * Đặt mật khẩu mới cho chính người đang đăng nhập.
 * Không tăng token_version, để phiên hiện tại không bị đá ra.
 * @param {string} userId Id user.
 * @param {object} body currentPassword và newPassword.
 * @returns {Promise<void>}
 */
async function changeOwnPassword(userId, body) {
  const current = String(body.currentPassword || "");
  const next = String(body.newPassword || "");
  if (next.length < 8) throw new ServiceError("Mật khẩu mới tối thiểu 8 ký tự");
  const user = await mustFindUser(userId);
  const matched = await bcrypt.compare(current, user.password_hash || "");
  if (!matched) throw new ServiceError("Mật khẩu hiện tại không đúng");
  user.password_hash = await bcrypt.hash(next, 10);
  await user.save();
  clearCache();
}

/**
 * Xóa một quản trị viên. Không xóa chính mình và không xóa Super Admin cuối cùng.
 * @param {string} actorId Người đang đăng nhập.
 * @param {string} targetId Tài khoản bị xóa.
 * @returns {Promise<void>}
 */
async function removeAdmin(actorId, targetId) {
  policy.assertSelf(actorId, targetId, "Không thể xóa chính mình");
  const target = await mustFindUser(targetId);
  const current = await roleOf(targetId);
  if (!current || ["OWNER", "USER"].includes(current.code)) {
    throw new ServiceError("Chỉ xóa được tài khoản quản trị");
  }
  await actorMayTouch(actorId, current);
  if (current.is_protected) {
    policy.assertKeepLastProtected({
      wasProtected: true,
      willBeProtected: false,
      protectedCount: await rbac.countProtectedUsers(),
    });
  }
  await UserRole.deleteOne({ user_id: target._id });
  await User.deleteOne({ _id: target._id });
  clearCache();
}

async function updateSelf(userId, body) {
  const profile = readProfile(body);
  await ensureUnique(profile, userId);
  const user = await mustFindUser(userId);
  user.fullName = profile.fullName;
  user.email = profile.email;
  user.phone = profile.phone;
  await user.save();
  clearCache();
  return user;
}

module.exports = {
  mapUserRoleColumn,
  list,
  exportUserList,
  listAdmins,
  profileOf,
  updateSelf,
  changeOwnPassword,
  removeAdmin,
  create,
  updateProfile,
  resetPassword,
  changeRole,
  changeStatus,
  rolesActorMayAssign,
  detail,
};
