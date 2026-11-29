const boBatLoi = require("../../helpers/boBatLoi");
const payment = require("../../services/admin/payment.service");
const { taiExcel } = require("../../helpers/xuat-excel");
const { xuatPhieu, tien } = require("../../helpers/xuat-pdf");

const index = boBatLoi(async (req, res) => {
  const [data, phu] = await Promise.all([
    payment.danhSach({
      q: req.query.q,
      from: req.query.from,
      to: req.query.to,
      page: req.query.page,
      pageSize: req.query.pageSize,
      owner: req.query.owner,
      hinhThuc: req.query.hinhThuc,
      soTu: req.query.soTu,
      soDen: req.query.soDen,
      sort: req.query.sort,
      dir: req.query.dir,
      t1: req.query.t1,
      o1: req.query.o1,
      v1: req.query.v1,
      t2: req.query.t2,
      o2: req.query.o2,
      v2: req.query.v2,
      l2: req.query.l2,
    }),
    payment.mot(req.query.chon),
  ]);
  res.render("admin/pages/platform/payments", {
    pageTitle: "Giao dịch thanh toán",
    phu,
    chon: String(req.query.chon || ""),
    ...data,
  });
});

const exportExcel = boBatLoi(async (req, res) => {
  const rows = await payment.xuatDanhSach(req.query);
  await taiExcel(
    res,
    "giao-dich-thanh-toan.xlsx",
    [
      { header: "Mã giao dịch", key: "code", width: 22 },
      { header: "Mã đơn đặt sân", key: "bookingCode", width: 20 },
      { header: "Thời gian", key: "time", width: 20 },
      { header: "Chủ sân", key: "ownerName", width: 24 },
      { header: "Người thanh toán", key: "customerName", width: 24 },
      { header: "Số điện thoại", key: "phone", width: 16 },
      { header: "Hình thức", key: "method", width: 16 },
      { header: "Số tiền", key: "amount", width: 18 },
      { header: "Ghi chú", key: "note", width: 32 },
    ],
    rows,
    { title: "SPORTZONE — BÁO CÁO GIAO DỊCH THANH TOÁN TOÀN SÀN" },
  );
});

const exportPdf = boBatLoi(async (req, res) => {
  const tx = await payment.mot(req.params.id);
  if (!tx) {
    return res.status(404).type("text/plain").send("Không tìm thấy giao dịch");
  }
  xuatPhieu(res, `${tx.code}.pdf`, {
    tieuDe: "Biên lai giao dịch",
    phuDe: `Mã chứng từ: ${tx.code}  ·  ${tx.when}`,
    thongTin: [
      ["Mã giao dịch", tx.code],
      ["Mã đơn đặt sân", tx.booking],
      ["Hình thức thu", tx.hinhNhan === "Nền tảng" ? "Thanh toán qua nền tảng (VNPay)" : "Thu tiền mặt tại sân"],
      ["Thời gian ghi nhận", tx.when],
      ["Chủ sân thụ hưởng", tx.account],
      ["Người thanh toán", tx.nguoi],
      ["Email", tx.email],
      ["Số điện thoại", tx.phone],
      ["Nội dung", tx.note],
    ],
    phanTien: [["Giá trị giao dịch", tien(tx.amountNumber || 0)]],
    tongNhan: "Tổng đã thu",
    tong: tien(tx.amountNumber || 0),
  });
});

module.exports = { index, exportExcel, exportPdf };
