const systemConfig = require("../../config/system");
const bookingService = require("../../services/owner/booking.service");
const { taiExcel } = require("../../helpers/xuat-excel");
const { xuatPhieu, tien } = require("../../helpers/xuat-pdf");

const base = `${systemConfig.prefixOwner}/bookings`;

function timelineUrl(date) {
  return date ? `${base}?date=${date}` : base;
}

function formDate(body) {
  const date = String(body.date || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function vnDate(iso) {
  const [year, month, day] = String(iso || "").split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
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
    const booking = await bookingService.createWalkIn(res.locals.user.id, req.body);
    const saved = Number(booking && booking.discount) || 0;
    req.flash("success", saved
      ? `Đặt sân tại quầy thành công, đã giảm ${saved.toLocaleString("vi-VN")}đ`
      : "Đặt sân tại quầy thành công");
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
  await taiExcel(res, "dat-san.xlsx", [
    { header: "Mã đơn", key: "code", width: 22 },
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
  const booking = await bookingService.findOwnedByCode(res.locals.user.id, req.params.code);
  if (!booking) return res.status(404).type("text/plain").send("Không thấy đơn đặt sân");

  const drinks = booking.drinks || [];
  const phanTien = [["Tiền sân", tien(booking.courtPrice)]];
  if (Number(booking.discount) > 0) phanTien.push(["Giảm giá", "− " + tien(booking.discount)]);
  if (drinks.length) phanTien.push(["Tiền nước", tien(booking.drinkTotal)]);

  xuatPhieu(res, `${booking.code}.pdf`, {
    tieuDe: "Phiếu đặt sân",
    thongTin: [
      ["Mã đơn", booking.code],
      ["Khách", booking.customerName],
      ["Số điện thoại", booking.customerPhone],
      ["Cơ sở", booking.facilityName],
      ["Sân", booking.courtName],
      ["Ngày", vnDate(booking.date) || booking.date],
      ["Giờ", `${booking.timeStart} - ${booking.timeEnd}`],
      ["Trạng thái", bookingService.STATUS_LABEL[booking.status] || booking.statusLabel || booking.status],
    ],
    tieuDeMon: drinks.length ? "Đồ uống" : undefined,
    mon: drinks.length ? drinks.map((line) => ({
      ten: line.name,
      sl: line.qty,
      tien: tien((Number(line.price) || 0) * (Number(line.qty) || 0)),
    })) : undefined,
    phanTien,
    tongNhan: "Tổng tiền",
    tong: tien(booking.amount),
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
