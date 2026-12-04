const mongoose = require("mongoose");
const asyncHandler = require("../../helpers/async-handler");
const { downloadExcel, readExcelRows } = require("../../helpers/excel-export");
const { exportReportPdf } = require("../../helpers/pdf-receipt");
const { formatDate, formatDateTime } = require("../../helpers/format");
const userService = require("../../services/admin/user.service");
const accountService = require("../../services/admin/account.service");
const { ServiceError } = require("../../services/admin/auth.service");

function formatError(error, fallback = "Không lưu được. Thử lại.") {
  return error instanceof ServiceError ? error.message : fallback;
}

function adminReturnUrl(req) {
  const next = String(req.body.next || "");
  if (next === "/admin/admins" || next.startsWith("/admin/admins?")) return next;
  if (req.params.id) return `/admin/admins?selected=${req.params.id}`;
  return "/admin/admins";
}

function resolveReturnUrl(req) {
  const next = String(req.body.next || "");
  const basePath = `/admin/accounts/${req.params.accountType}`;
  if (
    next === basePath ||
    next.startsWith(`${basePath}?`) ||
    next.startsWith(`${basePath}/`)
  ) {
    return next;
  }
  return basePath;
}

function runAccountAction(work, { success, errorFallback, redirectTo, onErrorRedirectTo }) {
  return asyncHandler(async (req, res) => {
    try {
      const result = await work(req, res);
      const msg = typeof success === "function" ? success(req, result) : success;
      if (msg) req.flash("success", msg);
    } catch (error) {
      req.flash("error", formatError(error, errorFallback));
      if (onErrorRedirectTo) {
        return res.redirect(
          typeof onErrorRedirectTo === "function" ? onErrorRedirectTo(req) : onErrorRedirectTo,
        );
      }
    }
    const target = typeof redirectTo === "function" ? redirectTo(req) : redirectTo;
    return res.redirect(target);
  });
}

function listByAccountType(accountType) {
  const meta = accountService.resolveAccountType(accountType);
  const path = `/admin/accounts/${accountType}`;
  return asyncHandler(async (req, res) => {
    const [data, stats] = await Promise.all([
      userService.list({ ...req.query, path }, meta.role),
      accountService.getAccountStats(meta.role),
    ]);
    let detail = null;
    let detailError = "";
    let selectedId = String(req.query.selected || req.query.chon || "");
    if (!selectedId && data.users && data.users.length) {
      selectedId = String(data.users[0]._id);
    }
    if (mongoose.isValidObjectId(selectedId)) {
      try {
        detail = await accountService.getAccountDetail(accountType, selectedId, {});
      } catch (_) {
        detail = null;
        detailError = "Không mở được hồ sơ này.";
      }
    }
    res.render("admin/pages/platform/accounts", {
      pageTitle: meta.title,
      title: meta.title,
      description: `Danh sách ${meta.title.toLowerCase()} trên sàn. Bấm một dòng để mở chi tiết bên phải.`,
      basePath: path,
      accountType,
      stats,
      detail,
      detailError,
      selectedId,
      ...data,
    });
  });
}

const owners = listByAccountType("owners");
const customers = listByAccountType("customers");

const detail = asyncHandler(async (req, res) => {
  try {
    const data = await accountService.getAccountDetail(
      req.params.accountType,
      req.params.id,
      req.query,
    );
    const validTabs = ["san", "giao-dich", "hoat-dong"];
    const tab =
      data.hoSo && data.hoSo.sanDangXem
        ? "san"
        : validTabs.includes(req.query.tab)
          ? req.query.tab
          : "tong-quan";
    res.render("admin/pages/platform/account-detail", {
      pageTitle: data.user.fullName,
      accountType: req.params.accountType,
      tab,
      ...data,
    });
  } catch (error) {
    req.flash("error", formatError(error));
    res.redirect(`/admin/accounts/${req.params.accountType}`);
  }
});

const form = asyncHandler(async (req, res) => {
  const meta = accountService.resolveAccountType(req.params.accountType);
  const editing = Boolean(req.params.id);
  const user = editing
    ? (await accountService.getAccountDetail(req.params.accountType, req.params.id, {}, false)).user
    : null;
  res.render("admin/pages/platform/account-form", {
    pageTitle: editing ? "Sửa tài khoản" : `Thêm ${meta.title.toLowerCase()}`,
    accountType: req.params.accountType,
    title: meta.title,
    user,
  });
});

const createAccount = runAccountAction(
  async (req) => {
    const meta = accountService.resolveAccountType(req.params.accountType);
    await userService.create(req.user._id, { ...req.body, role: meta.role }, { ip: req.ip });
    return meta;
  },
  {
    success: (_, meta) => `Đã thêm ${meta.title.toLowerCase()}`,
    redirectTo: (req) => `/admin/accounts/${req.params.accountType}`,
    onErrorRedirectTo: (req) => `/admin/accounts/${req.params.accountType}/new`,
  },
);

const updateAccount = runAccountAction(
  (req) => userService.updateProfile(req.user._id, req.params.id, req.body, { ip: req.ip }),
  {
    success: "Đã lưu thông tin",
    redirectTo: (req) => `/admin/accounts/${req.params.accountType}/${req.params.id}`,
  },
);

const resetAccountPassword = runAccountAction(
  async (req) => {
    const data = await accountService.getAccountDetail(
      req.params.accountType,
      req.params.id,
      {},
      false,
    );
    await userService.resetPassword(req.user._id, req.params.id, req.body.password, {
      ip: req.ip,
    });
    return data.user.fullName;
  },
  {
    success: (_, fullName) => `Đã đặt lại mật khẩu cho ${fullName}`,
    redirectTo: resolveReturnUrl,
  },
);

const updateAccountStatus = runAccountAction(
  (req) =>
    userService.changeStatus(req.user._id, req.params.id, req.body.status, {
      ip: req.ip,
    }),
  {
    success: (req) =>
      req.body.status === "inactive" ? "Đã khóa tài khoản" : "Đã mở tài khoản",
    redirectTo: resolveReturnUrl,
  },
);

const deleteAccount = runAccountAction(
  (req) => accountService.deleteAccount(req.user._id, req.params.accountType, req.params.id),
  {
    success: (_, message) => message,
    redirectTo: resolveReturnUrl,
  },
);

const admins = asyncHandler(async (req, res) => {
  const [data, roles] = await Promise.all([
    userService.listAdmins(req.query),
    userService.rolesActorMayAssign(req.user._id),
  ]);
  const users = data.users || [];
  let selectedId = String(req.query.selected || req.query.chon || "");
  if (!users.some((item) => String(item._id) === selectedId)) {
    selectedId = users.length ? String(users[0]._id) : "";
  }
  res.render("admin/pages/platform/accounts", {
    pageTitle: "Quản trị viên & Phân quyền",
    title: "Quản trị viên & Phân quyền",
    basePath: "/admin/admins",
    showCreate: true,
    consoleRoles: roles.filter(
      (item) => !["OWNER", "USER"].includes(item.code),
    ),
    ...data,
    selectedId,
  });
});

const createAdmin = runAccountAction(
  (req) => userService.create(req.user._id, req.body, { ip: req.ip }),
  {
    success: "Đã tạo tài khoản quản trị viên mới",
    errorFallback: "Không tạo được quản trị viên",
    redirectTo: "/admin/admins",
  },
);

const updateAdmin = runAccountAction(
  async (req) => {
    await userService.updateProfile(req.user._id, req.params.id, req.body, { ip: req.ip });
    const nextRole = String(req.body.role || "").trim().toUpperCase();
    const currentRole = String(req.body.currentRole || "").trim().toUpperCase();
    if (
      nextRole &&
      nextRole !== currentRole &&
      String(req.user._id) !== String(req.params.id) &&
      req.access?.permissions?.includes("user:change_role")
    ) {
      await userService.changeRole(req.user._id, req.params.id, nextRole, { ip: req.ip });
    }
  },
  {
    success: "Đã cập nhật thông tin quản trị viên",
    redirectTo: adminReturnUrl,
  },
);

const changeAdminRole = runAccountAction(
  (req) => {
    const nextRole = String(req.body.role || "").trim().toUpperCase();
    return userService.changeRole(req.user._id, req.params.id, nextRole, { ip: req.ip });
  },
  {
    success: "Đã cập nhật vai trò phân quyền cho quản trị viên",
    redirectTo: adminReturnUrl,
  },
);

const toggleAdminStatus = runAccountAction(
  (req) => userService.changeStatus(req.user._id, req.params.id, req.body.status, { ip: req.ip }),
  {
    success: (req) =>
      req.body.status === "inactive"
        ? "Đã khóa tài khoản quản trị viên"
        : "Đã mở khóa tài khoản quản trị viên",
    redirectTo: adminReturnUrl,
  },
);

const resetAdminPassword = runAccountAction(
  (req) => userService.resetPassword(req.user._id, req.params.id, req.body.password, { ip: req.ip }),
  {
    success: "Đã đặt lại mật khẩu cho quản trị viên",
    redirectTo: adminReturnUrl,
  },
);

const removeAdmin = runAccountAction(
  (req) => userService.removeAdmin(req.user._id, req.params.id),
  {
    success: "Đã xóa quản trị viên",
    errorFallback: "Không xóa được",
    redirectTo: adminReturnUrl,
  },
);

const profile = asyncHandler(async (req, res) => {
  const user = await userService.profileOf(req.user._id);
  res.render("admin/pages/platform/profile", {
    pageTitle: "Thông tin tài khoản",
    profile: user,
    error: null,
  });
});

const changePassword = runAccountAction(
  async (req) => {
    if (String(req.body.newPassword || "") !== String(req.body.confirm || "")) {
      throw new ServiceError("Mật khẩu nhập lại chưa khớp");
    }
    await userService.changeOwnPassword(req.user._id, req.body);
  },
  {
    success: "Đã đổi mật khẩu",
    errorFallback: "Không đổi được mật khẩu",
    redirectTo: "/admin/profile",
  },
);

const saveProfile = asyncHandler(async (req, res) => {
  try {
    await userService.updateSelf(req.user._id, req.body);
    req.flash("success", "Đã lưu thông tin");
    return res.redirect("/admin/profile");
  } catch (error) {
    const message = formatError(error, "Không lưu được");
    const user = await userService.profileOf(req.user._id);
    return res.status(400).render("admin/pages/platform/profile", {
      pageTitle: "Thông tin tài khoản",
      profile: { ...user, ...req.body },
      error: message,
    });
  }
});

const EXCEL_COLUMNS = [
  { header: "Họ tên", key: "fullName", width: 28 },
  { header: "Email", key: "email", width: 32 },
  { header: "Số điện thoại", key: "phone", width: 18 },
  { header: "Mật khẩu", key: "password", width: 18 },
];

const exportExcel = asyncHandler(async (req, res) => {
  const meta = accountService.resolveAccountType(req.params.accountType);
  const rows = await userService.exportUserList(req.query, meta.role);
  await downloadExcel(
    res,
    `${req.params.accountType}.xlsx`,
    EXCEL_COLUMNS.slice(0, 3).concat([{ header: "Trạng thái", key: "status", width: 16 }]),
    rows.map((row) => ({
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      status: row.status === "active" ? "Hoạt động" : "Đã khóa",
    })),
  );
});

const downloadExcelTemplate = asyncHandler(async (req, res) => {
  await downloadExcel(res, "mau-tai-khoan.xlsx", EXCEL_COLUMNS, [
    { fullName: "Nguyễn Văn A", email: "a@email.com", phone: "0912345678", password: "MatKhau@1" },
  ]);
});

function mapAccountExcelRow(row, rowNumber) {
  const fullName = String(row.getCell(1).text || "").trim();
  const email = String(row.getCell(2).text || "").trim();
  const phone = String(row.getCell(3).text || "").trim();
  const password = String(row.getCell(4).text || "").trim();
  if (!fullName && !email && !phone) return null;
  return { fullName, email, phone, password, rowNumber };
}

const exportPdf = asyncHandler(async (req, res) => {
  const meta = accountService.resolveAccountType(req.params.accountType);
  const rows = await userService.exportUserList(req.query, meta.role);
  exportReportPdf(res, `${req.params.accountType}.pdf`, {
    layout: "landscape",
    title: `Danh sách ${meta.title}`,
    subtitle: `${rows.length} tài khoản theo bộ lọc hiện tại`,
    meta: [
      ["Nhóm tài khoản", meta.title],
      ["Tổng số tài khoản", String(rows.length)],
      ["Xuất lúc", formatDateTime(new Date())],
    ],
    sections: [
      {
        title: `Danh sách ${meta.title} (${rows.length})`,
        headers: ["STT", "Họ và tên", "Email", "Số điện thoại", "Trạng thái", "Ngày tạo"],
        aligns: ["left", "left", "left", "left", "left", "right"],
        highlightLastRow: false,
        rows: rows.map((row, index) => [
          String(index + 1),
          row.fullName || "—",
          row.email || "—",
          row.phone || "—",
          row.status === "active" ? "Hoạt động" : "Đã khóa",
          formatDate(row.createdAt) || "—",
        ]),
      },
    ],
  });
});

const bulkAction = asyncHandler(async (req, res) => {
  const accountType = req.params.accountType;
  const returnTo = resolveReturnUrl(req);
  const permissions = (req.access && req.access.permissions) || [];
  const rawAction = String(req.body.action || req.body.viec || "");
  const action = rawAction === "khoa" ? "lock" : rawAction === "mo" ? "unlock" : rawAction === "xoa" ? "delete" : rawAction;
  if ((action === "lock" || action === "unlock") && !permissions.includes("user:lock")) {
    req.flash("error", "Bạn không có quyền khóa tài khoản");
    return res.redirect(returnTo);
  }
  if (action === "delete" && !permissions.includes("user:update")) {
    req.flash("error", "Bạn không có quyền xóa tài khoản");
    return res.redirect(returnTo);
  }
  if (!["lock", "unlock", "delete"].includes(action)) {
    req.flash("error", "Chọn một thao tác");
    return res.redirect(returnTo);
  }
  const ids = []
    .concat(req.body.ids || [])
    .map(String)
    .filter((id) => mongoose.isValidObjectId(id))
    .slice(0, 50);
  let processed = 0;
  const rowErrors = [];
  for (const id of ids) {
    try {
      if (action === "delete") await accountService.deleteAccount(req.user._id, accountType, id);
      else {
        await userService.changeStatus(
          req.user._id,
          id,
          action === "lock" ? "inactive" : "active",
          { ip: req.ip },
        );
      }
      processed += 1;
    } catch (error) {
      rowErrors.push(error.message || "Không xử lý được");
    }
  }
  if (processed) req.flash("success", `Đã xử lý ${processed} tài khoản`);
  if (rowErrors.length) req.flash("error", rowErrors.slice(0, 3).join(". "));
  if (!processed && !rowErrors.length) req.flash("error", "Chưa chọn tài khoản");
  return res.redirect(returnTo);
});

const importExcel = asyncHandler(async (req, res) => {
  const meta = accountService.resolveAccountType(req.params.accountType);
  const returnTo = `/admin/accounts/${req.params.accountType}`;
  const isPreview = String(req.query.preview || req.query.xem) === "1";
  if (!req.file) {
    if (isPreview) return res.status(400).json({ message: "Chọn file Excel .xlsx" });
    req.flash("error", "Chọn file Excel .xlsx");
    return res.redirect(returnTo);
  }
  let parsed;
  try {
    parsed = await readExcelRows(req.file.buffer, mapAccountExcelRow);
  } catch (_) {
    if (isPreview) return res.status(400).json({ message: "Không đọc được file Excel" });
    req.flash("error", "Không đọc được file Excel");
    return res.redirect(returnTo);
  }
  if (!parsed.hasSheet) {
    req.flash("error", "File không có trang tính");
    return res.redirect(returnTo);
  }
  const jobs = parsed.rows;
  if (isPreview) {
    return res.json({
      dong: jobs.map((row) => ({
        so: row.so,
        fullName: row.fullName,
        email: row.email,
        phone: row.phone,
        loi: row.password.length < 8 ? "Mật khẩu tối thiểu 8 ký tự" : "",
      })),
    });
  }
  let createdCount = 0;
  const rowErrors = [];
  for (const row of jobs) {
    if (row.password.length < 8) {
      rowErrors.push(`Dòng ${row.so}: mật khẩu tối thiểu 8 ký tự`);
      continue;
    }
    try {
      await userService.create(req.user._id, { ...row, role: meta.role }, { ip: req.ip });
      createdCount += 1;
    } catch (error) {
      rowErrors.push(`Dòng ${row.so}: ${error.message || "không lưu được"}`);
    }
  }
  if (createdCount) req.flash("success", `Đã thêm ${createdCount} tài khoản từ Excel`);
  if (rowErrors.length) req.flash("error", rowErrors.slice(0, 5).join(". "));
  if (!createdCount && !rowErrors.length) req.flash("error", "File không có dòng dữ liệu");
  return res.redirect(returnTo);
});

module.exports = {
  owners,
  customers,
  detail,
  form,
  createAccount,
  updateAccount,
  resetAccountPassword,
  updateAccountStatus,
  deleteAccount,
  admins,
  createAdmin,
  updateAdmin,
  changeAdminRole,
  toggleAdminStatus,
  resetAdminPassword,
  removeAdmin,
  profile,
  saveProfile,
  changePassword,
  exportExcel,
  downloadExcelTemplate,
  importExcel,
  exportPdf,
  bulkAction,
};
