const { formatIsoDate: labelDate, formatMoney } = require("../../helpers/format");

function toBookingCustomerDto(booking) {
  const user = booking.userId && typeof booking.userId === "object" ? booking.userId : {};
  const raw = booking.guestPhone || user.phone || "";
  const digits = String(raw).replace(/\D/g, "");
  return {
    name: booking.guestName || user.fullName || "",
    phone:
      digits.length === 10
        ? `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`
        : String(raw),
  };
}

function toBookingRowDto(booking, lines, statusLabels) {
  const customer = toBookingCustomerDto(booking);
  const multi = lines.length > 1;
  const time = multi
    ? lines.map((line) => `${line.courtName || "Sân"}: ${line.timeStart} - ${line.timeEnd}`).join(" · ")
    : `${booking.timeStart} - ${booking.timeEnd}`;
  const date = multi
    ? [...new Set(lines.map((line) => labelDate(line.date)))].join(" · ")
    : labelDate(booking.date);
  const court = multi
    ? lines.map((line) => line.courtName).filter(Boolean).join(" · ")
    : booking.courtName || "";
  const venue = multi
    ? [...new Set(lines.map((line) => line.facilityName).filter(Boolean))].join(" · ")
    : booking.facilityName || "";
  const courtPrice = Number(booking.courtPrice || 0);
  const drinkTotal = Number(booking.drinkTotal || 0);
  const discount = Number(booking.discount || 0);
  const subtotal = courtPrice + drinkTotal;
  return {
    code: booking.code,
    billCode: booking.billCode || booking.code,
    name: customer.name,
    phone: customer.phone,
    venue,
    court,
    date,
    time,
    timeLabel: `${time} (${date})`,
    itemCount: lines.length,
    courtPrice: formatMoney(courtPrice),
    drinkTotal: drinkTotal ? formatMoney(drinkTotal) : "",
    discount: formatMoney(discount),
    subtotal: formatMoney(subtotal),
    voucherCode: booking.voucherCode || "",
    amount: formatMoney(booking.amount),
    amountNumber: Number(booking.amount) || 0,
    status: booking.status,
    statusLabel: statusLabels[booking.status] || booking.status,
  };
}

const BOOKING_EXPORT_COLUMNS = [
  { header: "Mã bill", key: "billCode", width: 22 },
  { header: "Mã sân", key: "code", width: 22 },
  { header: "Ngày", key: "date", width: 14 },
  { header: "Giờ", key: "time", width: 16 },
  { header: "Khách", key: "name", width: 24 },
  { header: "Số điện thoại", key: "phone", width: 16 },
  { header: "Sân", key: "court", width: 18 },
  { header: "Cơ sở", key: "venue", width: 24 },
  { header: "Trạng thái", key: "statusLabel", width: 16 },
  { header: "Tổng tiền", key: "amountNumber", width: 14 },
];

module.exports = {
  toBookingCustomerDto,
  toBookingRowDto,
  BOOKING_EXPORT_COLUMNS,
};
