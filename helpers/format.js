const TIME_ZONE = "Asia/Ho_Chi_Minh";
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value) {
  const text = String(value || "").trim();
  return ISO_DATE_RE.test(text) ? text : "";
}

function formatVnd(value) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Math.round(Number(value) || 0));
}

function formatCurrency(value) {
  const s = Math.round(Number(value) || 0).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " ₫";
}

function formatMoney(amount) {
  return `${Math.round(Number(amount) || 0).toLocaleString("vi-VN")}đ`;
}

function percentLabel(rate) {
  const value = Math.round(Number(rate) * 1000) / 10;
  return `${value}%`;
}

function formatIsoDate(iso) {
  const raw = String(iso || "").trim();
  const [year, month, day] = raw.split("-");
  return day && month && year ? `${day}/${month}/${year}` : "";
}

function toVietnamIsoDate(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function parseBoundaryDate(isoDate, isEndOfDay = false) {
  const clean = isValidIsoDate(isoDate);
  if (!clean) return null;
  return new Date(`${clean}T${isEndOfDay ? "23:59:59.999" : "00:00:00.000"}+07:00`);
}

function parseUtcDateInput(value, endOfDay = false) {
  const clean = isValidIsoDate(value);
  if (!clean) return null;
  const [y, m, d] = clean.split("-").map(Number);
  if (endOfDay) return new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
}

function formatDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", { timeZone: TIME_ZONE });
}

function formatDateTimeParts(value) {
  if (!value) return { ngay: "—", gio: "", day: "—" };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { ngay: "—", gio: "", day: "—" };
  const text = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const [ngay, gio] = text.split(", ");
  return { ngay, gio: gio || "", day: gio ? `${ngay} ${gio}` : ngay };
}

function formatShortDateTime(value) {
  if (!value) return "";
  const parts = formatDateTimeParts(value);
  if (parts.ngay === "—") return "";
  return parts.gio ? `${parts.gio} ${parts.ngay}` : parts.ngay;
}

function formatDateTimeLocal(dateObj) {
  if (!dateObj) return "";
  const d = new Date(dateObj);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const map = {};
  parts.forEach((p) => {
    map[p.type] = p.value;
  });
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
}

function formatRelativeTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = formatDateTimeParts(date);
  const seconds = (Date.now() - date.getTime()) / 1000;
  let relativeText = "Vừa xong";
  if (seconds >= 60 && seconds < 3600) relativeText = `${Math.floor(seconds / 60)} phút trước`;
  else if (seconds >= 3600 && seconds < 86400) relativeText = `${Math.floor(seconds / 3600)} giờ trước`;
  else if (seconds >= 86400 && seconds < 86400 * 7) relativeText = `${Math.floor(seconds / 86400)} ngày trước`;
  else if (seconds >= 86400 * 7 && seconds < 86400 * 30) relativeText = `${Math.floor(seconds / 86400 / 7)} tuần trước`;
  else if (seconds >= 86400 * 30 && seconds < 86400 * 365) relativeText = `${Math.floor(seconds / 86400 / 30)} tháng trước`;
  else if (seconds >= 86400 * 365) relativeText = `${Math.floor(seconds / 86400 / 365)} năm trước`;
  return {
    chu: `${parts.gio}, ${parts.ngay}`,
    tuongDoi: relativeText,
  };
}

function shortenCode(code) {
  const str = String(code || "");
  if (str.length <= 14) return str;
  return `${str.slice(0, 6)}…${str.slice(-4)}`;
}

module.exports = {
  TIME_ZONE,
  isValidIsoDate,
  formatVnd,
  formatCurrency,
  formatMoney,
  percentLabel,
  formatIsoDate,
  toVietnamIsoDate,
  parseBoundaryDate,
  parseUtcDateInput,
  formatDate,
  formatDateTime,
  formatDateTimeParts,
  formatShortDateTime,
  formatDateTimeLocal,
  formatRelativeTime,
  shortenCode,
};
