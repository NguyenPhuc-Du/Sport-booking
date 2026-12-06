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

function readCellText(cell) {
  if (!cell) return "";
  const val = cell.value;
  if (val == null) return "";
  if (typeof val === "object") {
    if (Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text || "").join("").trim();
    }
    if (val.text != null) return String(val.text).trim();
    if (val.result != null) return String(val.result).trim();
  }
  return String(cell.text != null ? cell.text : val).trim();
}

function normalizeExcelPhone(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const compact = text.replace(/[\s.-]/g, "");
  // Excel mặc định cột General cắt mất số 0 đầu (0912345672 -> 912345672)
  if (/^[1-9]\d{8}$/.test(compact)) return `0${compact}`;
  return compact;
}

function toAccountImportRowDto(row, rowNumber) {
  const fullName = readCellText(row.getCell(1));
  const email = readCellText(row.getCell(2));
  const phone = normalizeExcelPhone(readCellText(row.getCell(3)));
  const password = readCellText(row.getCell(4));
  if (!fullName && !email && !phone && !password) return null;

  // Bỏ qua dòng banner / thời gian kết xuất / dòng tiêu đề cột của file mẫu
  const lowerName = fullName.toLowerCase();
  const lowerEmail = email.toLowerCase();
  if (
    lowerName.startsWith("sportzone") ||
    lowerName.startsWith("thời gian kết xuất") ||
    ((lowerName === "họ tên" || lowerName === "họ và tên" || lowerName === "fullname") &&
      lowerEmail === "email")
  ) {
    return null;
  }

  return { fullName, email, phone, password, rowNumber, so: rowNumber };
}

module.exports = {
  ACCOUNT_EXCEL_COLUMNS,
  toAccountExportRowDto,
  toAccountImportRowDto,
};
