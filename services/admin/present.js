/**
 * Định dạng tiền Việt Nam cho bảng quản trị.
 * @param {number|string} value Số tiền.
 * @returns {string} Ví dụ "1.000.000 ₫".
 */
function formatVnd(value) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

/**
 * Hiện tỷ lệ hoa hồng. 0.05 thành "5%". Làm tròn một chữ số thập phân.
 * @param {number} rate Tỷ lệ dạng số thập phân.
 * @returns {string}
 */
function percentLabel(rate) {
  const value = Math.round(Number(rate) * 1000) / 10;
  return `${value}%`;
}

/**
 * Ngày dd/MM/yyyy theo giờ Việt Nam.
 * @param {Date|string} value
 * @returns {string}
 */
function formatNgay(value) {
  if (!value) return "";
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(value));
  return text === "Invalid Date" ? "" : text;
}

/**
 * Ngày và giờ dd/MM/yyyy HH:mm.
 * @param {Date|string} value
 * @returns {{ngay: string, gio: string, day: string}}
 */
function formatNgayGio(value) {
  if (!value) return { ngay: "—", gio: "", day: "—" };
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
  if (text === "Invalid Date") return { ngay: "—", gio: "", day: "—" };
  const [ngay, gio] = text.split(", ");
  return { ngay, gio: gio || "", day: gio ? `${ngay} ${gio}` : ngay };
}

/**
 * yyyy-mm-dd thành dd/MM/yyyy. Dùng cho ô lọc đang lưu dạng ISO.
 * @param {string} iso
 * @returns {string}
 */
function formatNgayIso(iso) {
  const [nam, thang, ngay] = String(iso || "").split("-");
  return ngay && thang && nam ? `${ngay}/${thang}/${nam}` : "";
}

/**
 * Cắt giữa mã dài để bảng không bị giãn. Mã đầy đủ vẫn copy được.
 * @param {string} code
 * @returns {string}
 */
function rutGonMa(code) {
  const chuoi = String(code || "");
  if (chuoi.length <= 14) return chuoi;
  return `${chuoi.slice(0, 6)}…${chuoi.slice(-4)}`;
}

module.exports = { formatVnd, percentLabel, formatNgay, formatNgayGio, formatNgayIso, rutGonMa };
