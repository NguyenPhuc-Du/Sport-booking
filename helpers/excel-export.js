const ExcelJS = require("exceljs");
const { formatDateTime } = require("./format");

const EXCEL_THEME = {
  teal: "0F766E",
  tealSoft: "ECFDF5",
  ink: "0F172A",
  muted: "64748B",
  line: "E2E8F0",
  soft: "F8FAFC",
  white: "FFFFFF",
  profit: "047857",
};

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

function paintExcelHeader(row, cols) {
  for (let i = 1; i <= cols; i += 1) {
    const cell = row.getCell(i);
    cell.font = { bold: true, color: { argb: `FF${EXCEL_THEME.white}` }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${EXCEL_THEME.teal}` } };
    cell.alignment = { vertical: "middle", horizontal: i === 1 ? "left" : "right" };
    cell.border = {
      top: { style: "thin", color: { argb: `FF${EXCEL_THEME.teal}` } },
      bottom: { style: "thin", color: { argb: `FF${EXCEL_THEME.teal}` } },
      left: { style: "thin", color: { argb: `FF${EXCEL_THEME.teal}` } },
      right: { style: "thin", color: { argb: `FF${EXCEL_THEME.teal}` } },
    };
  }
  row.height = 22;
}

function paintExcelMoney(cell, value, { bold = false, profit = false } = {}) {
  cell.value = Number(value || 0);
  cell.numFmt = '#,##0"đ"';
  cell.font = {
    bold,
    color: { argb: `FF${profit ? EXCEL_THEME.profit : EXCEL_THEME.ink}` },
    size: 11,
  };
  cell.alignment = { horizontal: "right", vertical: "middle" };
}

function paintExcelStripe(row, cols, index) {
  if (index % 2 !== 1) return;
  for (let i = 1; i <= cols; i += 1) {
    row.getCell(i).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${EXCEL_THEME.soft}` },
    };
  }
}

function paintExcelTotal(row, cols) {
  for (let i = 1; i <= cols; i += 1) {
    const cell = row.getCell(i);
    cell.font = { ...(cell.font || {}), bold: true, color: { argb: `FF${EXCEL_THEME.teal}` } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${EXCEL_THEME.tealSoft}` },
    };
  }
}

function autoWidth(sheet, widths) {
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
}

function writeExcelBanner(sheet, title, metaRows, colCount) {
  sheet.mergeCells(1, 1, 1, colCount);
  const brand = sheet.getCell(1, 1);
  brand.value = "SPORTZONE";
  brand.font = { bold: true, size: 12, color: { argb: `FF${EXCEL_THEME.white}` } };
  brand.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${EXCEL_THEME.teal}` } };
  brand.alignment = { vertical: "middle", horizontal: "left" };
  sheet.getRow(1).height = 24;

  sheet.mergeCells(2, 1, 2, colCount);
  const heading = sheet.getCell(2, 1);
  heading.value = title;
  heading.font = { bold: true, size: 16, color: { argb: `FF${EXCEL_THEME.ink}` } };
  heading.alignment = { vertical: "middle", horizontal: "left" };
  sheet.getRow(2).height = 28;

  metaRows.forEach((pair, idx) => {
    const r = 3 + idx;
    sheet.getCell(r, 1).value = pair[0];
    sheet.getCell(r, 1).font = { bold: true, color: { argb: `FF${EXCEL_THEME.muted}` }, size: 10 };
    sheet.mergeCells(r, 2, r, colCount);
    sheet.getCell(r, 2).value = pair[1];
    sheet.getCell(r, 2).font = { color: { argb: `FF${EXCEL_THEME.ink}` }, size: 11 };
  });
  return 3 + metaRows.length;
}

async function sendWorkbook(res, workbook, fileName) {
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  await workbook.xlsx.write(res);
  if (!res.writableEnded) res.end();
}

async function downloadExcel(res, fileName, columns = [], rows = [], options = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "SportZone System";
  workbook.created = new Date();

  const sheetTitle = options.sheetName || "Bao cao SportZone";
  const sheet = workbook.addWorksheet(sheetTitle, {
    views: [{ state: "frozen", ySplit: 3 }],
  });

  const colCount = Math.max(columns.length, 1);
  const reportTitle =
    options.title ||
    `SPORTZONE — BÁO CÁO DỮ LIỆU (${String(fileName || "baocao").replace(/\.xlsx$/i, "").toUpperCase()})`;
  const exportedAt = formatDateTime(new Date());

  sheet.columns = columns.map((c) => {
    const isTextCol = /(phone|sdt|điện thoại|password|mật khẩu)/i.test(
      `${c.key || ""} ${c.header || ""}`,
    );
    return {
      key: c.key,
      width: Math.max(Number(c.width) || 18, 12),
      ...(isTextCol ? { style: { numFmt: "@" } } : {}),
    };
  });

  const titleRow = sheet.getRow(1);
  titleRow.getCell(1).value = reportTitle;
  if (colCount > 1) sheet.mergeCells(1, 1, 1, colCount);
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

  const subRow = sheet.getRow(2);
  subRow.getCell(1).value = `Thời gian kết xuất: ${exportedAt}  ·  Tổng số bản ghi: ${rows.length}`;
  if (colCount > 1) sheet.mergeCells(2, 1, 2, colCount);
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

  const headerRow = sheet.getRow(3);
  columns.forEach((c, idx) => {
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

  const moneySums = new Map();
  rows.forEach((rowData, rowIdx) => {
    const excelRow = sheet.getRow(4 + rowIdx);
    excelRow.height = 22;
    const isEven = rowIdx % 2 === 1;

    columns.forEach((c, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const rawVal = rowData && rowData[c.key] !== undefined ? rowData[c.key] : "";
      const isMoney = isMoneyColumn(c) && typeof rawVal === "number" && Number.isFinite(rawVal);
      const isTextCol = /(phone|sdt|điện thoại|password|mật khẩu)/i.test(
        `${c.key || ""} ${c.header || ""}`,
      );

      cell.value = isTextCol && rawVal !== "" ? String(rawVal) : rawVal;
      if (isTextCol) {
        cell.numFmt = "@";
      } else if (isMoney) {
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

  if (rows.length > 0 && moneySums.size > 0 && options.showTotalRow !== false) {
    const totalRowIdx = 4 + rows.length;
    const totalRow = sheet.getRow(totalRowIdx);
    totalRow.height = 25;
    columns.forEach((c, colIdx) => {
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

  await sendWorkbook(res, workbook, fileName);
}

async function readExcelRows(buffer, mapRow) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheet = wb.worksheets[0];
  if (!sheet) return { hasSheet: false, rows: [] };
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const mapped = mapRow(row, rowNumber);
    if (mapped) rows.push(mapped);
  });
  return { hasSheet: true, rows };
}

module.exports = {
  ExcelJS,
  EXCEL_THEME,
  downloadExcel,
  sendWorkbook,
  readExcelRows,
  paintExcelHeader,
  paintExcelMoney,
  paintExcelStripe,
  paintExcelTotal,
  autoWidth,
  writeExcelBanner,
};
