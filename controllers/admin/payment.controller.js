const asyncHandler = require("../../helpers/async-handler");
const payment = require("../../services/admin/payment.service");
const { downloadExcel } = require("../../helpers/excel-export");
const { exportReceiptPdf, formatCurrency } = require("../../helpers/pdf-receipt");

const index = asyncHandler(async (req, res) => {
  const data = await payment.listPayments({
    q: req.query.q,
    from: req.query.from,
    to: req.query.to,
    page: req.query.page,
    pageSize: req.query.pageSize,
    owner: req.query.owner,
    channel: req.query.channel || req.query.hinhThuc,
    minAmount: req.query.minAmount || req.query.soTu,
    maxAmount: req.query.maxAmount || req.query.soDen,
    sort: req.query.sort,
    dir: req.query.dir,
    t1: req.query.t1,
    o1: req.query.o1,
    v1: req.query.v1,
    t2: req.query.t2,
    o2: req.query.o2,
    v2: req.query.v2,
    l2: req.query.l2,
    refresh: req.query.refresh,
  });
  let selectedId = String(req.query.selected || req.query.selectedId || req.query.chon || "");
  if (!selectedId && data.items && data.items.length) {
    selectedId = String(data.items[0].id);
  }
  const detail = selectedId ? await payment.getPaymentById(selectedId) : null;
  res.render("admin/pages/platform/payments", {
    pageTitle: "Giao dịch thanh toán",
    detail,
    selectedId: detail ? String(detail.id) : selectedId,
    ...data,
  });
});

const exportExcel = asyncHandler(async (req, res) => {
  const rows = await payment.exportPaymentList(req.query);
  await downloadExcel(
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

const exportPdf = asyncHandler(async (req, res) => {
  const tx = await payment.getPaymentById(req.params.id);
  if (!tx) {
    return res.status(404).type("text/plain").send("Không tìm thấy giao dịch");
  }
  exportReceiptPdf(res, `${tx.code}.pdf`, {
    title: "Biên lai giao dịch",
    subtitle: `Mã chứng từ: ${tx.code}  ·  ${tx.when}`,
    info: [
      ["Mã giao dịch", tx.code],
      ["Mã đơn đặt sân", tx.booking],
      ["Hình thức thu", tx.channel === "platform" ? "Thanh toán qua nền tảng (VNPay)" : "Thu tiền mặt tại sân"],
      ["Thời gian ghi nhận", tx.when],
      ["Chủ sân thụ hưởng", tx.account],
      ["Người thanh toán", tx.payer],
      ["Email", tx.email],
      ["Số điện thoại", tx.phone],
      ["Nội dung", tx.note],
    ],
    subtotals: [["Giá trị giao dịch", formatCurrency(tx.amountNumber || 0)]],
    totalLabel: "Tổng đã thu",
    total: formatCurrency(tx.amountNumber || 0),
  });
});

module.exports = { index, exportExcel, exportPdf };
