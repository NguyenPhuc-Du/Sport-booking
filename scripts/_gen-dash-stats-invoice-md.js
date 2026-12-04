/**
 * Generate docs/DASHBOARD-THONGKE-HOADON.md
 * Full controllers/services/middlewares/helpers for dashboard, stats, invoices
 * + bảng / comment giải thích ý nghĩa từng hàm (chỉ trong MD).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs", "DASHBOARD-THONGKE-HOADON.md");

/** @type {Record<string, { y: string, nhan: string, tra: string }>} */
const FN_META = {
  // —— Owner dashboard.controller ——
  "controllers/owner/dashboard.controller.js::index": {
    y: "Trang Owner Dashboard tổng quan: gọi getOverview rồi render KPI + biểu đồ.",
    nhan: "req, res (ownerId từ res.locals.user.id, range từ query)",
    tra: "render owner/pages/dashboard/index",
  },
  "controllers/owner/dashboard.controller.js::bookings": {
    y: "Trang danh sách mọi đơn đặt sân trong dashboard Owner.",
    nhan: "req, res (query filter/page)",
    tra: "render owner/pages/dashboard/bookings",
  },
  "controllers/owner/dashboard.controller.js::courts": {
    y: "Trang xếp hạng sân theo doanh thu.",
    nhan: "req, res",
    tra: "render owner/pages/dashboard/courts",
  },

  // —— Owner report.controller ——
  "controllers/owner/report.controller.js::index": {
    y: "Trang Báo cáo & Hóa đơn Owner; lỗi → flash + về dashboard.",
    nhan: "req, res (query kỳ/filter)",
    tra: "render reports hoặc redirect",
  },
  "controllers/owner/report.controller.js::exportExcel": {
    y: "Xuất Excel báo cáo (ép run=1 để luôn tính số liệu).",
    nhan: "req, res",
    tra: "file .xlsx download",
  },
  "controllers/owner/report.controller.js::exportPdf": {
    y: "Xuất PDF báo cáo (ép run=1).",
    nhan: "req, res",
    tra: "file .pdf download",
  },

  // —— Admin controllers ——
  "controllers/admin/platform-dashboard.controller.js::index": {
    y: "Trang Tổng quan sàn: cache SESSION_TTL rồi ledger.dashboard(range); lỗi → UI rỗng + loadError.",
    nhan: "req, res (query.range ∈ CHART_CODES)",
    tra: "render admin/pages/platform/dashboard",
  },
  "controllers/admin/analytics.controller.js::index": {
    y: "Trang Thống kê kinh doanh: chưa xem → skeleton; xem=1 → buildReport; dang=excel|pdf → export.",
    nhan: "req, res",
    tra: "render analytics hoặc stream file",
  },
  "controllers/admin/report.controller.js::lines": {
    y: "URL cũ — redirect sang /admin/commissions.",
    nhan: "req, res",
    tra: "redirect",
  },
  "controllers/admin/report.controller.js::reconcile": {
    y: "URL cũ đối soát — redirect tab đối soát commissions.",
    nhan: "req, res",
    tra: "redirect",
  },
  "controllers/admin/report.controller.js::report": {
    y: "URL cũ reports — redirect /admin/analytics.",
    nhan: "req, res",
    tra: "redirect",
  },

  // —— dashboard.service ——
  invalidateOwnerDashboard: {
    y: "Xóa cache overview/courts của 1 owner sau khi dữ liệu đổi.",
    nhan: "ownerId",
    tra: "void",
  },
  invalidateByFacilityId: {
    y: "Tìm owner của venue rồi invalidate cache dashboard của owner đó.",
    nhan: "facilityId",
    tra: "Promise<void>",
  },
  addDays: {
    y: "Cộng/trừ ngày trên chuỗi YYYY-MM-DD (timezone VN).",
    nhan: "dateStr, days",
    tra: "YYYY-MM-DD",
  },
  padDate: {
    y: "Ghép year/month/day thành YYYY-MM-DD có zero-pad.",
    nhan: "year, month, day",
    tra: "string ngày",
  },
  daysInMonth: {
    y: "Số ngày trong tháng (lịch).",
    nhan: "year, month",
    tra: "number",
  },
  eachDate: {
    y: "Liệt kê mọi ngày từ from → to (inclusive).",
    nhan: "from, to (YYYY-MM-DD)",
    tra: "string[]",
  },
  weekdayLabel: {
    y: "Nhãn thứ trong tuần tiếng Việt cho 1 ngày.",
    nhan: "dateStr",
    tra: "string (T2…CN)",
  },
  customerName: {
    y: "Tên khách từ booking (user populate hoặc snapshot).",
    nhan: "booking",
    tra: "string",
  },
  customerPhone: {
    y: "SĐT khách từ booking.",
    nhan: "booking",
    tra: "string",
  },
  mapBookingRow: {
    y: "Map Booking → row UI (giờ, tiền, sân, khách, status badge).",
    nhan: "booking",
    tra: "object row",
  },
  formatBookingTime: {
    y: "Chuỗi khung giờ hiển thị của 1 booking.",
    nhan: "booking",
    tra: "string",
  },
  hourOf: {
    y: "Lấy giờ (0–23) từ Date/string.",
    nhan: "value",
    tra: "number | null",
  },
  bookingHours: {
    y: "Số giờ thuê của booking (end − start).",
    nhan: "booking",
    tra: "number",
  },
  bookingHourList: {
    y: "Danh sách các giờ bị chiếm trong booking (cho peak).",
    nhan: "booking",
    tra: "number[]",
  },
  isPaid: {
    y: "Booking đã thanh toán? (status thuộc PAID).",
    nhan: "booking",
    tra: "boolean",
  },
  sumPaid: {
    y: "Cộng doanh thu các booking đã paid.",
    nhan: "bookings[]",
    tra: "number",
  },
  sumSales: {
    y: "Cộng doanh thu các sale đồ uống.",
    nhan: "sales[]",
    tra: "number",
  },
  changeNote: {
    y: "Chuỗi mô tả % thay đổi so với kỳ trước (↑/↓).",
    nhan: "current, previous, suffix",
    tra: "string note",
  },
  resolveRange: {
    y: "Đổi rangeKey (today/week/month/…) → { from, to, label } theo giờ VN.",
    nhan: "rangeKey",
    tra: "{ from, to, key, label, … }",
  },
  previousRange: {
    y: "Kỳ liền trước cùng độ dài để so sánh %.",
    nhan: "range, from",
    tra: "{ from, to }",
  },
  venueNameOf: {
    y: "Map venueId → tên cơ sở.",
    nhan: "venues[]",
    tra: "Map / object tên",
  },
  loadBookings: {
    y: "Query booking ACTIVE của các venue trong khoảng ngày (date/paidAt/createdAt).",
    nhan: "venueIds, from, to",
    tra: "Booking[] lean",
  },
  loadCourtsForVenues: {
    y: "Load danh sách sân thuộc các venue (phục vụ fill/ranking).",
    nhan: "venueIds, venues",
    tra: "court rows[]",
  },
  loadDrinkSales: {
    y: "Sale đồ uống đã paid theo paidAt trong kỳ.",
    nhan: "venueIds, from, to",
    tra: "Sale[]",
  },
  buildStats: {
    y: "Dựng 4 thẻ KPI: doanh thu, lượt đặt, lấp đầy, khách mới (+ % so kỳ trước).",
    nhan: "object bookings/sales/fill/customers…",
    tra: "stats cards[]",
  },
  nextMonthKey: {
    y: "Tháng kế tiếp dạng YYYY-MM.",
    nhan: "monthKey",
    tra: "string",
  },
  buildAmountSeries: {
    y: "Chuỗi điểm doanh thu theo ngày/tuần/tháng cho chart.",
    nhan: "entries, from, to, range",
    tra: "series[]",
  },
  bookingEffectiveDate: {
    y: "Ngày “ghi nhận” booking trong kỳ (ưu tiên paidAt/date trong [from,to]).",
    nhan: "booking, from, to",
    tra: "YYYY-MM-DD | null",
  },
  buildChartData: {
    y: "Biểu đồ doanh thu đặt sân theo thời gian.",
    nhan: "bookings, sales, from, to, range",
    tra: "chart payload",
  },
  buildDrinkChart: {
    y: "Biểu đồ doanh thu đồ uống (+ so với booking nếu cần).",
    nhan: "sales, bookings, from, to, range",
    tra: "chart payload",
  },
  peakFill: {
    y: "Tỷ lệ lấp đầy 1 khung giờ peak = giờ dùng / (sân × ngày).",
    nhan: "bookings, peak, activeCourts, dayCount",
    tra: "number %",
  },
  buildPeakData: {
    y: "Phân bố giờ cao điểm (histogram theo giờ).",
    nhan: "bookings, activeCourts, dayCount",
    tra: "peak chart data",
  },
  customerStats: {
    y: "Đếm khách mới vs khách cũ trong kỳ (dựa userId lần đầu xuất hiện).",
    nhan: "venueIds, bookings, from",
    tra: "{ newCustomers, returning, … }",
  },
  computeOverview: {
    y: "Tính full payload dashboard: load song song → stats + charts + peak + top.",
    nhan: "ownerId, rangeKey",
    tra: "overview object",
  },
  listAllBookings: {
    y: "List booking + đếm badge status + search + phân trang.",
    nhan: "ownerId, query",
    tra: "{ bookings, pagination, counts, … }",
  },
  computeCourtRevenue: {
    y: "Xếp hạng sân theo doanh thu/lấp đầy trong kỳ (không cache).",
    nhan: "ownerId, query",
    tra: "court ranking payload",
  },
  listCourtRevenue: {
    y: "Bọc computeCourtRevenue bằng memory-cache.",
    nhan: "ownerId, query",
    tra: "cached court ranking",
  },
  getOverview: {
    y: "Bọc computeOverview bằng memory-cache theo owner+range.",
    nhan: "ownerId, rangeKey",
    tra: "cached overview",
  },

  // —— report.service ——
  asObjectIds: {
    y: "Ép mảng id → ObjectId hợp lệ, bỏ trùng.",
    nhan: "ids[]",
    tra: "ObjectId[]",
  },
  facilityMatch: {
    y: "Điều kiện Mongo match facilityId cả ObjectId lẫn string.",
    nhan: "venueIds",
    tra: "{ $in: [...] }",
  },
  formatMoney: {
    y: "Format số tiền VND (bản local trong report.service).",
    nhan: "amount",
    tra: "string",
  },
  moneyRow: {
    y: "1 dòng thu/chi/lãi cho bảng tài chính.",
    nhan: "label, thu, chi",
    tra: "row object",
  },
  parseDateInput: {
    y: "Parse ngày từ query; endOfDay=true → 23:59:59.",
    nhan: "value, endOfDay?",
    tra: "Date | null",
  },
  defaultRange: {
    y: "Kỳ mặc định khi chưa chọn filter (tháng hiện tại).",
    nhan: "—",
    tra: "{ from, to, … }",
  },
  clampYear: {
    y: "Ép năm về khoảng hợp lệ.",
    nhan: "value, fallback",
    tra: "number year",
  },
  resolvePeriod: {
    y: "Đọc query → kỳ báo cáo (năm/quý/tháng/tùy chọn).",
    nhan: "query",
    tra: "period object",
  },
  normalizeFilter: {
    y: "Chuẩn hóa toàn bộ filter URL (venue, tiền, ngày, run…).",
    nhan: "query",
    tra: "filter object",
  },
  quarterOf: {
    y: "Quý 1–4 của 1 Date.",
    nhan: "date",
    tra: "1|2|3|4",
  },
  ownerScope: {
    y: "Lấy danh sách venueId thuộc owner (có thể lọc 1 venue).",
    nhan: "ownerId, venueId?",
    tra: "{ venueIds, venues, … }",
  },
  amountClause: {
    y: "Điều kiện Mongo theo khoảng tiền (min/max).",
    nhan: "filter",
    tra: "object clause | null",
  },
  applyAmountFilter: {
    y: "Lọc mảng invoice theo khoảng tiền (sau khi load).",
    nhan: "rows, filter",
    tra: "rows[]",
  },
  loadInvoices: {
    y: "Hóa đơn Owner = Booking paid + Sale paid (limit); tách thu sân/nước; gắn voucher & NV.",
    nhan: "venueIds, filter",
    tra: "invoice rows[]",
  },
  loadExpense: {
    y: "Tổng chi từ StockReceipt (đã nhận) trong kỳ.",
    nhan: "venueIds, filter",
    tra: "{ total, receiptCount }",
  },
  summarizeInvoiceBreakdown: {
    y: "Tóm tắt doanh thu sân/nước/voucher theo hóa đơn (có thể theo năm).",
    nhan: "invoices, year?",
    tra: "breakdown object",
  },
  buildQuarterMatrix: {
    y: "Ma trận thu/chi/lãi 4 quý của 1 năm.",
    nhan: "year, invoices, expensesByQuarter",
    tra: "matrix rows",
  },
  buildFocusedMatrix: {
    y: "Ma trận thu/chi khi filter hẹp (tháng/khoảng ngày).",
    nhan: "filter, invoices, expenseTotal, receiptCount?",
    tra: "matrix rows",
  },
  expensesByQuarter: {
    y: "Aggregate chi phí theo quý trong năm.",
    nhan: "venueIds, year",
    tra: "map quý → tiền",
  },
  groupByProduct: {
    y: "Gom doanh thu theo sản phẩm/đồ uống.",
    nhan: "invoices, year?",
    tra: "product rows[]",
  },
  groupCustomersPeriod: {
    y: "Top khách theo doanh thu trong kỳ.",
    nhan: "invoices",
    tra: "customer rows[]",
  },
  groupProductsPeriod: {
    y: "Top sản phẩm trong kỳ đang xem.",
    nhan: "invoices",
    tra: "product rows[]",
  },
  addDayBucket: {
    y: "Cộng tiền vào bucket ngày trong map năm→tháng→ngày.",
    nhan: "map, year, month, day, total",
    tra: "void (mutate map)",
  },
  sumDays: {
    y: "Cộng tiền các ngày fromDay→toDay trong 1 tháng.",
    nhan: "map, year, month, fromDay, toDay",
    tra: "number",
  },
  sumMonth: {
    y: "Tổng tiền 1 tháng trong map.",
    nhan: "map, year, month",
    tra: "number",
  },
  sumYear: {
    y: "Tổng tiền cả năm trong map.",
    nhan: "map, year",
    tra: "number",
  },
  withTotal: {
    y: "Thêm dòng Tổng cộng vào cuối bảng.",
    nhan: "rows[]",
    tra: "rows[] + total",
  },
  loadFinanceBoard: {
    y: "Bảng tài chính thu/chi theo ngày (aggregate) cho board báo cáo.",
    nhan: "venueIds, filter",
    tra: "{ title, rows, … }",
  },
  buildReport: {
    y: "Orchestration trang reports: !run → skeleton; run=1 → cache + invoices + expense + matrices.",
    nhan: "ownerId, query",
    tra: "payload cho reports.pug",
  },
  venueLabel: {
    y: "Nhãn cơ sở hiển thị trên export.",
    nhan: "data",
    tra: "string",
  },
  amountRangeLabel: {
    y: "Nhãn khoảng tiền đang filter.",
    nhan: "filter",
    tra: "string",
  },
  paintExcelHeader: {
    y: "Style hàng header Excel.",
    nhan: "row, cols",
    tra: "void",
  },
  paintExcelMoney: {
    y: "Format ô tiền Excel (đậm / màu lãi).",
    nhan: "cell, value, options?",
    tra: "void",
  },
  paintExcelStripe: {
    y: "Tô xen kẽ hàng Excel.",
    nhan: "row, cols, index",
    tra: "void",
  },
  paintExcelTotal: {
    y: "Style hàng tổng Excel.",
    nhan: "row, cols",
    tra: "void",
  },
  autoWidth: {
    y: "Set độ rộng cột Excel theo widths.",
    nhan: "sheet, widths",
    tra: "void",
  },
  writeExcelBanner: {
    y: "Viết tiêu đề + meta đầu sheet báo cáo.",
    nhan: "sheet, title, metaRows, colCount",
    tra: "void",
  },
  appendFinanceTable: {
    y: "Ghi 1 bảng tài chính vào sheet kể từ startRow.",
    nhan: "sheet, startRow, title, headers, rows",
    tra: "nextRow",
  },
  writeFinanceWorkbook: {
    y: "Tạo workbook Excel đầy đủ từ data báo cáo.",
    nhan: "data",
    tra: "ExcelJS Workbook",
  },
  exportExcel: {
    y: "Build report + workbook → buffer .xlsx cho Owner.",
    nhan: "ownerId, query",
    tra: "{ buffer, filename, contentType }",
  },
  pdfEnsureSpace: {
    y: "Nếu gần hết trang PDF thì addPage.",
    nhan: "doc, need?",
    tra: "void",
  },
  pdfSectionTitle: {
    y: "Vẽ tiêu đề section trên PDF.",
    nhan: "doc, left, width, title",
    tra: "void",
  },
  pdfTable: {
    y: "Vẽ bảng PDF (header + rows + align).",
    nhan: "doc, left, width, headers, rows, aligns",
    tra: "void",
  },
  exportPdf: {
    y: "Build report + PDFKit → buffer .pdf cho Owner.",
    nhan: "ownerId, query",
    tra: "{ buffer, filename, contentType }",
  },

  // —— analytics.service ——
  resolveGroupMode: {
    y: "Chế độ nhóm bảng analytics (quý/tháng/năm/user…).",
    nhan: "query",
    tra: "string mode",
  },
  buildThreeYears: {
    y: "Mảng 3 năm liền (năm chọn và 2 năm trước) cho cột so sánh.",
    nhan: "year",
    tra: "number[]",
  },
  "services/admin/analytics.service.js::resolvePeriod": {
    y: "Đọc query → kỳ thống kê Admin (năm/quý/tháng).",
    nhan: "query",
    tra: "period object",
  },
  "services/admin/analytics.service.js::buildReport": {
    y: "Orchestration analytics: cache + computeReport; forceRefresh khi lamMoi=1.",
    nhan: "query, forceRefresh",
    tra: "Promise payload UI",
  },
  computeReport: {
    y: "Tính toàn bộ bảng cashflow / user / facility / tháng từ repo aggregate.",
    nhan: "period",
    tra: "report data",
  },
  accumulateCashflow: {
    y: "Cộng dồn thu/chi vào 1 bucket theo type.",
    nhan: "bucket, type, amount",
    tra: "void",
  },
  buildCashflowRow: {
    y: "1 dòng cashflow (label, revenue, expense, profit).",
    nhan: "label, revenue, expense",
    tra: "row",
  },
  appendTotalRow: {
    y: "Thêm dòng tổng vào bảng analytics.",
    nhan: "rows",
    tra: "rows + total",
  },
  buildQuarterTable: {
    y: "Bảng 4 quý của 1 năm từ rows aggregate.",
    nhan: "rows, year",
    tra: "table",
  },
  buildYearTable: {
    y: "Bảng theo năm từ rows.",
    nhan: "rows, year",
    tra: "table",
  },
  summarizeRange: {
    y: "Tóm tắt tổng thu/chi/lãi của 1 tập rows.",
    nhan: "rows",
    tra: "summary object",
  },
  buildUserYearTable: {
    y: "Bảng doanh thu theo user × các năm.",
    nhan: "rows, fieldKey, yearCols, userMap",
    tra: "table",
  },
  buildFacilityQuarterTable: {
    y: "Bảng cơ sở × quý.",
    nhan: "rows",
    tra: "table",
  },
  buildMonthTable: {
    y: "Bảng 12 tháng của 1 năm.",
    nhan: "rows, year",
    tra: "table",
  },
  "services/admin/analytics.service.js::exportExcel": {
    y: "Xuất Excel analytics qua helpers/excel-export.",
    nhan: "res, data",
    tra: "stream response",
  },
  writeUserYearSheet: {
    y: "Ghi 1 sheet user×năm vào workbook analytics.",
    nhan: "sheet, title, meta, table",
    tra: "void",
  },
  "services/admin/analytics.service.js::exportPdf": {
    y: "Xuất PDF analytics qua pdf-receipt.exportReportPdf.",
    nhan: "res, data",
    tra: "stream response",
  },

  // —— analytics-repo ——
  aggregateByMonth: {
    y: "Aggregate Mongo doanh thu/chi theo tháng.",
    nhan: "period / filter",
    tra: "rows[]",
  },
  aggregateByUser: {
    y: "Aggregate theo user (chủ sân / khách tùy field).",
    nhan: "period",
    tra: "rows[]",
  },
  aggregateByFacility: {
    y: "Aggregate theo cơ sở (facility).",
    nhan: "period",
    tra: "rows[]",
  },
  aggregateByRange: {
    y: "Aggregate theo khoảng ngày tùy chọn.",
    nhan: "from, to / period",
    tra: "rows[]",
  },
  findUsersByIds: {
    y: "Load User theo danh sách id để gắn tên bảng.",
    nhan: "ids[]",
    tra: "User[] / Map",
  },

  // —— ledger (dashboard-related + note others) ——
  nextCode: {
    y: "Sinh mã bút toán ledger tiếp theo.",
    nhan: "—",
    tra: "string code",
  },
  appendLine: {
    y: "Ghi 1 dòng sổ cái (ledger entry).",
    nhan: "input",
    tra: "created line",
  },
  recordPaidBooking: {
    y: "Khi booking thanh toán → ghi các dòng ledger (GMV/hoa hồng…).",
    nhan: "booking",
    tra: "Promise",
  },
  recordPaidSale: {
    y: "Khi sale thanh toán → ghi ledger.",
    nhan: "sale, fallbackOwnerId?",
    tra: "Promise",
  },
  recordRefund: {
    y: "Ghi hoàn tiền / đảo bút toán booking.",
    nhan: "booking, options?",
    tra: "Promise",
  },
  marksOf: {
    y: "Đánh dấu void/settled trên tập dòng ledger.",
    nhan: "lines",
    tra: "marks map",
  },
  isVoid: {
    y: "Dòng đã void?",
    nhan: "row, marks",
    tra: "boolean",
  },
  isSettled: {
    y: "Dòng đã đối soát/settled?",
    nhan: "row, marks",
    tra: "boolean",
  },
  netPaymentAmount: {
    y: "Số tiền thanh toán net sau void.",
    nhan: "row, marks",
    tra: "number",
  },
  netPaymentEffect: {
    y: "Hiệu ứng dòng tiền net (+/−).",
    nhan: "row, marks",
    tra: "number",
  },
  netCommissionAmount: {
    y: "Hoa hồng net của dòng.",
    nhan: "row, marks",
    tra: "number",
  },
  commissionState: {
    y: "Trạng thái hoa hồng (open/settled/void…).",
    nhan: "row, marks",
    tra: "string state",
  },
  bookingStatusMap: {
    y: "Map bookingId → status hiện tại.",
    nhan: "bookingIds",
    tra: "Map",
  },
  ownerPosition: {
    y: "Vị thế công nợ / số dư owner trên sổ.",
    nhan: "ownerId",
    tra: "position object",
  },
  paymentAlerts: {
    y: "Cảnh báo thanh toán bất thường cho dashboard admin.",
    nhan: "—",
    tra: "alerts[]",
  },
  presentTopFees: {
    y: "Format danh sách top phí/hoa hồng cho UI dashboard.",
    nhan: "rows",
    tra: "present rows[]",
  },
  countOf: {
    y: "Đếm phần tử theo field trong list.",
    nhan: "list, field",
    tra: "number",
  },
  chartBuckets: {
    y: "Tạo các bucket thời gian rỗng theo range (day/week/…).",
    nhan: "range",
    tra: "buckets[]",
  },
  paintBuckets: {
    y: "Đổ số liệu rows vào buckets chart.",
    nhan: "buckets, rows",
    tra: "buckets đã tô",
  },
  dashboard: {
    y: "**Trang Admin Platform Dashboard:** cards KPI + chart + topFees từ ledger/booking/payout.",
    nhan: "range (day|week|month|…)",
    tra: "{ cards, chart, charts, topFees, … }",
  },
  linesForOwner: {
    y: "Lấy dòng sổ của 1 owner trong khoảng ngày (commissions — không phải UI dashboard).",
    nhan: "ownerId, from, to",
    tra: "lines[]",
  },
  readQuery: {
    y: "Đọc query list ledger.",
    nhan: "query",
    tra: "normalized query",
  },
  dayOrNull: {
    y: "Parse ngày hoặc null.",
    nhan: "value",
    tra: "Date|null",
  },
  buildFilter: {
    y: "Filter Mongo cho list ledger.",
    nhan: "input",
    tra: "filter",
  },
  clockOf: {
    y: "Format đồng hồ/thời điểm dòng sổ.",
    nhan: "value",
    tra: "string",
  },
  flowOf: {
    y: "Nhãn chiều dòng tiền từ effect.",
    nhan: "effect",
    tra: "string",
  },
  presentLine: {
    y: "Map dòng ledger → object hiển thị UI.",
    nhan: "row",
    tra: "present object",
  },
  summarize: {
    y: "Tóm tắt tổng theo filter ledger.",
    nhan: "filter",
    tra: "summary",
  },
  loadLines: {
    y: "Load danh sách dòng sổ theo filter.",
    nhan: "filter",
    tra: "lines[]",
  },
  list: {
    y: "API list ledger có phân trang/filter (trang commissions).",
    nhan: "query",
    tra: "list payload",
  },
  csvCell: {
    y: "Escape 1 ô CSV.",
    nhan: "value",
    tra: "string",
  },
  csv: {
    y: "Xuất CSV sổ cái.",
    nhan: "query",
    tra: "csv string / buffer",
  },
  adjust: {
    y: "Bút toán điều chỉnh thủ công (admin).",
    nhan: "actorId, body, ip",
    tra: "created adjust line",
  },

  // —— admin-cache ——
  fullKey: {
    y: "Ghép namespace + key cache admin.",
    nhan: "key",
    tra: "string full key",
  },
  touch: {
    y: "Cập nhật lastAccess để LRU/trim.",
    nhan: "entry",
    tra: "void",
  },
  trim: {
    y: "Xóa entry cũ khi cache quá lớn.",
    nhan: "—",
    tra: "void",
  },
  save: {
    y: "Ghi entry vào store kèm fresh/stale TTL.",
    nhan: "key, value",
    tra: "void",
  },
  loadOnce: {
    y: "Chạy loader 1 lần, chống stampede bằng pending.",
    nhan: "key, loader",
    tra: "Promise<data>",
  },
  refreshInBackground: {
    y: "SWR: làm mới cache nền khi đang stale.",
    nhan: "key, loader",
    tra: "void",
  },
  "services/admin/admin-cache.js::remember": {
    y: "Cache SWR admin: fresh trả ngay; stale trả cũ + refresh nền; miss load.",
    nhan: "key, ttlMs, loader",
    tra: "Promise<data>",
  },
  getCachedAt: {
    y: "Thời điểm cache được ghi (hiển thị “cập nhật lúc”).",
    nhan: "key",
    tra: "Date|number|null",
  },
  forget: {
    y: "Xóa 1 key hoặc theo prefix (admin-cache).",
    nhan: "key/prefix",
    tra: "void",
  },
  clearCache: {
    y: "Xóa toàn bộ / nhóm cache admin liên quan ledger.",
    nhan: "— / pattern",
    tra: "void",
  },

  // —— memory-cache ——
  read: {
    y: "Đọc cache owner; hết hạn → undefined.",
    nhan: "key",
    tra: "value | undefined",
  },
  clone: {
    y: "JSON deep clone tránh mutate object trong cache.",
    nhan: "value",
    tra: "clone",
  },
  "helpers/memory-cache.js::remember": {
    y: "Cache TTL Owner: hit → clone; miss → loader; pending chống stampede.",
    nhan: "key, ttlMs, loader",
    tra: "Promise<data>",
  },
  "helpers/memory-cache.js::forget": {
    y: "Xóa mọi key bắt đầu bằng prefix (owner dash).",
    nhan: "prefix",
    tra: "void",
  },
  clearCatalog: {
    y: "Xóa cache danh mục/sân khi sửa venue/court/giá.",
    nhan: "—",
    tra: "void",
  },

  // —— pagination ——
  paginate: {
    y: "Tính currentPage / totalPage / skipPage từ query + tổng bản ghi (Owner bookings).",
    nhan: "objectPagination, query, countPage",
    tra: "objectPagination đã gắn field",
  },

  // —— query-filter ——
  escapeRegex: {
    y: "Escape ký tự đặc biệt trước khi đưa vào RegExp search.",
    nhan: "value",
    tra: "string",
  },
  objectIds: {
    y: "Lọc id hợp lệ → ObjectId[], bỏ trùng.",
    nhan: "ids[]",
    tra: "ObjectId[]",
  },
  moneyAmount: {
    y: "Ép giá trị tiền về number an toàn.",
    nhan: "value",
    tra: "number|null",
  },
  applyRange: {
    y: "Gắn điều kiện khoảng ngày vào filter Mongo.",
    nhan: "filter, from, to, field?",
    tra: "filter (mutate/return)",
  },
  applyAmountRange: {
    y: "Gắn điều kiện min/max tiền vào filter.",
    nhan: "filter, min, max, field?",
    tra: "filter",
  },
  applyDateAndAmount: {
    y: "Gắn cả ngày và tiền vào filter.",
    nhan: "filter, options",
    tra: "filter",
  },
  applyVenue: {
    y: "Gắn điều kiện venue/facility vào filter.",
    nhan: "filter, venueIds",
    tra: "filter",
  },
  listDocs: {
    y: "find + lean tiện dụng theo filter.",
    nhan: "model, filter, options?",
    tra: "docs[]",
  },
  sumAmount: {
    y: "Aggregate $sum một field tiền.",
    nhan: "model, filter, field?",
    tra: "number",
  },
  findByVenue: {
    y: "Helper find theo venueIds + options.",
    nhan: "model, venueIds, options?",
    tra: "docs[]",
  },

  // —— format ——
  isValidIsoDate: {
    y: "Chuỗi có phải ngày ISO YYYY-MM-DD hợp lệ?",
    nhan: "value",
    tra: "boolean",
  },
  formatVnd: {
    y: "Format VND có ký hiệu ₫.",
    nhan: "amount",
    tra: "string",
  },
  formatCurrency: {
    y: "Format tiền theo locale/currency.",
    nhan: "amount, currency?",
    tra: "string",
  },
  "helpers/format.js::formatMoney": {
    y: "Format tiền dùng trên Owner Dashboard.",
    nhan: "amount",
    tra: "string",
  },
  percentLabel: {
    y: "Nhãn phần trăm (vd. 12,5%).",
    nhan: "value",
    tra: "string",
  },
  formatIsoDate: {
    y: "Date → YYYY-MM-DD.",
    nhan: "date",
    tra: "string",
  },
  toVietnamIsoDate: {
    y: "Đổi sang ngày ISO theo múi giờ Việt Nam.",
    nhan: "date",
    tra: "YYYY-MM-DD",
  },
  parseBoundaryDate: {
    y: "Parse biên ngày (đầu/cuối) từ input.",
    nhan: "value, end?",
    tra: "Date|null",
  },
  parseUtcDateInput: {
    y: "Parse input ngày theo UTC.",
    nhan: "value",
    tra: "Date|null",
  },
  formatDate: {
    y: "Format ngày hiển thị VN.",
    nhan: "date",
    tra: "string",
  },
  formatDateTime: {
    y: "Format ngày+giờ.",
    nhan: "date",
    tra: "string",
  },
  formatDateTimeParts: {
    y: "Tách phần ngày/giờ để UI.",
    nhan: "date",
    tra: "{ date, time, … }",
  },
  formatShortDateTime: {
    y: "Ngày giờ ngắn.",
    nhan: "date",
    tra: "string",
  },
  formatDateTimeLocal: {
    y: "Giá trị cho input datetime-local.",
    nhan: "date",
    tra: "string",
  },
  formatRelativeTime: {
    y: "Thời gian tương đối (\"3 phút trước\").",
    nhan: "date",
    tra: "string",
  },
  shortenCode: {
    y: "Rút gọn mã dài để hiển thị.",
    nhan: "code, len?",
    tra: "string",
  },

  // —— excel-export ——
  isMoneyColumn: {
    y: "Cột có phải cột tiền? (để format).",
    nhan: "header/key",
    tra: "boolean",
  },
  "helpers/excel-export.js::paintExcelHeader": {
    y: "Style header sheet (Admin Analytics).",
    nhan: "row, cols",
    tra: "void",
  },
  "helpers/excel-export.js::paintExcelMoney": {
    y: "Format ô tiền (Admin).",
    nhan: "cell, value, options?",
    tra: "void",
  },
  "helpers/excel-export.js::paintExcelStripe": {
    y: "Sọc zebra hàng (Admin).",
    nhan: "row, cols, index",
    tra: "void",
  },
  "helpers/excel-export.js::paintExcelTotal": {
    y: "Style hàng tổng (Admin).",
    nhan: "row, cols",
    tra: "void",
  },
  "helpers/excel-export.js::autoWidth": {
    y: "Auto width cột (Admin).",
    nhan: "sheet, widths",
    tra: "void",
  },
  "helpers/excel-export.js::writeExcelBanner": {
    y: "Banner tiêu đề sheet analytics.",
    nhan: "sheet, title, metaRows, colCount",
    tra: "void",
  },
  sendWorkbook: {
    y: "Gửi workbook Excel ra HTTP response.",
    nhan: "res, workbook, filename",
    tra: "Promise/stream",
  },
  downloadExcel: {
    y: "API cao: dựng workbook từ sheets config rồi download.",
    nhan: "res, config",
    tra: "Promise",
  },
  readExcelRows: {
    y: "Đọc rows từ file Excel (import — ít dùng analytics).",
    nhan: "buffer/path",
    tra: "rows[]",
  },

  // —— pdf-receipt ——
  exportReceiptPdf: {
    y: "Xuất PDF hóa đơn/receipt khách (app) — không phải analytics.",
    nhan: "res, receipt data",
    tra: "PDF response",
  },
  drawHeader: {
    y: "Vẽ header PDF receipt.",
    nhan: "doc, data",
    tra: "void",
  },
  drawInfoPairs: {
    y: "Vẽ các cặp nhãn–giá trị info receipt.",
    nhan: "doc, pairs",
    tra: "void",
  },
  drawLineItems: {
    y: "Vẽ danh sách món trên receipt.",
    nhan: "doc, items",
    tra: "void",
  },
  drawTotals: {
    y: "Vẽ khối tổng tiền receipt.",
    nhan: "doc, totals",
    tra: "void",
  },
  drawFooter: {
    y: "Footer PDF receipt.",
    nhan: "doc, data",
    tra: "void",
  },
  "helpers/pdf-receipt.js::pdfEnsureSpace": {
    y: "Sang trang nếu hết chỗ (PDF report).",
    nhan: "doc, need?",
    tra: "void",
  },
  "helpers/pdf-receipt.js::pdfSectionTitle": {
    y: "Tiêu đề section PDF report.",
    nhan: "doc, …",
    tra: "void",
  },
  "helpers/pdf-receipt.js::pdfTable": {
    y: "Bảng PDF report.",
    nhan: "doc, …",
    tra: "void",
  },
  renderReportDocument: {
    y: "Render toàn bộ document PDF báo cáo analytics vào doc.",
    nhan: "doc, report",
    tra: "void",
  },
  buildReportPdfBuffer: {
    y: "Tạo Buffer PDF báo cáo (không gắn res).",
    nhan: "report",
    tra: "Promise<Buffer>",
  },
  exportReportPdf: {
    y: "**Admin Analytics:** xuất PDF báo cáo thống kê ra response.",
    nhan: "res, fileName, report",
    tra: "PDF download",
  },

  asyncHandler: {
    y: "Bọc async route: reject → next(err), tránh UnhandledPromiseRejection.",
    nhan: "handler(req,res,next)",
    tra: "middleware function",
  },

  // —— middlewares ——
  requireAuth: {
    y: "Bắt buộc đăng nhập Owner/user; gắn res.locals.user hoặc redirect login.",
    nhan: "req, res, next",
    tra: "next() hoặc redirect",
  },
  resolveActiveMenu: {
    y: "Xác định mục menu Owner đang active theo path.",
    nhan: "path / req",
    tra: "menu key",
  },
  "middlewares/owner/locals.middleware.js::middleware": {
    y: "Gắn prefixOwner, menu, user locals cho layout Owner (dashboard + reports).",
    nhan: "req, res, next",
    tra: "next()",
  },
  clear: {
    y: "Xóa cookie/session admin khi auth fail.",
    nhan: "res",
    tra: "void",
  },
  send401: {
    y: "Trả 401 / redirect login admin.",
    nhan: "req, res",
    tra: "response",
  },
  "middlewares/admin/authenticate.middleware.js::middleware": {
    y: "Xác thực session admin; gắn req.user hoặc 401.",
    nhan: "req, res, next",
    tra: "next() hoặc 401",
  },
  authorize: {
    y: "Factory: trả middleware kiểm tra 1 permission (vd dashboard:view, commission:report).",
    nhan: "permissionCode",
    tra: "middleware(req,res,next)",
  },
  "middlewares/admin/load-access.middleware.js::middleware": {
    y: "Load RBAC + menu admin → res.locals.can / menu.",
    nhan: "req, res, next",
    tra: "next()",
  },
  "middlewares/admin/locals.middleware.js::middleware": {
    y: "Locals layout admin + gắn CSRF token.",
    nhan: "req, res, next",
    tra: "next()",
  },
  "middlewares/admin/require-admin.middleware.js::middleware": {
    y: "Chỉ cho account có permissions vào console; không → 403.",
    nhan: "req, res, next",
    tra: "next() hoặc 403",
  },
  attachCsrfToken: {
    y: "Tạo/gắn CSRF token vào locals + cookie.",
    nhan: "req, res, next",
    tra: "next()",
  },
  verifyCsrfToken: {
    y: "Verify CSRF trên POST/PUT/DELETE admin.",
    nhan: "req, res, next",
    tra: "next() hoặc 403",
  },
  attachDbTimingListener: {
    y: "Lắng nghe timing query Mongo cho log admin.",
    nhan: "—",
    tra: "void",
  },
  requestTimingMiddleware: {
    y: "Đo thời gian xử lý request /admin (debug perf).",
    nhan: "req, res, next",
    tra: "next()",
  },
};

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
}

function findFunctions(lines, fileRel) {
  const fns = [];
  const startRe =
    /^(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(|^(?:const|let|var)\s+([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?(?:function\s*\(|\([^)]*\)\s*=>|[A-Za-z0-9_]+\s*=>)/;
  const asyncHandlerRe = /^(?:const|let|var)\s+([A-Za-z0-9_]+)\s*=\s*asyncHandler\s*\(/;
  const exportAssignRe = /^module\.exports\.([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?(?:\(|function|asyncHandler)/;
  const exportArrowRe = /^module\.exports\s*=\s*(?:async\s*)?\(/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let name = null;
    let m = line.match(startRe);
    if (m) name = m[1] || m[2];
    if (!name) {
      m = line.match(asyncHandlerRe);
      if (m) name = m[1];
    }
    if (!name) {
      m = line.match(exportAssignRe);
      if (m) name = m[1];
    }
    if (!name && exportArrowRe.test(line)) {
      if (fileRel.includes("pagination")) name = "paginate";
      else name = "middleware";
    }
    if (!name) continue;

    let depth = 0;
    let started = false;
    let end = i;
    for (let j = i; j < lines.length; j++) {
      const s = lines[j];
      for (const ch of s) {
        if (ch === "{") {
          depth++;
          started = true;
        } else if (ch === "}") depth--;
      }
      if (!started && /=>/.test(line) && !line.includes("{")) {
        end = i;
        break;
      }
      if (started && depth === 0) {
        end = j;
        break;
      }
      end = j;
    }
    fns.push({ name, start: i, end });
  }
  return fns;
}

function metaFor(name, fileRel) {
  const keyed = FN_META[`${fileRel}::${name}`];
  if (keyed) return keyed;
  if (FN_META[name]) return FN_META[name];
  return {
    y: "Xem phần code bên dưới (chưa có mô tả riêng).",
    nhan: "xem chữ ký hàm",
    tra: "xem return",
  };
}

function annotateSource(lines, fns, fileRel) {
  const inserts = new Map(); // line index → comment lines before
  for (const fn of fns) {
    const meta = metaFor(fn.name, fileRel);
    const block = [
      `// === ${fn.name} ===`,
      `// Ý nghĩa: ${meta.y}`,
      `// Nhận: ${meta.nhan}`,
      `// Trả: ${meta.tra}`,
    ];
    inserts.set(fn.start, block);
  }
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (inserts.has(i)) out.push(...inserts.get(i));
    out.push(lines[i]);
  }
  return out.join("\n").trimEnd();
}

function fnTable(fns, fileRel) {
  if (!fns.length) return "_Không tách được hàm top-level (xem source)._\n";
  let t =
    "| Hàm | Dòng | Ý nghĩa | Nhận | Trả |\n|---|---|---|---|---|\n";
  for (const fn of fns) {
    const meta = metaFor(fn.name, fileRel);
    const y = meta.y.replace(/\|/g, "\\|");
    const nhan = meta.nhan.replace(/\|/g, "\\|");
    const tra = meta.tra.replace(/\|/g, "\\|");
    t += `| \`${fn.name}\` | ${fn.start + 1}–${fn.end + 1} | ${y} | ${nhan} | ${tra} |\n`;
  }
  return t + "\n";
}

function fileSection(relPath, note = "") {
  const code = read(relPath);
  const lines = code.split("\n");
  const fns = findFunctions(lines, relPath);
  const head = note ? `> ${note}\n\n` : "";
  const table = fnTable(fns, relPath);
  const annotated = annotateSource(lines, fns, relPath);
  return (
    `${head}` +
    `#### Bảng giải thích hàm — \`${relPath}\`\n\n` +
    table +
    `<details>\n<summary><code>${relPath}</code> (${lines.length} dòng, ${fns.length} hàm) — full source + comment ý nghĩa từng hàm</summary>\n\n` +
    "```js\n" +
    annotated +
    "\n```\n\n</details>\n"
  );
}

const md = [];

md.push(`# Dashboard · Thống kê · Hóa đơn — Controllers / Services / Middlewares / Helpers

> Gom **toàn bộ** code liên quan dashboard, thống kê, báo cáo/hóa đơn (Owner + Admin).
> Mỗi file có **bảng ý nghĩa từng hàm** (Nhận / Trả) và khối source đã gắn \`// === tên ===\` + chú thích — **chỉ trong MD**, không sửa code gốc.

Ngày tạo: ${new Date().toISOString().slice(0, 10)}

---

## Mục lục

1. [Bản đồ trang → file](#1-bản-đồ-trang--file)
2. [Owner — Dashboard tổng quan](#2-owner--dashboard-tổng-quan)
3. [Owner — Báo cáo / Hóa đơn](#3-owner--báo-cáo--hóa-đơn)
4. [Admin — Platform Dashboard](#4-admin--platform-dashboard)
5. [Admin — Analytics / Thống kê](#5-admin--analytics--thống-kê)
6. [Admin — Report cũ (redirect)](#6-admin--report-cũ-redirect)
7. [Helpers dùng chung](#7-helpers-dùng-chung)
8. [Middlewares theo khu vực](#8-middlewares-theo-khu-vực)
9. [Routes mount](#9-routes-mount)

---

## 1. Bản đồ trang → file

| Trang (UI) | URL | Controller | Service | Cache / Helper chính | Middleware |
|---|---|---|---|---|---|
| Owner Dashboard | \`/owner/dashboard\` | \`dashboard.controller\` | \`dashboard.service\` | memory-cache, pagination, query-filter, format | requireAuth, owner/locals |
| Owner Bookings | \`/owner/dashboard/bookings\` | \`bookings\` | \`listAllBookings\` | memory-cache, pagination | như trên |
| Owner Court revenue | \`/owner/dashboard/courts\` | \`courts\` | \`listCourtRevenue\` | memory-cache | như trên |
| Owner Báo cáo / Hóa đơn | \`/owner/dashboard/reports\` | \`report.controller\` | \`report.service\` | memory-cache; ExcelJS/PDFKit trong service | như trên |
| Owner Export Excel/PDF | \`.../export.xlsx\|pdf\` | \`exportExcel\` / \`exportPdf\` | cùng tên trong report.service | — | như trên |
| Admin Platform Dashboard | \`/admin/dashboard\` | \`platform-dashboard.controller\` | \`ledger.dashboard\` | admin-cache | auth → access → authorize(\`dashboard:view\`) |
| Admin Analytics | \`/admin/analytics\`, \`/thong-ke\` | \`analytics.controller\` | analytics.service + analytics-repo | admin-cache; excel-export; exportReportPdf | authorize(\`commission:report\`) |
| Admin Reports (cũ) | \`/admin/reports\` | \`report.controller.report\` | redirect → analytics | — | authorize(\`commission:report\`) |

### Phân loại nhanh

| Vai trò | Thuộc về |
|---|---|
| **Dashboard Owner** | KPI, biểu đồ, peak, khách mới/cũ |
| **Hóa đơn / Báo cáo Owner** | Booking+Sale = hóa đơn; StockReceipt = chi; export |
| **Dashboard Admin** | KPI sàn + chart từ ledger |
| **Thống kê Admin** | Cashflow đa năm, user/facility, export |

---

## 2. Owner — Dashboard tổng quan

**URL:** \`/owner/dashboard\`, \`/bookings\`, \`/courts\`  
**Luồng:** \`requireAuth\` → \`localsOwner\` → \`dashboard.controller\` → \`dashboard.service\` → helpers

`);

md.push("### Route\n\n");
md.push(
  fileSection(
    "routes/owner/dashboard.route.js",
    "Mount Owner Dashboard + Reports trên cùng router."
  )
);
md.push("\n### Controller\n\n");
md.push(
  fileSection(
    "controllers/owner/dashboard.controller.js",
    "Thin controller — 3 handler cho 3 trang con."
  )
);
md.push("\n### Service\n\n");
md.push(
  fileSection(
    "services/owner/dashboard.service.js",
    "Toàn bộ business logic thống kê Owner Dashboard."
  )
);

md.push(`---

## 3. Owner — Báo cáo / Hóa đơn

**URL:** \`/owner/dashboard/reports\` (+ export)  
**Hóa đơn** = Booking paid + Sale paid; **Chi** = StockReceipt.

`);
md.push("### Controller\n\n");
md.push(
  fileSection(
    "controllers/owner/report.controller.js",
    "Trang Owner Báo cáo/Hóa đơn — không phải Admin Analytics."
  )
);
md.push("\n### Service\n\n");
md.push(
  fileSection(
    "services/owner/report.service.js",
    "Logic hóa đơn + ma trận + export Excel/PDF (inline ExcelJS/PDFKit)."
  )
);

md.push(`---

## 4. Admin — Platform Dashboard

**URL:** \`/admin/dashboard\` · quyền \`dashboard:view\`  
**Service chính:** \`ledger.dashboard(range)\` (+ chartBuckets/paintBuckets…). Các hàm \`list\`/\`csv\`/\`adjust\`/\`recordPaid*\` thuộc hoa hồng/sổ cái, không phải UI dashboard.

`);
md.push("### Route\n\n");
md.push(fileSection("routes/admin/platform-dashboard.route.js"));
md.push("\n### Controller\n\n");
md.push(
  fileSection(
    "controllers/admin/platform-dashboard.controller.js",
    "Thuộc /admin/dashboard."
  )
);
md.push("\n### Service ledger (full)\n\n");
md.push(
  fileSection(
    "services/admin/ledger.service.js",
    "File dùng chung. Trang dashboard chỉ cần dashboard() + helpers chart/alerts."
  )
);
md.push("\n### Admin cache\n\n");
md.push(
  fileSection(
    "services/admin/admin-cache.js",
    "SWR cache cho Platform Dashboard + Analytics. Không merge với memory-cache."
  )
);

md.push(`---

## 5. Admin — Analytics / Thống kê

**URL:** \`/admin/analytics\`, \`/admin/thong-ke\` · quyền \`commission:report\`

`);
md.push("### Route\n\n");
md.push(
  fileSection(
    "routes/admin/analytics.route.js",
    "Cũng mount tại /admin/thong-ke."
  )
);
md.push("\n### Controller\n\n");
md.push(
  fileSection(
    "controllers/admin/analytics.controller.js",
    "Trang Admin Thống kê."
  )
);
md.push("\n### Service\n\n");
md.push(
  fileSection(
    "services/admin/analytics.service.js",
    "Khác hoàn toàn Owner report.service."
  )
);
md.push("\n### Repo\n\n");
md.push(
  fileSection(
    "services/admin/analytics-repo.js",
    "Aggregate Mongo cho analytics.service."
  )
);

md.push(`---

## 6. Admin — Report cũ (redirect)

Chỉ giữ URL cũ — không còn business logic thống kê.

`);
md.push(fileSection("routes/admin/report.route.js"));
md.push("\n");
md.push(
  fileSection(
    "controllers/admin/report.controller.js",
    "Chỉ redirect."
  )
);

md.push(`---

## 7. Helpers dùng chung

| Helper | Owner Dash | Owner Hóa đơn | Admin Platform | Admin Analytics |
|---|:-:|:-:|:-:|:-:|
| memory-cache | ✓ | ✓ | | |
| pagination | ✓ | | | |
| query-filter | ✓ | (bản local trong report.service) | | |
| format | ✓ | | | ✓ |
| excel-export | | | | ✓ |
| pdf-receipt (\`exportReportPdf\`) | | | | ✓ |
| async-handler | | | ✓ | ✓ |
| admin-cache | | | ✓ | ✓ |

`);

const helpers = [
  ["helpers/memory-cache.js", "Cache TTL Owner Dashboard + Hóa đơn."],
  ["helpers/pagination.js", "Phân trang list bookings Owner Dashboard."],
  ["helpers/query-filter.js", "asObjectIds / facilityMatch / escapeRegex cho Owner Dash."],
  ["helpers/format.js", "formatMoney, toVietnamIsoDate — Owner Dash + Admin Analytics."],
  ["helpers/excel-export.js", "Chỉ Admin Analytics export Excel."],
  [
    "helpers/pdf-receipt.js",
    "Phần lớn là PDF receipt app; Analytics chỉ dùng exportReportPdf.",
  ],
  ["helpers/async-handler.js", "Admin analytics.controller."],
  [
    "middlewares/admin/async-handler.js",
    "Re-export — platform-dashboard.controller require bản này.",
  ],
];
for (const [relPath, note] of helpers) {
  md.push(`### \`${relPath}\`\n\n`);
  md.push(fileSection(relPath, note));
  md.push("\n");
}

md.push(`---

## 8. Middlewares theo khu vực

### Owner

`);
md.push(
  fileSection(
    "middlewares/auth.middleware.js",
    "Pipeline Owner Dashboard + Reports."
  )
);
md.push("\n");
md.push(
  fileSection(
    "middlewares/owner/locals.middleware.js",
    "Locals layout Owner."
  )
);

md.push(`
### Admin

`);

const adminMws = [
  ["middlewares/admin/timing.middleware.js", "Mọi request /admin."],
  ["middlewares/admin/locals.middleware.js", "Layout locals + CSRF attach."],
  ["middlewares/admin/authenticate.middleware.js", "Session admin."],
  ["middlewares/admin/load-access.middleware.js", "RBAC + menu."],
  ["middlewares/admin/require-admin.middleware.js", "Chặn non-console."],
  ["middlewares/admin/csrf.middleware.js", "CSRF."],
  [
    "middlewares/admin/authorize.middleware.js",
    "authorize('dashboard:view') / authorize('commission:report').",
  ],
];
for (const [relPath, note] of adminMws) {
  md.push(`### \`${relPath}\`\n\n`);
  md.push(fileSection(relPath, note));
  md.push("\n");
}

md.push(`---

## 9. Routes mount

### Owner

\`\`\`js
app.use(PATH, authMiddleware.requireAuth);
// check role OWNER
app.use(PATH, localsOwner);
app.use(PATH + "/dashboard", dashboardRoutes);
// GET / | /bookings | /courts | /reports | export.xlsx | export.pdf
\`\`\`

### Admin

\`\`\`js
app.use(PATH + "/dashboard", dashboardRoutes);    // platform-dashboard
app.use(PATH + "/reports", reportRoutes.reports); // → redirect analytics
app.use(PATH + "/analytics", analyticsRoutes);
app.use(PATH + "/thong-ke", analyticsRoutes);
\`\`\`

---

## Phụ lục — Không thuộc nhóm này

| File | Lý do |
|---|---|
| commission.controller / account.controller | Hoa hồng / tài khoản — không phải trang dash/analytics chính |
| helpers/admin-pagination.js | List account/user, không dùng analytics |
| facility.service.js | Dependency lấy venue — không phải trang thống kê |

---

*Generated by \`scripts/_gen-dash-stats-invoice-md.js\` — comment giải thích chỉ nằm trong MD.*
`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, md.join(""), "utf8");
console.log("Wrote", OUT, "(" + Math.round(fs.statSync(OUT).size / 1024) + " KB)");
