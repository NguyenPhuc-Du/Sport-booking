const { formatIsoDate: labelDate, formatMoney } = require("../../helpers/format");

function bookingLinesForDate(booking, date) {
  if (Array.isArray(booking.items) && booking.items.length) {
    return booking.items
      .filter((item) => !date || item.date === date)
      .map((item) => ({
        courtId: item.courtId,
        courtName: item.courtName || booking.courtName || "",
        facilityName: item.facilityName || booking.facilityName || "",
        timeStart: item.timeStart,
        timeEnd: item.timeEnd,
        date: item.date || booking.date,
      }));
  }
  if (date && booking.date !== date) return [];
  return [
    {
      courtId: booking.courtId,
      courtName: booking.courtName || "",
      facilityName: booking.facilityName || "",
      timeStart: booking.timeStart,
      timeEnd: booking.timeEnd,
      date: booking.date,
    },
  ];
}

function toBookingCustomerDto(booking) {
  const user =
    booking.userId && typeof booking.userId === "object" ? booking.userId : {};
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
  const resolvedLines = lines || bookingLinesForDate(booking);
  const customer = toBookingCustomerDto(booking);
  const multi = resolvedLines.length > 1;
  const time = multi
    ? resolvedLines
        .map((line) => `${line.courtName || "Sân"}: ${line.timeStart} - ${line.timeEnd}`)
        .join(" · ")
    : `${booking.timeStart} - ${booking.timeEnd}`;
  const date = multi
    ? [...new Set(resolvedLines.map((line) => labelDate(line.date)))].join(" · ")
    : labelDate(booking.date);
  const court = multi
    ? resolvedLines.map((line) => line.courtName).filter(Boolean).join(" · ")
    : booking.courtName || "";
  const venue = multi
    ? [...new Set(resolvedLines.map((line) => line.facilityName).filter(Boolean))].join(" · ")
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
    itemCount: resolvedLines.length,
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

function sortBySlot(a, b) {
  return (
    String(a.date || "").localeCompare(String(b.date || "")) ||
    String(a.timeStart || "").localeCompare(String(b.timeStart || "")) ||
    String(a.courtName || "").localeCompare(String(b.courtName || ""), "vi")
  );
}

function toBookingBillDto(rows, statusLabels) {
  const headDoc = rows[0];
  const head = toBookingRowDto(headDoc, bookingLinesForDate(headDoc), statusLabels);
  const mergedItems =
    rows.length === 1 && Array.isArray(headDoc.items) && headDoc.items.length > 1
      ? headDoc.items
      : null;

  const lines = mergedItems
    ? mergedItems
        .slice()
        .sort(sortBySlot)
        .map((item) => ({
          code: headDoc.code,
          court: item.courtName || "",
          venue: item.facilityName || "",
          date: labelDate(item.date || headDoc.date),
          time: `${item.timeStart || ""} - ${item.timeEnd || ""}`.trim(),
          courtPrice: formatMoney(item.courtPrice || 0),
          status: headDoc.status,
          statusLabel: statusLabels[headDoc.status] || headDoc.status,
        }))
    : rows
        .slice()
        .sort(sortBySlot)
        .map((row) => {
          const item = toBookingRowDto(row, bookingLinesForDate(row), statusLabels);
          return {
            code: item.code,
            court: item.court,
            venue: item.venue,
            date: item.date,
            time: item.time,
            courtPrice: item.courtPrice,
            status: item.status,
            statusLabel: item.statusLabel,
          };
        });

  const courtPrice = rows.reduce((sum, row) => sum + (Number(row.courtPrice) || 0), 0);
  const drinkTotal = rows.reduce((sum, row) => sum + (Number(row.drinkTotal) || 0), 0);
  const discount = rows.reduce((sum, row) => sum + (Number(row.discount) || 0), 0);
  const amount = rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const venues = [...new Set(lines.map((line) => line.venue).filter(Boolean))];
  const statuses = [...new Set(lines.map((line) => line.status))];
  const status = statuses.length === 1 ? statuses[0] : "mixed";
  const dates = [...new Set(lines.map((line) => line.date))];
  const voucher = rows.map((row) => row.voucherCode).find(Boolean) || "";

  return {
    code: rows.find((row) => row.billCode)?.billCode || head.code,
    pdfCode: head.code,
    name: head.name,
    phone: head.phone,
    venue: venues.join(", "),
    court: lines.length > 1 ? `${lines.length} sân` : head.court,
    date: dates.length === 1 ? dates[0] : `${dates[0]} – ${dates[dates.length - 1]}`,
    time: lines.length > 1 ? `${lines.length} khung giờ` : head.time,
    lines,
    lineCount: lines.length,
    courtPrice: formatMoney(courtPrice),
    drinkTotal: drinkTotal ? formatMoney(drinkTotal) : "",
    discount: formatMoney(discount),
    voucherCode: voucher,
    amount: formatMoney(amount),
    amountNumber: amount,
    status,
    statusLabel:
      status === "mixed" ? "Nhiều trạng thái" : statusLabels[status] || status,
    sortAt: Math.max(...rows.map((row) => new Date(row.createdAt || 0).getTime())),
    sortDate: rows.map((row) => row.date || "").sort().pop() || "",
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
  bookingLinesForDate,
  toBookingCustomerDto,
  toBookingRowDto,
  toBookingBillDto,
  toBill: toBookingBillDto,
  BOOKING_EXPORT_COLUMNS,
};
