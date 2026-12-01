const systemConfig = require("../../config/system");
const bookingService = require("../../services/owner/booking.service");
const { downloadExcel } = require("../../helpers/excel-export");
const { exportReceiptPdf, formatCurrency } = require("../../helpers/pdf-receipt");
const { isValidIsoDate, formatIsoDate: vnDate } = require("../../helpers/format");

const base = `${systemConfig.prefixOwner}/bookings`;

function timelineUrl(date) {
  return date ? `${base}?date=${date}` : base;
}

function formDate(body) {
  return isValidIsoDate(body.date);
}

module.exports.index = async (req, res) => {
  const picked = bookingService.resolveDate(req.query.date);
  if (req.query.date && req.query.date !== picked.date) return res.redirect(timelineUrl(picked.date));

  const ownerId = res.locals.user.id;
  const [timeline, priceRules, vouchers] = await Promise.all([
    bookingService.getTimelineRows(ownerId, picked.date),
    bookingService.listCourtPrices(ownerId, picked.date),
    bookingService.listWalkInVouchers(ownerId),
  ]);

  res.render("owner/pages/bookings/index", {
    pageTitle: "Lịch đặt & Timeline",
    activeMenu: "bookings",
    hours: bookingService.HOURS,
    dateLabel: vnDate(picked.date),
    dateValue: picked.date,
    dateMin: picked.dateMin,
    dateMax: picked.dateMax,
    dateMaxLabel: vnDate(picked.dateMax),
    rows: timeline.rows,
    thongKe: timeline.thongKe,
    priceRules,
    vouchers,
    walkIn: bookingService.walkInLimits(picked.date),
  });
};

module.exports.create = async (req, res) => {
  try {
    const created = await bookingService.createWalkIn(res.locals.user.id, req.walkIn);
    const bookings = Array.isArray(created) ? created : [created];
    const saved = bookings.reduce((sum, booking) => sum + (Number(booking && booking.discount) || 0), 0);
    const count = bookings.length;
    const discountText = saved ? `, đã giảm ${saved.toLocaleString("vi-VN")}đ` : "";
    req.flash(
      "success",
      count > 1
        ? `Đã tạo 1 bill gồm ${count} sân${discountText}`
        : `Đặt sân tại quầy thành công${discountText}`,
    );
  } catch (error) {
    req.flash("error", error.message || "Đặt sân thất bại");
  }
  res.redirect(timelineUrl(formDate(req.body)));
};

module.exports.list = async (req, res) => {
  const data = await bookingService.listAllBookings(res.locals.user.id, req.query);
  res.render("owner/pages/bookings/list", {
    pageTitle: "Danh sách đặt sân",
    activeMenu: "booking-list",
    ...data,
  });
};

module.exports.exportList = async (req, res) => {
  const rows = await bookingService.listBookingsForExport(res.locals.user.id, req.query);
  await downloadExcel(res, "dat-san.xlsx", [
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
  ], rows);
};

module.exports.bookingPdf = async (req, res) => {
  const rows = await bookingService.findBill(res.locals.user.id, req.params.code);
  if (!rows.length) return res.status(404).type("text/plain").send("Không thấy đơn đặt sân");

  const head = rows[0];
  const customerName = head.customerName || head.guestName || "";
  const customerPhone = head.customerPhone || head.guestPhone || "";
  const mergedItems =
    rows.length === 1 && Array.isArray(head.items) && head.items.length > 1
      ? head.items
      : null;

  if (rows.length === 1 && !mergedItems) {
    const booking = head;
    const drinks = booking.drinks || [];
    const subtotals = [["Tiền sân", formatCurrency(booking.courtPrice)]];
    if (Number(booking.discount) > 0) subtotals.push(["Giảm giá", "− " + formatCurrency(booking.discount)]);
    if (drinks.length) subtotals.push(["Tiền nước", formatCurrency(booking.drinkTotal)]);
    exportReceiptPdf(res, `${booking.code}.pdf`, {
      title: "Phiếu đặt sân",
      info: [
        ["Mã đơn", booking.code],
        ["Khách", customerName],
        ["Số điện thoại", customerPhone],
        ["Cơ sở", booking.facilityName],
        ["Sân", booking.courtName],
        ["Ngày", vnDate(booking.date) || booking.date],
        ["Giờ", `${booking.timeStart} - ${booking.timeEnd}`],
        ["Trạng thái", bookingService.STATUS_LABEL[booking.status] || booking.statusLabel || booking.status],
      ],
      itemsTitle: drinks.length ? "Đồ uống" : undefined,
      items: drinks.length ? drinks.map((line) => ({
        name: line.name,
        qty: line.qty,
        amount: formatCurrency((Number(line.price) || 0) * (Number(line.qty) || 0)),
      })) : undefined,
      subtotals,
      totalLabel: "Tổng tiền",
      total: formatCurrency(booking.amount),
    });
    return;
  }

  const courtLines = mergedItems
    ? mergedItems.map((item) => ({
        name: `${item.facilityName || head.facilityName || ""} — ${item.courtName || ""} (${item.timeStart || ""} - ${item.timeEnd || ""})`.trim(),
        qty: 1,
        amount: formatCurrency(item.courtPrice || 0),
      }))
    : rows.map((row) => ({
        name: `${row.facilityName} — ${row.courtName} (${row.timeStart} - ${row.timeEnd})`,
        qty: 1,
        amount: formatCurrency(row.courtPrice),
      }));
  const courtPrice = mergedItems
    ? Number(head.courtPrice || 0)
    : rows.reduce((sum, row) => sum + (Number(row.courtPrice) || 0), 0);
  const discount = mergedItems
    ? Number(head.discount || 0)
    : rows.reduce((sum, row) => sum + (Number(row.discount) || 0), 0);
  const amount = mergedItems
    ? Number(head.amount || 0)
    : rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const venues = [
    ...new Set(
      (mergedItems || rows)
        .map((row) => row.facilityName || head.facilityName)
        .filter(Boolean),
    ),
  ].join(", ");
  const subtotals = [["Tiền sân", formatCurrency(courtPrice)]];
  if (discount > 0) subtotals.push(["Giảm giá", "− " + formatCurrency(discount)]);
  if (mergedItems && Number(head.drinkTotal) > 0) {
    subtotals.push(["Tiền nước", formatCurrency(head.drinkTotal)]);
  }
  exportReceiptPdf(res, `${head.billCode || head.code}.pdf`, {
    title: "Phiếu đặt sân",
    info: [
      ["Mã bill", head.billCode || head.code],
      ["Khách", customerName],
      ["Số điện thoại", customerPhone],
      ["Cơ sở", venues],
      ["Ngày", vnDate(head.date) || head.date],
      ["Số sân", String(courtLines.length)],
    ],
    itemsTitle: "Các sân trong bill",
    items: courtLines,
    subtotals,
    totalLabel: "Tổng bill",
    total: formatCurrency(amount),
  });
};

module.exports.checkIn = async (req, res) => {
  try {
    const result = await bookingService.checkIn(res.locals.user.id, String(req.body.code || "").trim());
    if (!result || !result.matchedCount) {
      req.flash("error", "Không check-in được đơn này");
    } else {
      req.flash("success", "Đã xác nhận Check-in cho khách vào sân");
    }
  } catch (error) {
    req.flash("error", error.message || "Check-in thất bại");
  }
  res.redirect(timelineUrl(formDate(req.body)));
};

module.exports.cancel = async (req, res) => {
  try {
    const result = await bookingService.cancel(res.locals.user.id, String(req.body.code || "").trim());
    if (result && result.matchedCount) {
      req.flash("success", "Đã hủy đơn đặt sân và gửi email thông báo cho khách hàng");
    } else {
      req.flash("error", "Không thể hủy đơn đặt sân này");
    }
  } catch (error) {
    req.flash("error", error.message || "Hủy đơn thất bại");
  }
  res.redirect(timelineUrl(formDate(req.body)));
};
