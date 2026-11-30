const ROLE_LABELS = {
  OWNER: "Chủ sân",
  USER: "Khách hàng",
  ADMIN: "Quản trị",
  SUPER_ADMIN: "Super Admin",
  ACCOUNT_ADMIN: "Quản trị tài khoản",
  COMMISSION_ADMIN: "Quản trị hoa hồng",
};

const STATUS_LABELS = {
  active: "Hoạt động",
  inactive: "Đã khóa",
};

function getRoleLabel(code) {
  return ROLE_LABELS[code] || "Khác";
}

function getStatusLabel(code) {
  return STATUS_LABELS[code] || "Không rõ";
}

module.exports = {
  ROLE_LABELS,
  STATUS_LABELS,
  getRoleLabel,
  getStatusLabel,
};
