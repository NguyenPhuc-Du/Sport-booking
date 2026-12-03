const repo = require("./analytics-repo");
const { remember, getCachedAt } = require("./admin-cache");
const {
  isValidIsoDate,
  formatVnd,
  parseBoundaryDate,
  formatDateTime,
} = require("../../helpers/format");
const {
  ExcelJS,
  sendWorkbook,
  paintExcelHeader,
  paintExcelMoney,
  paintExcelStripe,
  paintExcelTotal,
  autoWidth,
  writeExcelBanner,
} = require("../../helpers/excel-export");
const { exportReportPdf } = require("../../helpers/pdf-receipt");

const REPORT_CACHE_TTL_MS = 2 * 60 * 1000;
const COMPARE_YEARS_COUNT = 3;
const PDF_MAX_FACILITIES = 18;
const PDF_MAX_USERS = 12;
const VALID_TABLES = ["range", "quarter", "owner", "customer", "facility"];

function resolveGroupMode(query) {
  return query.group === "month" || query.group === "year" ? query.group : "quarter";
}

function buildThreeYears(year) {
  return [year - (COMPARE_YEARS_COUNT - 1), year - 1, year];
}

function resolvePeriod(query) {
  const parsedYear = Number(query.year);
  const currentYear = new Date().getFullYear();
  const targetYear =
    Number.isInteger(parsedYear) && parsedYear >= 2020 && parsedYear <= currentYear + 1
      ? parsedYear
      : currentYear;
  const defaultStart = `${targetYear}-01-01`;
  const defaultEnd = `${targetYear}-12-31`;
  let from = isValidIsoDate(query.from) || defaultStart;
  let to = isValidIsoDate(query.to) || defaultEnd;
  if (from > to) [from, to] = [to, from];
  return { from, to, year: targetYear };
}

function buildReport(query, forceRefresh) {
  const period = resolvePeriod(query);
  const key = `analytics:${period.from}:${period.to}:${period.year}`;
  return remember(key, REPORT_CACHE_TTL_MS, () => computeReport(period), forceRefresh).then(
    (data) => ({
      ...data,
      cachedAt: getCachedAt(key),
      groupMode: resolveGroupMode(query),
      table: VALID_TABLES.includes(query.table) ? query.table : "",
    }),
  );
}

async function computeReport(period) {
  const { from, to, year } = period;
  const startThreeYears = parseBoundaryDate(`${year - 2}-01-01`, false);
  const endYear = parseBoundaryDate(`${year}-12-31`, true);
  const [byMonth, byUser, byFacility, rangeRaw] = await Promise.all([
    repo.aggregateByMonth(startThreeYears, endYear),
    repo.aggregateByUser(startThreeYears, endYear),
    repo.aggregateByFacility(
      parseBoundaryDate(`${year}-01-01`, false),
      parseBoundaryDate(`${year}-12-31`, true),
    ),
    repo.aggregateByRange(
      parseBoundaryDate(from, false),
      parseBoundaryDate(to, true),
    ),
  ]);

  const quarterlyRows = buildQuarterTable(byMonth, year);
  const maxRevenue = Math.max(
    ...quarterlyRows.filter((row) => row.label !== "Tổng cộng").map((row) => row.revenue),
    1,
  );
  quarterlyRows.forEach((row) => {
    row.height = row.revenue ? Math.max(8, Math.round((row.revenue / maxRevenue) * 72)) : 0;
  });
  const monthlyRows = buildMonthTable(byMonth, year);
  const yearlyRows = buildYearTable(byMonth, year);
  const yearCols = buildThreeYears(year);
  const allUserIds = [
    ...new Set(
      byUser
        .flatMap((row) => [row._id.owner, row._id.user])
        .filter(Boolean)
        .map(String),
    ),
  ];
  const users = allUserIds.length ? await repo.findUsersByIds(allUserIds) : [];
  const userMap = new Map(users.map((item) => [String(item._id), item]));
  const ownerYearTable = buildUserYearTable(byUser, "owner", yearCols, userMap);
  const customerYearTable = buildUserYearTable(byUser, "user", yearCols, userMap);
  const facilityQuarterTable = buildFacilityQuarterTable(byFacility);
  const rangeSummary = summarizeRange(rangeRaw);

  return {
    from,
    to,
    year,
    yearCols,
    rangeSummary,
    quarterlyRows,
    monthlyRows,
    yearlyRows,
    ownerYearTable,
    customerYearTable,
    facilityQuarterTable,
  };
}

function accumulateCashflow(bucket, type, amount) {
  if (type === "payment") bucket.revenue += amount;
  else bucket.expense += amount;
  bucket.profit = bucket.revenue - bucket.expense;
}

function buildCashflowRow(label, revenue, expense) {
  return {
    label,
    revenue,
    expense,
    profit: revenue - expense,
    revenueText: formatVnd(revenue),
    expenseText: formatVnd(expense),
    profitText: formatVnd(revenue - expense),
  };
}

function appendTotalRow(rows) {
  const revenue = rows.reduce((sum, item) => sum + item.revenue, 0);
  const expense = rows.reduce((sum, item) => sum + item.expense, 0);
  rows.push(buildCashflowRow("Tổng cộng", revenue, expense));
  return rows;
}

function buildQuarterTable(rows, year) {
  const buckets = [0, 1, 2, 3].map(() => ({ revenue: 0, expense: 0, profit: 0 }));
  rows.forEach((row) => {
    if (row._id.y !== year) return;
    accumulateCashflow(buckets[Math.ceil(row._id.m / 3) - 1], row._id.type, row.total);
  });
  return appendTotalRow(
    buckets.map((item, i) => buildCashflowRow(`Quý ${i + 1}`, item.revenue, item.expense)),
  );
}

function buildYearTable(rows, year) {
  const buckets = new Map(buildThreeYears(year).map((y) => [y, { revenue: 0, expense: 0 }]));
  rows.forEach((row) => {
    const bucket = buckets.get(row._id.y);
    if (bucket) accumulateCashflow(bucket, row._id.type, row.total);
  });
  return [...buckets.entries()].map(([y, item]) =>
    buildCashflowRow(String(y), item.revenue, item.expense),
  );
}

function summarizeRange(rows) {
  let revenue = 0;
  let expense = 0;
  let count = 0;
  rows.forEach((row) => {
    if (row._id === "payment") {
      revenue += row.total;
      count += row.count;
    } else {
      expense += row.total;
    }
  });
  return { ...buildCashflowRow("Khoảng đã chọn", revenue, expense), count };
}

function buildUserYearTable(rows, fieldKey, yearCols, userMap) {
  const map = new Map();
  rows.forEach((row) => {
    const id = String(row._id[fieldKey] || "");
    const colIdx = yearCols.indexOf(row._id.y);
    if (!id || colIdx < 0) return;
    if (!map.has(id)) map.set(id, { name: "—", values: yearCols.map(() => 0) });
    map.get(id).values[colIdx] += row.total;
  });
  const resultRows = [...map.entries()]
    .map(([id, item]) => {
      const total = item.values.reduce((sum, n) => sum + n, 0);
      const profile = userMap.get(id);
      return {
        id,
        name: profile ? profile.fullName : "—",
        sub: profile ? profile.email : id,
        values: item.values,
        total,
        valueTexts: item.values.map(formatVnd),
        totalText: formatVnd(total),
      };
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, 40);
  const totalValues = yearCols.map((_, i) =>
    resultRows.reduce((sum, item) => sum + item.values[i], 0),
  );
  const grandTotal = totalValues.reduce((sum, n) => sum + n, 0);
  return {
    yearCols,
    rows: resultRows,
    total: {
      name: "Tổng cộng",
      values: totalValues,
      total: grandTotal,
      valueTexts: totalValues.map(formatVnd),
      totalText: formatVnd(grandTotal),
    },
  };
}

function buildFacilityQuarterTable(rows) {
  const map = new Map();
  rows.forEach((row) => {
    const id = String(row._id.id || row._id.name || "unknown");
    if (!map.has(id)) {
      map.set(id, { name: row._id.name || "Chưa rõ sân", values: [0, 0, 0, 0] });
    }
    map.get(id).values[Math.ceil(row._id.m / 3) - 1] += row.total;
  });
  const resultRows = [...map.entries()]
    .map(([id, item]) => {
      const total = item.values.reduce((sum, n) => sum + n, 0);
      return {
        id,
        name: item.name,
        values: item.values,
        total,
        valueTexts: item.values.map(formatVnd),
        totalText: formatVnd(total),
      };
    })
    .sort((a, b) => b.total - a.total);
  const totalValues = [0, 1, 2, 3].map((i) =>
    resultRows.reduce((sum, item) => sum + item.values[i], 0),
  );
  const grandTotal = totalValues.reduce((sum, n) => sum + n, 0);
  return {
    rows: resultRows,
    total: {
      name: "Tổng cộng",
      values: totalValues,
      total: grandTotal,
      valueTexts: totalValues.map(formatVnd),
      totalText: formatVnd(grandTotal),
    },
  };
}

function buildMonthTable(rows, year) {
  const buckets = Array.from({ length: 12 }, () => ({ revenue: 0, expense: 0 }));
  rows.forEach((row) => {
    if (row._id.y !== year) return;
    accumulateCashflow(buckets[row._id.m - 1], row._id.type, row.total);
  });
  return appendTotalRow(
    buckets.map((item, i) => buildCashflowRow(`Tháng ${i + 1}`, item.revenue, item.expense)),
  );
}

async function exportExcel(res, data) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SportZone";
  wb.created = new Date();
  const meta = [
    ["Kỳ báo cáo", `${data.from} → ${data.to}`],
    ["Năm phân tích", String(data.year)],
    ["Người xuất", data.exportedBy || "Quản trị"],
    ["Xuất lúc", formatDateTime(new Date())],
  ];
  const selectedTable = data.table || "";
  const shouldInclude = (code) => !selectedTable || selectedTable === code;

  if (shouldInclude("range")) {
    const sheet = wb.addWorksheet("Khoang ngay");
    autoWidth(sheet, [28, 22, 22, 22]);
    let r = writeExcelBanner(sheet, "Thống kê tổng tiền theo khoảng ngày", meta, 4);
    r += 1;
    const h = sheet.getRow(r);
    ["Kỳ đã chọn", "Tổng thu", "Tổng chi", "Lợi nhuận"].forEach((label, i) => {
      h.getCell(i + 1).value = label;
    });
    paintExcelHeader(h, 4);
    r += 1;
    const row = sheet.getRow(r);
    row.getCell(1).value = `${data.from} → ${data.to}`;
    paintExcelMoney(row.getCell(2), data.rangeSummary.revenue);
    paintExcelMoney(row.getCell(3), data.rangeSummary.expense);
    paintExcelMoney(row.getCell(4), data.rangeSummary.profit, { bold: true, profit: true });
    paintExcelTotal(row, 4);
  }

  if (shouldInclude("quarter")) {
    const sheet = wb.addWorksheet("Quy");
    autoWidth(sheet, [24, 20, 20, 20]);
    let r = writeExcelBanner(sheet, `Thống kê theo Quý / Tháng / Năm (${data.year})`, meta, 4);
    r += 1;
    const h = sheet.getRow(r);
    ["Kỳ", "Tổng thu", "Tổng chi", "Lợi nhuận"].forEach((label, i) => {
      h.getCell(i + 1).value = label;
    });
    paintExcelHeader(h, 4);
    const allRows = [
      ...data.quarterlyRows,
      ...data.monthlyRows,
      ...data.yearlyRows.map((row) => ({ ...row, label: `Năm ${row.label}` })),
    ];
    allRows.forEach((item, idx) => {
      r += 1;
      const row = sheet.getRow(r);
      row.getCell(1).value = item.label;
      paintExcelMoney(row.getCell(2), item.revenue);
      paintExcelMoney(row.getCell(3), item.expense);
      paintExcelMoney(row.getCell(4), item.profit, { bold: true, profit: item.profit >= 0 });
      paintExcelStripe(row, 4, idx);
      if (item.label === "Tổng cộng") paintExcelTotal(row, 4);
    });
  }

  if (shouldInclude("owner")) writeUserYearSheet(wb.addWorksheet("Chu san"), "Thống kê theo Chủ sân và Năm", meta, data.ownerYearTable);
  if (shouldInclude("customer")) writeUserYearSheet(wb.addWorksheet("Khach hang"), "Thống kê theo Khách hàng và Năm", meta, data.customerYearTable);

  if (shouldInclude("facility")) {
    const sheet = wb.addWorksheet("San");
    autoWidth(sheet, [24, 30, 16, 16, 16, 16, 18]);
    let r = writeExcelBanner(sheet, `Thống kê theo Sân và Quý (${data.year})`, meta, 7);
    r += 1;
    const h = sheet.getRow(r);
    ["Mã sân", "Sân", "Quý 1", "Quý 2", "Quý 3", "Quý 4", "Tổng"].forEach((label, i) => {
      h.getCell(i + 1).value = label;
    });
    paintExcelHeader(h, 7);
    data.facilityQuarterTable.rows.forEach((item, idx) => {
      r += 1;
      const row = sheet.getRow(r);
      row.getCell(1).value = item.id;
      row.getCell(2).value = item.name;
      [...item.values, item.total].forEach((val, i) => {
        paintExcelMoney(row.getCell(i + 3), val, { bold: i === 4 });
      });
      paintExcelStripe(row, 7, idx);
    });
    r += 1;
    const totalRow = sheet.getRow(r);
    totalRow.getCell(1).value = "";
    totalRow.getCell(2).value = data.facilityQuarterTable.total.name;
    [...data.facilityQuarterTable.total.values, data.facilityQuarterTable.total.total].forEach((val, i) => {
      paintExcelMoney(totalRow.getCell(i + 3), val, { bold: true, profit: true });
    });
    paintExcelTotal(totalRow, 7);
  }

  await sendWorkbook(res, wb, "thong-ke.xlsx");
}

function writeUserYearSheet(sheet, title, meta, table) {
  const cols = 4 + table.yearCols.length;
  autoWidth(sheet, [24, 26, 28, ...table.yearCols.map(() => 16), 18]);
  let r = writeExcelBanner(sheet, title, meta, cols);
  r += 1;
  const h = sheet.getRow(r);
  ["Mã", "Tên", "Email", ...table.yearCols.map((y) => `Năm ${y}`), "Tổng"].forEach((label, i) => {
    h.getCell(i + 1).value = label;
  });
  paintExcelHeader(h, cols);
  table.rows.forEach((item, idx) => {
    r += 1;
    const row = sheet.getRow(r);
    row.getCell(1).value = item.id || "";
    row.getCell(2).value = item.name;
    row.getCell(3).value = item.sub || "";
    [...item.values, item.total].forEach((val, i) => {
      paintExcelMoney(row.getCell(i + 4), val, { bold: i === table.yearCols.length });
    });
    paintExcelStripe(row, cols, idx);
  });
  r += 1;
  const totalRow = sheet.getRow(r);
  totalRow.getCell(1).value = "";
  totalRow.getCell(2).value = table.total.name;
  totalRow.getCell(3).value = "";
  [...table.total.values, table.total.total].forEach((val, i) => {
    paintExcelMoney(totalRow.getCell(i + 4), val, { bold: true, profit: true });
  });
  paintExcelTotal(totalRow, cols);
}

function exportPdf(res, data) {
  const facilityRows = data.facilityQuarterTable.rows
    .slice(0, PDF_MAX_FACILITIES)
    .map((row) => [row.name, ...row.valueTexts, row.totalText]);
  facilityRows.push([
    data.facilityQuarterTable.total.name,
    ...data.facilityQuarterTable.total.valueTexts,
    data.facilityQuarterTable.total.totalText,
  ]);

  const ownerRows = data.ownerYearTable.rows
    .slice(0, PDF_MAX_USERS)
    .map((row) => [row.name, ...row.valueTexts, row.totalText])
    .concat([[
      data.ownerYearTable.total.name,
      ...data.ownerYearTable.total.valueTexts,
      data.ownerYearTable.total.totalText,
    ]]);

  const customerRows = data.customerYearTable.rows
    .slice(0, PDF_MAX_USERS)
    .map((row) => [row.name, ...row.valueTexts, row.totalText])
    .concat([[
      data.customerYearTable.total.name,
      ...data.customerYearTable.total.valueTexts,
      data.customerYearTable.total.totalText,
    ]]);

  exportReportPdf(res, "thong-ke.pdf", {
    layout: "landscape",
    title: "Báo cáo thống kê kinh doanh",
    subtitle: `Kỳ ${data.from} → ${data.to}  ·  Năm phân tích ${data.year}`,
    meta: [
      ["Kỳ báo cáo", `${data.from} → ${data.to}`],
      ["Năm xem", String(data.year)],
      ["Người xuất", data.exportedBy || "Quản trị"],
      ["Xuất lúc", formatDateTime(data.cachedAt || new Date())],
    ],
    cards: [
      { label: "SỐ HÓA ĐƠN", value: String(data.rangeSummary.count || 0) },
      { label: "TỔNG THU", value: data.rangeSummary.revenueText },
      { label: "TỔNG CHI", value: data.rangeSummary.expenseText },
      { label: "LỢI NHUẬN", value: data.rangeSummary.profitText, profit: true },
    ],
    sections: [
      {
        title: `Theo quý năm ${data.year}`,
        headers: ["Kỳ", "Tổng thu", "Tổng chi", "Lợi nhuận"],
        aligns: ["left", "right", "right", "right"],
        rows: data.quarterlyRows.map((row) => [row.label, row.revenueText, row.expenseText, row.profitText]),
      },
      {
        title: `Theo sân và quý năm ${data.year}`,
        headers: ["Sân", "Quý 1", "Quý 2", "Quý 3", "Quý 4", "Tổng"],
        aligns: ["left", "right", "right", "right", "right", "right"],
        rows: facilityRows,
      },
      {
        title: "So sánh các năm",
        headers: ["Năm", "Tổng thu", "Tổng chi", "Lợi nhuận"],
        aligns: ["left", "right", "right", "right"],
        highlightLastRow: false,
        rows: data.yearlyRows.map((row) => [row.label, row.revenueText, row.expenseText, row.profitText]),
      },
      {
        title: "Theo chủ sân và năm",
        headers: ["Chủ sân", ...data.ownerYearTable.yearCols.map(String), "Tổng"],
        aligns: ["left", "right", "right", "right", "right"],
        rows: ownerRows,
      },
      {
        title: "Theo khách hàng và năm",
        headers: ["Khách hàng", ...data.customerYearTable.yearCols.map(String), "Tổng"],
        aligns: ["left", "right", "right", "right", "right"],
        rows: customerRows,
      },
    ],
  });
}

module.exports = {
  buildReport,
  exportExcel,
  exportPdf,
  resolvePeriod,
  resolveGroupMode,
};
