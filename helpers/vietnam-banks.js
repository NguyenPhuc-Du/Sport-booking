const VIETNAM_BANKS = [
  { code: "VCB", shortName: "Vietcombank", fullName: "Ngân hàng TMCP Ngoại thương Việt Nam", bin: "970436", color: "#065f46" },
  { code: "MB", shortName: "MB Bank", fullName: "Ngân hàng TMCP Quân đội", bin: "970422", color: "#1e3a8a" },
  { code: "TCB", shortName: "Techcombank", fullName: "Ngân hàng TMCP Kỹ thương Việt Nam", bin: "970407", color: "#991b1b" },
  { code: "ACB", shortName: "ACB", fullName: "Ngân hàng TMCP Á Châu", bin: "970416", color: "#1d4ed8" },
  { code: "BIDV", shortName: "BIDV", fullName: "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam", bin: "970418", color: "#0f766e" },
  { code: "CTG", shortName: "VietinBank", fullName: "Ngân hàng TMCP Công thương Việt Nam", bin: "970415", color: "#0369a1" },
  { code: "VBA", shortName: "Agribank", fullName: "Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam", bin: "970405", color: "#881337" },
  { code: "VPB", shortName: "VPBank", fullName: "Ngân hàng TMCP Việt Nam Thịnh Vượng", bin: "970432", color: "#047857" },
  { code: "TPB", shortName: "TPBank", fullName: "Ngân hàng TMCP Tiên Phong", bin: "970423", color: "#5b21b6" },
  { code: "STB", shortName: "Sacombank", fullName: "Ngân hàng TMCP Sài Gòn Thương Tín", bin: "970403", color: "#1e40af" },
  { code: "HDB", shortName: "HDBank", fullName: "Ngân hàng TMCP Phát triển TP. Hồ Chí Minh", bin: "970437", color: "#b91c1c" },
  { code: "VIB", shortName: "VIB", fullName: "Ngân hàng TMCP Quốc tế Việt Nam", bin: "970441", color: "#1e3a8a" },
  { code: "SHB", shortName: "SHB", fullName: "Ngân hàng TMCP Sài Gòn - Hà Nội", bin: "970443", color: "#c2410c" },
  { code: "MSB", shortName: "MSB", fullName: "Ngân hàng TMCP Hàng Hải Việt Nam", bin: "970426", color: "#be123c" },
  { code: "OCB", shortName: "OCB", fullName: "Ngân hàng TMCP Phương Đông", bin: "970448", color: "#15803d" },
  { code: "SEAB", shortName: "SeABank", fullName: "Ngân hàng TMCP Đông Nam Á", bin: "970440", color: "#9f1239" },
  { code: "LPB", shortName: "LPBank", fullName: "Ngân hàng TMCP Lộc Phát Việt Nam", bin: "970449", color: "#78350f" },
  { code: "EIB", shortName: "Eximbank", fullName: "Ngân hàng TMCP Xuất Nhập khẩu Việt Nam", bin: "970431", color: "#075985" },
  { code: "NAB", shortName: "Nam A Bank", fullName: "Ngân hàng TMCP Nam Á", bin: "970428", color: "#0f172a" },
  { code: "BAB", shortName: "Bac A Bank", fullName: "Ngân hàng TMCP Bắc Á", bin: "970409", color: "#1e293b" },
  { code: "VBB", shortName: "VietBank", fullName: "Ngân hàng TMCP Việt Nam Thương Tín", bin: "970433", color: "#0f766e" },
  { code: "VAB", shortName: "VietABank", fullName: "Ngân hàng TMCP Việt Á", bin: "970427", color: "#1e3a8a" },
  { code: "ABB", shortName: "ABBank", fullName: "Ngân hàng TMCP An Bình", bin: "970425", color: "#0e7490" },
  { code: "PVCB", shortName: "PVcomBank", fullName: "Ngân hàng TMCP Đại Chúng Việt Nam", bin: "970412", color: "#b45309" },
  { code: "KLB", shortName: "KienlongBank", fullName: "Ngân hàng TMCP Kiên Long", bin: "970452", color: "#0f766e" },
  { code: "BVB", shortName: "BVBank", fullName: "Ngân hàng TMCP Bản Việt", bin: "970454", color: "#1d4ed8" },
  { code: "SGB", shortName: "Saigonbank", fullName: "Ngân hàng TMCP Sài Gòn Công Thương", bin: "970400", color: "#0369a1" },
  { code: "SHBVN", shortName: "Shinhan Bank", fullName: "Ngân hàng TNHH MTV Shinhan Việt Nam", bin: "970424", color: "#1e40af" },
  { code: "WVN", shortName: "Woori Bank", fullName: "Ngân hàng TNHH MTV Woori Việt Nam", bin: "970457", color: "#0284c7" },
  { code: "HSBC", shortName: "HSBC", fullName: "Ngân hàng TNHH MTV HSBC Việt Nam", bin: "458761", color: "#991b1b" },
];

/**
 * Chuyển chuỗi tiếng Việt có dấu sang IN HOA KHÔNG DẤU, chỉ giữ chữ cái A-Z và khoảng trắng đơn.
 */
function toUpperNoAccent(input) {
  return String(input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "D")
    .toUpperCase()
    .replace(/[^A-Z\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findBank(nameOrCode) {
  const q = String(nameOrCode || "").trim().toLowerCase();
  if (!q) return null;
  return (
    VIETNAM_BANKS.find(
      (b) =>
        b.shortName.toLowerCase() === q ||
        b.code.toLowerCase() === q ||
        `${b.shortName} (${b.code})`.toLowerCase() === q ||
        b.fullName.toLowerCase() === q,
    ) || null
  );
}

/**
 * Kiểm tra và chuẩn hóa thông tin tài khoản ngân hàng của Chủ sân:
 * - Ngân hàng: Phải chọn từ danh sách ngân hàng hợp lệ.
 * - Số tài khoản: Chỉ được chứa chữ số (6 - 25 số).
 * - Tên chủ tài khoản: Tự động chuyển IN HOA KHÔNG DẤU, chỉ chứa A-Z và khoảng trắng.
 */
function validateAndFormatBankAccount(body = {}) {
  const rawBank = String(body.bankName || "").trim();
  const rawNumber = String(body.accountNumber || "").trim();
  const rawName = String(body.accountName || "").trim();
  const rawBranch = String(body.branch || "").trim().slice(0, 120);

  const bank = findBank(rawBank);
  if (!bank) {
    throw new Error("Vui lòng chọn ngân hàng thụ hưởng từ danh sách");
  }

  if (!/^\d+$/.test(rawNumber)) {
    throw new Error("Số tài khoản ngân hàng chỉ được chứa chữ số (0-9)");
  }
  if (rawNumber.length < 6 || rawNumber.length > 25) {
    throw new Error("Số tài khoản ngân hàng phải có độ dài từ 6 đến 25 chữ số");
  }

  // Không cho phép nhập số hoặc ký tự lạ trong tên chủ tài khoản
  const strippedAccent = String(rawName)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "D")
    .trim();
  if (!strippedAccent || /[^a-zA-Z\s]/.test(strippedAccent)) {
    throw new Error(
      "Tên chủ tài khoản chỉ được chứa chữ cái in hoa không dấu và khoảng trắng (VD: NGUYEN VAN A)",
    );
  }

  const accountName = toUpperNoAccent(rawName);
  if (accountName.length < 2 || accountName.length > 80) {
    throw new Error("Tên chủ tài khoản phải từ 2 đến 80 ký tự");
  }

  return {
    bankName: bank.shortName,
    accountNumber: rawNumber,
    accountName,
    branch: rawBranch,
  };
}

module.exports = {
  VIETNAM_BANKS,
  toUpperNoAccent,
  findBank,
  validateAndFormatBankAccount,
};
