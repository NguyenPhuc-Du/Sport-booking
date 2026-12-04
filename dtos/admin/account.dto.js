const ACCOUNT_EXCEL_COLUMNS = [
  { header: "Họ tên", key: "fullName", width: 28 },
  { header: "Email", key: "email", width: 32 },
  { header: "Số điện thoại", key: "phone", width: 18 },
  { header: "Mật khẩu", key: "password", width: 18 },
];

function toAccountExportRowDto(row) {
  return {
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    status: row.status === "active" ? "Hoạt động" : "Đã khóa",
  };
}

function toAccountImportRowDto(row, rowNumber) {
  const fullName = String(row.getCell(1).text || "").trim();
  const email = String(row.getCell(2).text || "").trim();
  const phone = String(row.getCell(3).text || "").trim();
  const password = String(row.getCell(4).text || "").trim();
  if (!fullName && !email && !phone) return null;
  return { fullName, email, phone, password, rowNumber };
}

module.exports = {
  ACCOUNT_EXCEL_COLUMNS,
  toAccountExportRowDto,
  toAccountImportRowDto,
};
