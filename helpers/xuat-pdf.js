const path = require("path");
const PDFDocument = require("pdfkit");

const FONT = path.join(__dirname, "../public/fonts/NotoSans-Regular.ttf");
const XANH_DAM = "#064e3b";
const XANH = "#047857";
const XANH_NHAT = "#10b981";
const XANH_NEN = "#ecfdf5";
const VIEN_XANH = "#a7f3d0";
const MUC = "#0f172a";
const PHU = "#64748b";
const KEO = "#e2e8f0";
const NEN = "#f8fafc";

// Xuất chứng từ / biên lai PDF định dạng A5 chuyên nghiệp
function xuatPhieu(res, tenFile, phieu) {
  const doc = new PDFDocument({ size: "A5", margin: 26 });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${tenFile}"`);
  doc.pipe(res);
  doc.font(FONT);

  const trai = doc.page.margins.left;
  const rong = doc.page.width - trai - doc.page.margins.right;

  veDau(doc, trai, rong, phieu.tieuDe, phieu.phuDe);
  doc.y = 104;
  veThongTin(doc, trai, rong, phieu.thongTin || []);
  if (Array.isArray(phieu.mon) && phieu.mon.length) {
    veMon(doc, trai, rong, phieu.tieuDeMon || "Chi tiết hạng mục", phieu.mon);
  }
  veTien(doc, trai, rong, phieu.phanTien || [], phieu.tongNhan, phieu.tong);
  veChan(doc, trai, rong);
  doc.end();
}

function veDau(doc, trai, rong, tieuDe, phuDe) {
  doc.rect(0, 0, doc.page.width, 86).fill(XANH_DAM);
  doc.rect(0, 86, doc.page.width, 4).fill(XANH_NHAT);

  doc.fillColor("#a7f3d0").fontSize(8.5).text("SPORTZONE  ·  HỆ THỐNG ĐẶT SÂN & ĐỐI SOÁT", trai, 18, {
    width: rong,
    align: "center",
    characterSpacing: 1.2,
  });
  doc.fillColor("#ffffff").fontSize(17).text(String(tieuDe || "Chứng từ giao dịch").toUpperCase(), trai, 34, {
    width: rong,
    align: "center",
  });
  const sub = phuDe || `Ngày in: ${gio(new Date())}`;
  doc.fillColor("#cbd5e1").fontSize(8.5).text(sub, trai, 60, {
    width: rong,
    align: "center",
  });
}

function veThongTin(doc, trai, rong, pairs) {
  if (!pairs.length) return;
  const startY = doc.y;
  let totalH = 12;
  const rows = pairs.map((pair) => {
    const nhan = String(pair[0] || "");
    const giaTri = String(pair[1] || "—");
    const cao = Math.max(
      14,
      doc.fontSize(9.5).heightOfString(nhan, { width: 105 }),
      doc.fontSize(9.5).heightOfString(giaTri, { width: rong - 125 }),
    );
    totalH += cao + 9;
    return { nhan, giaTri, cao };
  });

  doc.roundedRect(trai, startY, rong, totalH, 8).fillAndStroke(NEN, KEO);

  let curY = startY + 8;
  rows.forEach((r, idx) => {
    doc.fillColor(PHU).fontSize(9.5).text(r.nhan, trai + 12, curY, { width: 105 });
    doc.fillColor(MUC).fontSize(9.5).text(r.giaTri, trai + 120, curY, {
      width: rong - 132,
      align: "right",
    });
    curY += r.cao + 9;
    if (idx < rows.length - 1) {
      doc
        .moveTo(trai + 12, curY - 4.5)
        .lineTo(trai + rong - 12, curY - 4.5)
        .lineWidth(0.5)
        .strokeColor(KEO)
        .stroke();
    }
  });
  doc.y = startY + totalH + 10;
}

function veMon(doc, trai, rong, tieuDe, mon) {
  doc.fillColor(XANH).fontSize(10.5).text(String(tieuDe).toUpperCase(), trai, doc.y, {
    width: rong,
  });
  doc.y += 4;

  const cotSl = 36;
  const cotTien = 92;
  const cotTen = rong - cotSl - cotTien;
  const dong = mon.length ? mon : [{ ten: "Không có hạng mục" }];

  const yDau = doc.y;
  doc.roundedRect(trai, yDau, rong, 20, 4).fill(XANH_NEN);
  doc.fillColor(XANH_DAM).fontSize(8.5);
  doc.text("HẠNG MỤC", trai + 8, yDau + 5, { width: cotTen - 10, lineBreak: false });
  doc.text("SL", trai + cotTen, yDau + 5, { width: cotSl, align: "center", lineBreak: false });
  doc.text("THÀNH TIỀN", trai + cotTen + cotSl, yDau + 5, {
    width: cotTien - 8,
    align: "right",
    lineBreak: false,
  });
  doc.y = yDau + 20;

  doc.fontSize(9.5);
  dong.forEach((line, index) => {
    const ten = typeof line === "string" ? line : line.ten || "—";
    const sl = typeof line === "string" ? "" : String(line.sl ?? "");
    const tienDong = typeof line === "string" ? "" : line.tien || "";
    const cao = Math.max(20, doc.heightOfString(ten, { width: cotTen - 14 }) + 8);
    const y = doc.y;
    if (index % 2 === 1) doc.rect(trai, y, rong, cao).fill(NEN);
    doc.fillColor(MUC).text(ten, trai + 8, y + 4, { width: cotTen - 14 });
    doc.fillColor(PHU).text(sl, trai + cotTen, y + 4, { width: cotSl, align: "center" });
    doc.fillColor(MUC).text(tienDong, trai + cotTen + cotSl, y + 4, {
      width: cotTien - 8,
      align: "right",
    });
    doc.y = y + cao;
  });
  doc.moveTo(trai, doc.y).lineTo(trai + rong, doc.y).lineWidth(0.7).strokeColor(KEO).stroke();
  doc.y += 8;
}

function veTien(doc, trai, rong, phan, tongNhan, tong) {
  const hop = Math.min(230, rong);
  const x = trai + rong - hop;
  doc.y += 4;
  doc.fontSize(9.5);
  phan.forEach((pair) => {
    const y = doc.y;
    doc.fillColor(PHU).text(String(pair[0]), x, y, { width: 95 });
    doc.fillColor(MUC).text(String(pair[1] || "—"), x + 95, y, {
      width: hop - 95,
      align: "right",
    });
    doc.y = y + 16;
  });
  const y = doc.y + 4;
  doc.roundedRect(x, y, hop, 32, 7).fillAndStroke(XANH_NEN, VIEN_XANH);
  doc.fillColor(XANH_DAM).fontSize(10);
  doc.text(tongNhan || "Tổng thanh toán", x + 12, y + 10, { width: 95 });
  doc.fillColor(XANH).fontSize(12.5).text(String(tong || "—"), x + 105, y + 8, {
    width: hop - 117,
    align: "right",
  });
  doc.y = y + 40;
  doc.fillColor(MUC);
}

function veChan(doc, trai, rong) {
  const y = doc.page.height - doc.page.margins.bottom - 24;
  if (doc.y > y) return;
  doc
    .moveTo(trai, y - 6)
    .lineTo(trai + rong, y - 6)
    .lineWidth(0.5)
    .strokeColor(KEO)
    .stroke();
  doc
    .fillColor(PHU)
    .fontSize(8)
    .text("Chứng từ điện tử trích xuất từ hệ thống SportZone  ·  Hotline hỗ trợ: 1900 6868", trai, y, {
      width: rong,
      align: "center",
      lineBreak: false,
    });
}

function tien(n) {
  const s = Math.round(Number(n) || 0).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " ₫";
}

function gio(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

module.exports = { xuatPhieu, tien, gio };
