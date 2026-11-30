const path = require("path");
const PDFDocument = require("pdfkit");
const { formatCurrency, formatDateTime } = require("./format");

const FONT = path.join(__dirname, "../public/fonts/NotoSans-Regular.ttf");
const DARK_GREEN = "#064e3b";
const GREEN = "#047857";
const TEAL = "#0F766E";
const LIGHT_GREEN = "#10b981";
const SOFT_GREEN = "#ecfdf5";
const BORDER_GREEN = "#a7f3d0";
const INK = "#0f172a";
const MUTED = "#64748b";
const LINE = "#e2e8f0";
const BG_SOFT = "#f8fafc";

function exportReceiptPdf(res, fileName, receipt) {
  const doc = new PDFDocument({ size: "A5", margin: 26 });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
  doc.pipe(res);
  doc.font(FONT);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  drawHeader(doc, left, width, receipt.title || receipt.tieuDe, receipt.subtitle || receipt.phuDe);
  doc.y = 104;
  drawInfoPairs(doc, left, width, receipt.info || receipt.thongTin || []);
  const items = receipt.items || receipt.mon || [];
  if (Array.isArray(items) && items.length) {
    drawLineItems(doc, left, width, receipt.itemsTitle || receipt.tieuDeMon || "Chi tiết hạng mục", items);
  }
  drawTotals(
    doc,
    left,
    width,
    receipt.subtotals || receipt.phanTien || [],
    receipt.totalLabel || receipt.tongNhan,
    receipt.total || receipt.tong,
  );
  drawFooter(doc, left, width);
  doc.end();
}

function drawHeader(doc, left, width, title, subtitle) {
  doc.rect(0, 0, doc.page.width, 86).fill(DARK_GREEN);
  doc.rect(0, 86, doc.page.width, 4).fill(LIGHT_GREEN);

  doc.fillColor("#a7f3d0").fontSize(8.5).text("SPORTZONE  ·  HỆ THỐNG ĐẶT SÂN & ĐỐI SOÁT", left, 18, {
    width,
    align: "center",
    characterSpacing: 1.2,
  });
  doc.fillColor("#ffffff").fontSize(17).text(String(title || "Chứng từ giao dịch").toUpperCase(), left, 34, {
    width,
    align: "center",
  });
  const sub = subtitle || `Ngày in: ${formatDateTime(new Date())}`;
  doc.fillColor("#cbd5e1").fontSize(8.5).text(sub, left, 60, {
    width,
    align: "center",
  });
}

function drawInfoPairs(doc, left, width, pairs) {
  if (!pairs.length) return;
  const startY = doc.y;
  let totalH = 12;
  const rows = pairs.map((pair) => {
    const label = String(pair[0] || "");
    const value = String(pair[1] || "—");
    const height = Math.max(
      14,
      doc.fontSize(9.5).heightOfString(label, { width: 105 }),
      doc.fontSize(9.5).heightOfString(value, { width: width - 125 }),
    );
    totalH += height + 9;
    return { label, value, height };
  });

  doc.roundedRect(left, startY, width, totalH, 8).fillAndStroke(BG_SOFT, LINE);

  let curY = startY + 8;
  rows.forEach((r, idx) => {
    doc.fillColor(MUTED).fontSize(9.5).text(r.label, left + 12, curY, { width: 105 });
    doc.fillColor(INK).fontSize(9.5).text(r.value, left + 120, curY, {
      width: width - 132,
      align: "right",
    });
    curY += r.height + 9;
    if (idx < rows.length - 1) {
      doc
        .moveTo(left + 12, curY - 4.5)
        .lineTo(left + width - 12, curY - 4.5)
        .lineWidth(0.5)
        .strokeColor(LINE)
        .stroke();
    }
  });
  doc.y = startY + totalH + 10;
}

function drawLineItems(doc, left, width, title, items) {
  doc.fillColor(GREEN).fontSize(10.5).text(String(title).toUpperCase(), left, doc.y, {
    width,
  });
  doc.y += 4;

  const qtyCol = 36;
  const priceCol = 92;
  const nameCol = width - qtyCol - priceCol;
  const rows = items.length ? items : [{ name: "Không có hạng mục" }];

  const topY = doc.y;
  doc.roundedRect(left, topY, width, 20, 4).fill(SOFT_GREEN);
  doc.fillColor(DARK_GREEN).fontSize(8.5);
  doc.text("HẠNG MỤC", left + 8, topY + 5, { width: nameCol - 10, lineBreak: false });
  doc.text("SL", left + nameCol, topY + 5, { width: qtyCol, align: "center", lineBreak: false });
  doc.text("THÀNH TIỀN", left + nameCol + qtyCol, topY + 5, {
    width: priceCol - 8,
    align: "right",
    lineBreak: false,
  });
  doc.y = topY + 20;

  doc.fontSize(9.5);
  rows.forEach((line, index) => {
    const itemName = typeof line === "string" ? line : line.name || line.ten || "—";
    const qty = typeof line === "string" ? "" : String(line.qty ?? line.sl ?? "");
    const lineAmount = typeof line === "string" ? "" : line.amount || line.tien || "";
    const rowH = Math.max(20, doc.heightOfString(itemName, { width: nameCol - 14 }) + 8);
    const y = doc.y;
    if (index % 2 === 1) doc.rect(left, y, width, rowH).fill(BG_SOFT);
    doc.fillColor(INK).text(itemName, left + 8, y + 4, { width: nameCol - 14 });
    doc.fillColor(MUTED).text(qty, left + nameCol, y + 4, { width: qtyCol, align: "center" });
    doc.fillColor(INK).text(lineAmount, left + nameCol + qtyCol, y + 4, {
      width: priceCol - 8,
      align: "right",
    });
    doc.y = y + rowH;
  });
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.7).strokeColor(LINE).stroke();
  doc.y += 8;
}

function drawTotals(doc, left, width, subtotals, totalLabel, total) {
  const boxW = Math.min(230, width);
  const x = left + width - boxW;
  doc.y += 4;
  doc.fontSize(9.5);
  subtotals.forEach((pair) => {
    const y = doc.y;
    doc.fillColor(MUTED).text(String(pair[0]), x, y, { width: 95 });
    doc.fillColor(INK).text(String(pair[1] || "—"), x + 95, y, {
      width: boxW - 95,
      align: "right",
    });
    doc.y = y + 16;
  });
  const y = doc.y + 4;
  doc.roundedRect(x, y, boxW, 32, 7).fillAndStroke(SOFT_GREEN, BORDER_GREEN);
  doc.fillColor(DARK_GREEN).fontSize(10);
  doc.text(totalLabel || "Tổng thanh toán", x + 12, y + 10, { width: 95 });
  doc.fillColor(GREEN).fontSize(12.5).text(String(total || "—"), x + 105, y + 8, {
    width: boxW - 117,
    align: "right",
  });
  doc.y = y + 40;
  doc.fillColor(INK);
}

function drawFooter(doc, left, width) {
  const y = doc.page.height - doc.page.margins.bottom - 24;
  if (doc.y > y) return;
  doc
    .moveTo(left, y - 6)
    .lineTo(left + width, y - 6)
    .lineWidth(0.5)
    .strokeColor(LINE)
    .stroke();
  doc
    .fillColor(MUTED)
    .fontSize(8)
    .text("Chứng từ điện tử trích xuất từ hệ thống SportZone  ·  Hotline hỗ trợ: 1900 6868", left, y, {
      width,
      align: "center",
      lineBreak: false,
    });
}

function pdfEnsureSpace(doc, need = 80) {
  const bottom = doc.page.height - doc.page.margins.bottom;
  if (doc.y + need <= bottom) return;
  doc.addPage();
  doc.y = doc.page.margins.top;
}

function pdfSectionTitle(doc, left, width, title) {
  pdfEnsureSpace(doc, 36);
  doc.fillColor(TEAL).fontSize(12).text(title, left, doc.y, { width });
  const y = doc.y + 4;
  doc.moveTo(left, y).lineTo(left + 48, y).lineWidth(2).strokeColor(TEAL).stroke();
  doc.y = y + 10;
}

function pdfTable(doc, left, width, headers, rows, aligns = [], options = {}) {
  const colW = headers.map((_, i) => {
    if (headers.length === 2) return i === 0 ? width * 0.62 : width * 0.38;
    if (headers.length === 3) return i === 0 ? width * 0.46 : width * 0.27;
    if (headers.length === 6) return i === 0 ? width * 0.28 : width * 0.144;
    return width / headers.length;
  });

  const drawTableHeader = () => {
    const y = doc.y;
    doc.roundedRect(left, y, width, 22, 4).fill(TEAL);
    doc.fillColor("#FFFFFF").fontSize(9);
    let x = left;
    headers.forEach((h, i) => {
      doc.text(h, x + 6, y + 6, {
        width: colW[i] - 12,
        align: aligns[i] || "left",
        lineBreak: false,
      });
      x += colW[i];
    });
    doc.y = y + 22;
  };

  pdfEnsureSpace(doc, 48);
  drawTableHeader();

  rows.forEach((cells, index) => {
    const heights = cells.map((c, i) =>
      Math.max(18, doc.heightOfString(String(c ?? ""), { width: colW[i] - 12 }) + 8),
    );
    const h = Math.max(...heights, 22);
    pdfEnsureSpace(doc, h + 4);
    if (doc.y === doc.page.margins.top) drawTableHeader();

    const y = doc.y;
    const isTotal = options.highlightLastRow !== false && index === rows.length - 1;
    if (isTotal) doc.rect(left, y, width, h).fill(SOFT_GREEN);
    else if (index % 2 === 1) doc.rect(left, y, width, h).fill(BG_SOFT);

    let x = left;
    cells.forEach((c, i) => {
      doc
        .fillColor(isTotal ? TEAL : INK)
        .fontSize(isTotal ? 10 : 9)
        .text(String(c ?? ""), x + 6, y + 5, {
          width: colW[i] - 12,
          align: aligns[i] || "left",
        });
      x += colW[i];
    });
    doc.y = y + h;
  });

  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(0.6).strokeColor(LINE).stroke();
  doc.y += 14;
}

function renderReportDocument(doc, report) {
  doc.font(FONT);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  doc.rect(0, 0, doc.page.width, 92).fill(TEAL);
  doc.rect(0, 92, doc.page.width, 4).fill(LIGHT_GREEN);
  doc.fillColor("#FFFFFF").fontSize(10).text("SPORTZONE", left, 22, {
    width,
    align: "center",
    characterSpacing: 1.6,
  });
  doc.fontSize(20).text(report.title || "Báo cáo thống kê", left, 42, { width, align: "center" });
  if (report.subtitle) {
    doc.fontSize(11).text(report.subtitle, left, 68, { width, align: "center" });
  }
  doc.y = 116;

  if (Array.isArray(report.meta) && report.meta.length) {
    report.meta.forEach((pair, index) => {
      const y = doc.y;
      const h = 20;
      if (index % 2 === 0) doc.rect(left - 4, y - 2, width + 8, h).fill(BG_SOFT);
      doc.fillColor(MUTED).fontSize(9).text(pair[0], left, y + 2, { width: 140 });
      doc.fillColor(INK).fontSize(10).text(pair[1], left + 150, y + 2, {
        width: width - 150,
        align: "right",
      });
      doc.y = y + h;
    });
    doc.y += 12;
  }

  if (Array.isArray(report.cards) && report.cards.length) {
    pdfSectionTitle(doc, left, width, report.cardsTitle || "Chỉ số nhanh");
    const gap = 10;
    const count = report.cards.length;
    const cardW = (width - gap * (count - 1)) / count;
    const cardY = doc.y;
    report.cards.forEach((card, i) => {
      const x = left + i * (cardW + gap);
      doc.roundedRect(x, cardY, cardW, 54, 8).fill(BG_SOFT);
      doc.roundedRect(x, cardY, cardW, 54, 8).lineWidth(1).strokeColor(LINE).stroke();
      doc.fillColor(MUTED).fontSize(8).text(card.label, x + 10, cardY + 10, {
        width: cardW - 20,
      });
      doc
        .fillColor(card.profit ? GREEN : INK)
        .fontSize(11)
        .text(card.value, x + 10, cardY + 28, { width: cardW - 20 });
    });
    doc.y = cardY + 68;
  }

  (report.sections || []).forEach((sec) => {
    if (!sec) return;
    pdfSectionTitle(doc, left, width, sec.title);
    pdfTable(doc, left, width, sec.headers, sec.rows, sec.aligns || [], {
      highlightLastRow: sec.highlightLastRow,
    });
  });

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(i);
    const y = doc.page.height - 30;
    doc
      .font(FONT)
      .fillColor(MUTED)
      .fontSize(8)
      .text(
        `SportZone  ·  Báo cáo xuất từ hệ thống  ·  Trang ${i + 1}/${range.count}`,
        left,
        y,
        { width, align: "center", lineBreak: false },
      );
  }
}

function buildReportPdfBuffer(report = {}) {
  const doc = new PDFDocument({
    size: "A4",
    layout: report.layout || "portrait",
    bufferPages: true,
    margins: { top: 42, bottom: 48, left: 40, right: 40 },
    info: {
      Title: report.title || "Báo cáo SportZone",
      Author: "SportZone",
    },
  });
  const chunks = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });
  renderReportDocument(doc, report);
  doc.end();
  return done;
}

function exportReportPdf(res, fileName, report = {}) {
  const doc = new PDFDocument({
    size: "A4",
    layout: report.layout || "portrait",
    bufferPages: true,
    margins: { top: 42, bottom: 48, left: 40, right: 40 },
    info: {
      Title: report.title || "Báo cáo SportZone",
      Author: "SportZone",
    },
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);
  doc.pipe(res);
  renderReportDocument(doc, report);
  doc.end();
}

module.exports = {
  FONT,
  exportReceiptPdf,
  exportReportPdf,
  buildReportPdfBuffer,
  pdfEnsureSpace,
  pdfSectionTitle,
  pdfTable,
  formatCurrency,
  formatDateTime,
};
