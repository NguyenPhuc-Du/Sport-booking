const ExcelJS = require("exceljs");

const MONEY_KEYS = new Set([
  "amount",
  "amountNumber",
  "total",
  "courtPrice",
  "drinkTotal",
  "discount",
  "revenue",
  "fee",
  "netPayout",
  "costPrice",
  "price",
  "lineTotal",
]);

function isMoneyColumn(col) {
  const key = String(col.key || "");
  const header = String(col.header || "").toLowerCase();
  return (
    MONEY_KEYS.has(key) ||
    header.includes("tiền") ||
    header.includes("doanh thu") ||
    header.includes("hoa hồng") ||
    header.includes("giá")
  );
}

/**
 * Xuất file Excel định dạng báo cáo chuyên nghiệp (Header thương hiệu, zebra rows, định dạng số tiền, dòng tổng cộng).
 */
async function taiExcel(res, tenFile, cot = [], dong = [], options = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SportZone System";
  workbook.created = new Date();

  const sheetTitle = options.sheetName || "Bao cao SportZone";
  const sheet = workbook.addWorksheet(sheetTitle, {
    views: [{ state: "frozen", ySplit: 3 }],
  });

  const colCount = Math.max(cot.length, 1);
  const reportTitle =
    options.title ||
    `SPORTZONE — BÁO CÁO DỮ LIỆU (${String(tenFile || "baocao").replace(/\.xlsx$/i, "").toUpperCase()})`;
  const exportedAt = new Date().toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
  });

  // Set column widths
  sheet.columns = cot.map((c) => ({
    key: c.key,
    width: Math.max(Number(c.width) || 18, 12),
  }));

  // Row 1: Brand Title Banner
  const titleRow = sheet.getRow(1);
  titleRow.getCell(1).value = reportTitle;
  if (colCount > 1) {
    sheet.mergeCells(1, 1, 1, colCount);
  }
  titleRow.height = 30;
  titleRow.getCell(1).font = {
    name: "Arial",
    size: 13,
    bold: true,
    color: { argb: "FFFFFFFF" },
  };
  titleRow.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF065F46" },
  };
  titleRow.getCell(1).alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Row 2: Subtitle / Timestamp
  const subRow = sheet.getRow(2);
  subRow.getCell(1).value = `Thời gian kết xuất: ${exportedAt}  ·  Tổng số bản ghi: ${dong.length}`;
  if (colCount > 1) {
    sheet.mergeCells(2, 1, 2, colCount);
  }
  subRow.height = 20;
  subRow.getCell(1).font = {
    name: "Arial",
    size: 9.5,
    italic: true,
    color: { argb: "FF475569" },
  };
  subRow.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFECFDF5" },
  };
  subRow.getCell(1).alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Row 3: Table Column Headers
  const headerRow = sheet.getRow(3);
  cot.forEach((c, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = c.header || c.key || "";
    cell.font = {
      name: "Arial",
      size: 10,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF047857" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: isMoneyColumn(c) ? "right" : "left",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: "FF064E3B" } },
      bottom: { style: "thin", color: { argb: "FF064E3B" } },
      left: { style: "thin", color: { argb: "FF065F46" } },
      right: { style: "thin", color: { argb: "FF065F46" } },
    };
  });
  headerRow.height = 26;

  // Data Rows (starting at row 4)
  const moneySums = new Map();
  dong.forEach((rowData, rowIdx) => {
    const excelRow = sheet.getRow(4 + rowIdx);
    excelRow.height = 22;
    const isEven = rowIdx % 2 === 1;

    cot.forEach((c, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const rawVal = rowData && rowData[c.key] !== undefined ? rowData[c.key] : "";
      const isMoney = isMoneyColumn(c) && typeof rawVal === "number" && Number.isFinite(rawVal);

      cell.value = rawVal;
      if (isMoney) {
        cell.numFmt = '#,##0 "₫"';
        moneySums.set(colIdx, (moneySums.get(colIdx) || 0) + rawVal);
      }

      cell.font = {
        name: "Arial",
        size: 10,
        bold: colIdx === 0 || isMoney,
        color: { argb: isMoney ? "FF065F46" : "FF0F172A" },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: isEven ? "FFF8FAFC" : "FFFFFFFF" },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: isMoney ? "right" : "left",
        wrapText: false,
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
  });

  // Optional Summary Footer Row if there are numeric money columns
  if (dong.length > 0 && moneySums.size > 0) {
    const totalRowIdx = 4 + dong.length;
    const totalRow = sheet.getRow(totalRowIdx);
    totalRow.height = 25;
    cot.forEach((c, colIdx) => {
      const cell = totalRow.getCell(colIdx + 1);
      if (colIdx === 0) {
        cell.value = "TỔNG CỘNG";
      } else if (moneySums.has(colIdx)) {
        cell.value = moneySums.get(colIdx);
        cell.numFmt = '#,##0 "₫"';
      } else {
        cell.value = "";
      }
      cell.font = {
        name: "Arial",
        size: 10.5,
        bold: true,
        color: { argb: "FF064E3B" },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFD1FAE5" },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: moneySums.has(colIdx) ? "right" : "left",
      };
      cell.border = {
        top: { style: "medium", color: { argb: "FF059669" } },
        bottom: { style: "medium", color: { argb: "FF059669" } },
        left: { style: "thin", color: { argb: "FFA7F3D0" } },
        right: { style: "thin", color: { argb: "FFA7F3D0" } },
      };
    });
  }

  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${tenFile}"`);
  await workbook.xlsx.write(res);
  if (!res.writableEnded) res.end();
}

module.exports = { taiExcel };
