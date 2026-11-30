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
const VALID_TABLES = ["khoang", "quy", "nguoi", "khach", "san"];

function resolveGroupMode(query) {
  return query.nhom === "thang" || query.nhom === "nam" ? query.nhom : "quy";
}

function buildThreeYears(year) {
  return [year - (COMPARE_YEARS_COUNT - 1), year - 1, year];
}

function resolvePeriod(query) {
  const year = Number(query.nam);
  const currentYear = new Date().getFullYear();
  const targetYear =
    Number.isInteger(year) && year >= 2020 && year <= currentYear + 1
      ? year
      : currentYear;
  const defaultStart = `${targetYear}-01-01`;
  const defaultEnd = `${targetYear}-12-31`;
  let from = isValidIsoDate(query.from) || defaultStart;
  let to = isValidIsoDate(query.to) || defaultEnd;
  if (from > to) [from, to] = [to, from];
  return { from, to, nam: targetYear };
}

function buildReport(query, forceRefresh) {
  const period = resolvePeriod(query);
  const key = `analytics:${period.from}:${period.to}:${period.nam}`;
  return remember(key, REPORT_CACHE_TTL_MS, () => computeReport(period), forceRefresh).then(
    (data) => ({
      ...data,
      luc: getCachedAt(key),
      nhom: resolveGroupMode(query),
      bang: VALID_TABLES.includes(query.bang) ? query.bang : "",
    }),
  );
}

async function computeReport(period) {
  const { from, to, nam } = period;
  const startThreeYears = parseBoundaryDate(`${nam - 2}-01-01`, false);
  const endYear = parseBoundaryDate(`${nam}-12-31`, true);
  const [byMonth, byUser, byFacility, rangeRaw] = await Promise.all([
    repo.aggregateByMonth(startThreeYears, endYear),
    repo.aggregateByUser(startThreeYears, endYear),
    repo.aggregateByFacility(
      parseBoundaryDate(`${nam}-01-01`, false),
      parseBoundaryDate(`${nam}-12-31`, true),
    ),
    repo.aggregateByRange(
      parseBoundaryDate(from, false),
      parseBoundaryDate(to, true),
    ),
  ]);

  const quy = buildQuarterTable(byMonth, nam);
  const maxThu = Math.max(
    ...quy.filter((row) => row.nhan !== "Tổng cộng").map((row) => row.thu),
    1,
  );
  quy.forEach((row) => {
    row.cao = row.thu ? Math.max(8, Math.round((row.thu / maxThu) * 72)) : 0;
  });
  const thang = buildMonthTable(byMonth, nam);
  const cacNam = buildYearTable(byMonth, nam);
  const namCot = buildThreeYears(nam);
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
  const chuSan = buildUserYearTable(byUser, "owner", namCot, userMap);
  const khach = buildUserYearTable(byUser, "user", namCot, userMap);
  const san = buildFacilityQuarterTable(byFacility);
  const khoang = summarizeRange(rangeRaw);

  return { from, to, nam, namCot, khoang, quy, thang, cacNam, chuSan, khach, san };
}

function accumulateCashflow(bucket, type, amount) {
  if (type === "payment") bucket.thu += amount;
  else bucket.chi += amount;
  bucket.loi = bucket.thu - bucket.chi;
}

function buildCashflowRow(label, revenue, expense) {
  return {
    nhan: label,
    thu: revenue,
    chi: expense,
    loi: revenue - expense,
    thuText: formatVnd(revenue),
    chiText: formatVnd(expense),
    loiText: formatVnd(revenue - expense),
  };
}

function appendTotalRow(rows) {
  const revenue = rows.reduce((s, item) => s + item.thu, 0);
  const expense = rows.reduce((s, item) => s + item.chi, 0);
  rows.push(buildCashflowRow("Tổng cộng", revenue, expense));
  return rows;
}

function buildQuarterTable(rows, year) {
  const buckets = [0, 1, 2, 3].map(() => ({ thu: 0, chi: 0, loi: 0 }));
  rows.forEach((row) => {
    if (row._id.y !== year) return;
    accumulateCashflow(buckets[Math.ceil(row._id.m / 3) - 1], row._id.type, row.total);
  });
  return appendTotalRow(
    buckets.map((item, i) => buildCashflowRow(`Quý ${i + 1}`, item.thu, item.chi)),
  );
}

function buildYearTable(rows, year) {
  const buckets = new Map(buildThreeYears(year).map((y) => [y, { thu: 0, chi: 0 }]));
  rows.forEach((row) => {
    const bucket = buckets.get(row._id.y);
    if (bucket) accumulateCashflow(bucket, row._id.type, row.total);
  });
  return [...buckets.entries()].map(([y, item]) =>
    buildCashflowRow(String(y), item.thu, item.chi),
  );
}

function summarizeRange(rows) {
  let revenue = 0;
  let expense = 0;
  let count = 0;
  rows.forEach((row) => {
    if (row._id === "payment") {
      revenue += row.total;
      count += row.dem;
    } else {
      expense += row.total;
    }
  });
  return { ...buildCashflowRow("Khoảng đã chọn", revenue, expense), dem: count };
}

function buildUserYearTable(rows, fieldKey, yearCols, userMap) {
  const map = new Map();
  rows.forEach((row) => {
    const id = String(row._id[fieldKey] || "");
    const colIdx = yearCols.indexOf(row._id.y);
    if (!id || colIdx < 0) return;
    if (!map.has(id)) map.set(id, { ten: "—", so: yearCols.map(() => 0) });
    map.get(id).so[colIdx] += row.total;
  });
  const dong = [...map.entries()]
    .map(([id, item]) => {
      const tong = item.so.reduce((s, n) => s + n, 0);
      const profile = userMap.get(id);
      return {
        id,
        ten: profile ? profile.fullName : "—",
        phu: profile ? profile.email : id,
        so: item.so,
        tong,
        soText: item.so.map(formatVnd),
        tongText: formatVnd(tong),
      };
    })
    .sort((a, b) => b.tong - a.tong)
    .slice(0, 40);
  const tongSo = yearCols.map((_, i) => dong.reduce((s, item) => s + item.so[i], 0));
  const tong = tongSo.reduce((s, n) => s + n, 0);
  return {
    namCot: yearCols,
    dong,
    tong: {
      ten: "Tổng cộng",
      so: tongSo,
      tong,
      soText: tongSo.map(formatVnd),
      tongText: formatVnd(tong),
    },
  };
}

function buildFacilityQuarterTable(rows) {
  const map = new Map();
  rows.forEach((row) => {
    const id = String(row._id.id || row._id.ten || "unknown");
    if (!map.has(id)) {
      map.set(id, { ten: row._id.ten || "Chưa rõ sân", so: [0, 0, 0, 0] });
    }
    map.get(id).so[Math.ceil(row._id.m / 3) - 1] += row.total;
  });
  const dong = [...map.entries()]
    .map(([id, item]) => {
      const tong = item.so.reduce((s, n) => s + n, 0);
      return {
        id,
        ten: item.ten,
        so: item.so,
        tong,
        soText: item.so.map(formatVnd),
        tongText: formatVnd(tong),
      };
    })
    .sort((a, b) => b.tong - a.tong);
  const tongSo = [0, 1, 2, 3].map((i) => dong.reduce((s, item) => s + item.so[i], 0));
  const tong = tongSo.reduce((s, n) => s + n, 0);
  return {
    dong,
    tong: {
      ten: "Tổng cộng",
      so: tongSo,
      tong,
      soText: tongSo.map(formatVnd),
      tongText: formatVnd(tong),
    },
  };
}

function buildMonthTable(rows, year) {
  const buckets = Array.from({ length: 12 }, () => ({ thu: 0, chi: 0 }));
  rows.forEach((row) => {
    if (row._id.y !== year) return;
    accumulateCashflow(buckets[row._id.m - 1], row._id.type, row.total);
  });
  return appendTotalRow(
    buckets.map((item, i) => buildCashflowRow(`Tháng ${i + 1}`, item.thu, item.chi)),
  );
}

async function exportExcel(res, data) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SportZone";
  wb.created = new Date();
  const meta = [
    ["Kỳ báo cáo", `${data.from} → ${data.to}`],
    ["Năm phân tích", String(data.nam)],
    ["Người xuất", data.nguoi || "Quản trị"],
    ["Xuất lúc", formatDateTime(new Date())],
  ];
  const selectedTable = data.bang || "";
  const shouldInclude = (code) => !selectedTable || selectedTable === code;

  if (shouldInclude("khoang")) {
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
    paintExcelMoney(row.getCell(2), data.khoang.thu);
    paintExcelMoney(row.getCell(3), data.khoang.chi);
    paintExcelMoney(row.getCell(4), data.khoang.loi, { bold: true, profit: true });
    paintExcelTotal(row, 4);
  }

  if (shouldInclude("quy")) {
    const sheet = wb.addWorksheet("Quy");
    autoWidth(sheet, [24, 20, 20, 20]);
    let r = writeExcelBanner(sheet, `Thống kê theo Quý / Tháng / Năm (${data.nam})`, meta, 4);
    r += 1;
    const h = sheet.getRow(r);
    ["Kỳ", "Tổng thu", "Tổng chi", "Lợi nhuận"].forEach((label, i) => {
      h.getCell(i + 1).value = label;
    });
    paintExcelHeader(h, 4);
    const allRows = [
      ...data.quy,
      ...data.thang,
      ...data.cacNam.map((row) => ({ ...row, nhan: `Năm ${row.nhan}` })),
    ];
    allRows.forEach((item, idx) => {
      r += 1;
      const row = sheet.getRow(r);
      row.getCell(1).value = item.nhan;
      paintExcelMoney(row.getCell(2), item.thu);
      paintExcelMoney(row.getCell(3), item.chi);
      paintExcelMoney(row.getCell(4), item.loi, { bold: true, profit: item.loi >= 0 });
      paintExcelStripe(row, 4, idx);
      if (item.nhan === "Tổng cộng") paintExcelTotal(row, 4);
    });
  }

  if (shouldInclude("nguoi")) writeUserYearSheet(wb.addWorksheet("Chu san"), "Thống kê theo Chủ sân và Năm", meta, data.chuSan);
  if (shouldInclude("khach")) writeUserYearSheet(wb.addWorksheet("Khach hang"), "Thống kê theo Khách hàng và Năm", meta, data.khach);

  if (shouldInclude("san")) {
    const sheet = wb.addWorksheet("San");
    autoWidth(sheet, [24, 30, 16, 16, 16, 16, 18]);
    let r = writeExcelBanner(sheet, `Thống kê theo Sân và Quý (${data.nam})`, meta, 7);
    r += 1;
    const h = sheet.getRow(r);
    ["Mã sân", "Sân", "Quý 1", "Quý 2", "Quý 3", "Quý 4", "Tổng"].forEach((label, i) => {
      h.getCell(i + 1).value = label;
    });
    paintExcelHeader(h, 7);
    data.san.dong.forEach((item, idx) => {
      r += 1;
      const row = sheet.getRow(r);
      row.getCell(1).value = item.id;
      row.getCell(2).value = item.ten;
      [...item.so, item.tong].forEach((val, i) => {
        paintExcelMoney(row.getCell(i + 3), val, { bold: i === 4 });
      });
      paintExcelStripe(row, 7, idx);
    });
    r += 1;
    const totalRow = sheet.getRow(r);
    totalRow.getCell(1).value = "";
    totalRow.getCell(2).value = data.san.tong.ten;
    [...data.san.tong.so, data.san.tong.tong].forEach((val, i) => {
      paintExcelMoney(totalRow.getCell(i + 3), val, { bold: true, profit: true });
    });
    paintExcelTotal(totalRow, 7);
  }

  await sendWorkbook(res, wb, "thong-ke.xlsx");
}

function writeUserYearSheet(sheet, title, meta, table) {
  const cols = 4 + table.namCot.length;
  autoWidth(sheet, [24, 26, 28, ...table.namCot.map(() => 16), 18]);
  let r = writeExcelBanner(sheet, title, meta, cols);
  r += 1;
  const h = sheet.getRow(r);
  ["Mã", "Tên", "Email", ...table.namCot.map((y) => `Năm ${y}`), "Tổng"].forEach((label, i) => {
    h.getCell(i + 1).value = label;
  });
  paintExcelHeader(h, cols);
  table.dong.forEach((item, idx) => {
    r += 1;
    const row = sheet.getRow(r);
    row.getCell(1).value = item.id || "";
    row.getCell(2).value = item.ten;
    row.getCell(3).value = item.phu || "";
    [...item.so, item.tong].forEach((val, i) => {
      paintExcelMoney(row.getCell(i + 4), val, { bold: i === table.namCot.length });
    });
    paintExcelStripe(row, cols, idx);
  });
  r += 1;
  const totalRow = sheet.getRow(r);
  totalRow.getCell(1).value = "";
  totalRow.getCell(2).value = table.tong.ten;
  totalRow.getCell(3).value = "";
  [...table.tong.so, table.tong.tong].forEach((val, i) => {
    paintExcelMoney(totalRow.getCell(i + 4), val, { bold: true, profit: true });
  });
  paintExcelTotal(totalRow, cols);
}

function exportPdf(res, data) {
  const facilityRows = data.san.dong
    .slice(0, PDF_MAX_FACILITIES)
    .map((row) => [row.ten, ...row.soText, row.tongText]);
  facilityRows.push([data.san.tong.ten, ...data.san.tong.soText, data.san.tong.tongText]);

  const ownerRows = data.chuSan.dong
    .slice(0, PDF_MAX_USERS)
    .map((row) => [row.ten, ...row.soText, row.tongText])
    .concat([[data.chuSan.tong.ten, ...data.chuSan.tong.soText, data.chuSan.tong.tongText]]);

  const customerRows = data.khach.dong
    .slice(0, PDF_MAX_USERS)
    .map((row) => [row.ten, ...row.soText, row.tongText])
    .concat([[data.khach.tong.ten, ...data.khach.tong.soText, data.khach.tong.tongText]]);

  exportReportPdf(res, "thong-ke.pdf", {
    layout: "landscape",
    title: "Báo cáo thống kê kinh doanh",
    subtitle: `Kỳ ${data.from} → ${data.to}  ·  Năm phân tích ${data.nam}`,
    meta: [
      ["Kỳ báo cáo", `${data.from} → ${data.to}`],
      ["Năm xem", String(data.nam)],
      ["Người xuất", data.nguoi || "Quản trị"],
      ["Xuất lúc", formatDateTime(data.luc || new Date())],
    ],
    cards: [
      { label: "SỐ HÓA ĐƠN", value: String(data.khoang.dem || 0) },
      { label: "TỔNG THU", value: data.khoang.thuText },
      { label: "TỔNG CHI", value: data.khoang.chiText },
      { label: "LỢI NHUẬN", value: data.khoang.loiText, profit: true },
    ],
    sections: [
      {
        title: `Theo quý năm ${data.nam}`,
        headers: ["Kỳ", "Tổng thu", "Tổng chi", "Lợi nhuận"],
        aligns: ["left", "right", "right", "right"],
        rows: data.quy.map((row) => [row.nhan, row.thuText, row.chiText, row.loiText]),
      },
      {
        title: `Theo sân và quý năm ${data.nam}`,
        headers: ["Sân", "Quý 1", "Quý 2", "Quý 3", "Quý 4", "Tổng"],
        aligns: ["left", "right", "right", "right", "right", "right"],
        rows: facilityRows,
      },
      {
        title: "So sánh các năm",
        headers: ["Năm", "Tổng thu", "Tổng chi", "Lợi nhuận"],
        aligns: ["left", "right", "right", "right"],
        highlightLastRow: false,
        rows: data.cacNam.map((row) => [row.nhan, row.thuText, row.chiText, row.loiText]),
      },
      {
        title: "Theo chủ sân và năm",
        headers: ["Chủ sân", ...data.chuSan.namCot.map(String), "Tổng"],
        aligns: ["left", "right", "right", "right", "right"],
        rows: ownerRows,
      },
      {
        title: "Theo khách hàng và năm",
        headers: ["Khách hàng", ...data.khach.namCot.map(String), "Tổng"],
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
