# Hướng dẫn đọc luồng backend, truy vấn, cache và thống kê

> Phạm vi: đọc repository `NguyenPhuc-Du/Sport-booking`, nhánh `main`. Nội dung mô tả code hiện có và tách riêng phần **ĐỀ XUẤT**. Dự án dùng Express/Mongoose/MongoDB; các ví dụ SQL chỉ dùng để so sánh khái niệm, câu truy vấn thực tế là MongoDB query/aggregation.

## 1. Sơ đồ luồng tổng quan

```text
Trình duyệt / Android client
          │ HTTP (path, query/body, cookie/JWT)
          ▼
      Route (routes/...)
          │ middleware: auth, quyền, validate
          ▼
    Controller (controllers/...)
          │ đọc input, gọi hàm nghiệp vụ
          ▼
      Service (services/...)
          │ kiểm tra nghiệp vụ, chuẩn hóa lọc, tính toán/cache
          ▼
    Repository (repositories/...)
          │ Mongoose Model.find / aggregate / create / update...
          ▼
       MongoDB
          │ documents hoặc kết quả aggregate
          ▼
Repository → Service (tính DTO/tổng hợp) → Controller → Response
                                    HTML/Pug, JSON hoặc file Excel/PDF
```

Không phải mọi luồng đều đi qua từng lớp một cách tuyệt đối: một số service gọi trực tiếp method trên repository instance (ví dụ `Booking.find`) hoặc Model. Repository ở đây là lớp tiện ích bao Mongoose, không phải một máy chủ DB riêng.

### Khởi tạo ứng dụng và database

- `index.js:5` nạp `.env` bằng `dotenv`; `index.js:15-16` gọi `database.connect()`; `index.js:63-65` gắn route API/owner/admin.
- `config/database.js:18-44` định nghĩa `connect`; dòng chạy kết nối là `mongoose.connect(...)` tại `:37`.
- `.env.example:3` khai báo tên biến `MONGODB_URL` nhưng để trống. Code dùng `MONGODB_URL || DATABASE_URL`. Repository không cung cấp URL thật nên **không thể khẳng định host, database name, user hay mật khẩu cụ thể**.
- `mongoose.connect` tạo kết nối dùng chung cho process. Mongoose dùng connection pool để tái sử dụng socket thay vì mở TCP mới cho mỗi query. Code không cấu hình `maxPoolSize` trong phần được xem nên giới hạn pool phụ thuộc mặc định của phiên bản Mongoose/driver.
- Lưu ý trong chính `config/database.js:41-43`: lỗi kết nối chỉ được log và bị bắt, không làm `listen` dừng. Vì vậy app có thể khởi động dù DB chưa sẵn sàng; lỗi mới phát sinh ở request truy cập DB.

Chuỗi MongoDB thực tế chỉ có thể được mô tả theo dạng minh họa, không phải giá trị có trong repo:

```text
mongodb+srv://<user>:***@<cluster>/<database>?<options>
```

`mongodb+srv` là dạng DNS discovery cho MongoDB Atlas; `<user>` là tài khoản DB; `***` là mật khẩu đã che; `<cluster>` là host/cluster; `<database>` là database; phần `?<options>` có thể gồm tùy chọn kết nối. Ví dụ minh họa này **không khẳng định** dự án đang dùng Atlas hay URI dạng này. Hãy xem biến môi trường runtime để biết giá trị thật; không commit URL có credential.

### Hướng dẫn rủi ro injection

Các truy vấn hiện tại dùng Mongoose filter/aggregation object, không ghép chuỗi SQL. Điều đó giảm rủi ro SQL injection truyền thống, nhưng không đồng nghĩa miễn nhiễm NoSQL injection. Không nhận nguyên object filter, toán tử `$`, tên field, pipeline stage hoặc sort từ request rồi đưa thẳng vào Mongoose. Chuẩn hóa sang kiểu dữ liệu mong muốn, giới hạn field bằng whitelist, xác thực ObjectId/ngày/số, và dùng giá trị operator do server tạo. Với regex tìm kiếm, escape chuỗi người dùng; repo có `helpers/query-filter.js:4-6` làm việc này.

## 2. Ví dụ lần theo một chức năng thống kê

### 2.1 Admin: báo cáo thống kê kinh doanh

**Thứ tự gọi và dữ liệu đi qua**

1. `index.js:65` gọi `routeAdmin(app)`.
2. `routes/admin/index.route.js:41-51` gắn middleware đo thời gian, locals, xác thực, tải quyền, kiểm tra quyền admin và CSRF theo thứ tự. `:83` gắn module `/admin/analytics`; `:85` gắn bí danh `/admin/thong-ke`.
3. `routes/admin/analytics.route.js:7` nhận `GET /` và yêu cầu quyền `commission:report`, rồi gọi `controllers/admin/analytics.controller.js:index`.
4. Controller `controllers/admin/analytics.controller.js:4-25` đọc `req.query` (ví dụ `from`, `to`, `year`, `group`, `table`, `format`, `refresh`). Nếu chưa yêu cầu xem thì render giao diện; nếu có xem thì gọi `analyticsService.buildReport(...)`. Sau đó trả HTML hoặc xuất Excel/PDF.
5. Service `services/admin/analytics.service.js:51-62` chuẩn hóa kỳ, tạo cache key, gọi `remember`. `:64-119` chạy `computeReport`: gọi bốn aggregate song song, tính bảng tháng/quý/năm, tổng hợp người dùng/cơ sở và trả đối tượng báo cáo.
6. Repository `repositories/analytics.repository.js` dựng aggregation pipeline; các lời gọi đi tiếp qua `ledgerRepository` / `bookingRepository` (`repositories/ledger.repository.js:6-10`, `repositories/booking.repository.js:4-8`) đến `BaseRepository.aggregate` (`repositories/base.repository.js:70-72`) rồi Mongoose Model/MongoDB.
7. Kết quả quay về service để tính toán/format; controller trả Pug, Excel hoặc PDF.

### Truy vấn chính xác và ý nghĩa

Các vị trí dưới đây là nơi tạo/chạy operation Mongoose; thời điểm MongoDB thực thi thường là lúc query/aggregate được await trong service.

| Chức năng | File/dòng | Pipeline / tham số | Ý nghĩa |
|---|---|---|---|
| Cashflow theo tháng | `repositories/analytics.repository.js:8-27` | `$match`: `type in [payment, refund, withdrawal]`, `created_at` trong `[fromDate,toDate]`; `$group` theo năm, tháng, loại; `$sum amount` | Gom dòng sổ cái theo tháng và loại thu/chi. `fromDate`, `toDate` được service tạo từ boundary date. |
| Theo chủ sân/khách hàng | `repositories/analytics.repository.js:29-43` | Chỉ `type: payment`, lọc ngày, nhóm `owner_id`, `user_id`, năm; cộng `amount` | Tạo tổng thanh toán theo cặp chủ sân/khách hàng và năm. |
| Theo cơ sở | `repositories/analytics.repository.js:45-64` | Booking có status `upcoming` hoặc `completed`, `createdAt` trong kỳ; nhóm facility id/name/tháng | Cộng `amount` booking theo cơ sở và tháng. |
| Tổng khoảng ngày | `repositories/analytics.repository.js:66-76` | Cashflow types, khoảng `created_at`; nhóm theo `type`, tính tổng và count | Cho thẻ tổng thu/chi và số giao dịch trong range. |
| Bổ sung tên user | `repositories/analytics.repository.js:78-80` | `_id: {$in: ids}`, select `fullName email` | Lấy profile cho bảng; `ids` được service dựng từ các ID trả về, không lấy trực tiếp từ query string. |

Trong service, `computeReport` gọi 4 aggregate tại `services/admin/analytics.service.js:68-79`; bốn kết quả được xử lý từ `:81-105`. Nếu có ID user mới gọi thêm `findUsersByIds` tại `:100`. Đây là các aggregation pipeline cố định do code xây; request không thể đưa thẳng tên collection/field/operator vào pipeline. Nguy cơ chính còn lại là kỳ ngày/ID không được validate, dữ liệu sai kiểu, query quá rộng hoặc quên giới hạn truy vấn. `resolvePeriod` tại `:36-49` kiểm tra ngày ISO và đảo `from/to` nếu cần.

### 2.2 Owner: báo cáo doanh thu, chi phí, sản phẩm

**Chuỗi gọi**

`routes/owner/index.route.js:31` gắn dashboard dưới `/owner/dashboard` (sau auth và kiểm tra OWNER ở `:17-25`) → `routes/owner/dashboard.route.js:10-12` → `controllers/owner/report.controller.js:index` → `services/owner/report.service.js:935-1062` `buildReport` → `ownerScope`, `loadInvoices`, `loadExpense`/`expensesByQuarter`, `loadFinanceBoard` → repository instances/aggregate → tính summary, matrix, bảng khách hàng/sản phẩm → render Pug. Export: route `:11-12` gọi controller `exportExcel`/`exportPdf`, sau đó service export.

Input gồm `ownerId` lấy từ `res.locals.user.id` (không tin owner id từ query), và query filters như `periodType`, năm/quý/tháng, `venueId`, `amountMin/amountMax`, tab/run. `resolvePeriod` (`services/owner/report.service.js:62-111`) chỉ nhận period `month|quarter|year`, clamp năm và xác định ngày. `ownerScope` (`:137-144`) lấy venue thuộc chủ sân rồi chỉ cho chọn venue nằm trong danh sách sở hữu.

Một số query tiêu biểu:

- Booking + sale: `services/owner/report.service.js:174-202`; booking lọc cơ sở, status đã thanh toán (`upcoming`, `completed`), ngày và có thể amount; sale lọc venue, `paid`, paidAt, amount. Có populate/select-like lean, sort và `limit(500)`.
- Voucher: `:204-219`, chỉ khi có mã; lọc `code: {$in: voucherCodes}`.
- Nhân viên: `:340-344`, chỉ khi có staff IDs; lọc `_id: {$in: staffIds}`.
- Chi phí nhập kho: `:358-372` gọi `StockReceipt.aggregateTotalAndCount`; method được dùng từ `BaseRepository` (`repositories/base.repository.js:109-124`) dựng `$match` rồi `$group` count và sum.
- Chi theo quý: aggregate trực tiếp `:628-655`; `$match` venue/status/date, `$group` theo quý, cộng amount/count.
- Bảng tài chính: `:800-860` chạy ba aggregate trong `Promise.all`: booking revenue (`:802-820`), sale revenue (`:821-840`), chi phí (`:841-859`). Kết quả được đưa vào bucket ngày `:861-865`.

Có giới hạn `limit(500)` cho danh sách invoice nhưng thống kê tài chính dùng aggregate có thể đọc toàn bộ document phù hợp trong khoảng đã chọn. Với dữ liệu lớn, cần index tương ứng (`facilityId/date/status`, `venueId/status/paidAt`, `venueId/status/receivedAt`) và kiểm tra `explain()`/execution stats, tránh chỉ dựa vào cache.

## 3. Cache, tìm kiếm và tối ưu

### Hiện trạng đã tìm thấy

- `services/admin/admin-cache.js` là cache `Map` trong RAM của một process. Mặc định fresh 5 phút, có thể trả stale đến 10 phút rồi tải nền; quá 10 phút thì chờ loader. `pending` thực hiện single-flight để cùng key chỉ có một loader (`:87-113`, `:146-166`). `MAX_ENTRIES=50` giới hạn số key và trim kiểu LRU (`:24-25`, `:55-74`). Cache mất khi restart, không chia sẻ giữa nhiều instance.
- Analytics dùng TTL **2 phút**, `services/admin/analytics.service.js:22`; do `admin-cache.remember` lấy `maxMs = ttlMs` và `freshMs = min(5 phút,maxMs)`, analytics ở đây hết hạn sau 2 phút (không có cửa sổ stale 5–10 phút). `refresh=1` được truyền làm force-refresh ở controller `:17` và service `:54`.
- Owner report dùng `helpers/memory-cache.js` TTL **7 phút** (`services/owner/report.service.js:35`, `:967-1061`). Helper có `pending` single-flight (`helpers/memory-cache.js:19-39`), và clone giá trị. `buildReport` cache key có owner + toàn bộ filter để tránh trả nhầm user/kỳ.
- `helpers/memory-cache.js` có `forget` và `clearCatalog`, nhưng `clearCatalog` nhắm cache catalog/venue/price (`:41-56`), không phải cache report. Từ các file đã kiểm tra, chưa xác minh được mọi mutation booking/sale/receipt đều xóa key `owner:report:`; vì vậy **không nên mặc định report đổi ngay sau ghi**. Cần rà các service tạo/sửa/xóa booking, sale và stock receipt nếu cần tính nhất quán tức thời.
- Hàm dùng chung đã có: `BaseRepository` gom thao tác Mongoose; `helpers/query-filter.js` gom lọc date/amount/venue; `analytics.repository.js` tách aggregation theo mục tiêu; `report.service.js` có `moneyRow`, `withTotal`, các hàm group/tổng.
- Frontend admin `public/admin/js/search-input.js:26-38` chống submit lặp trong 500ms và ngăn submit nếu không đổi dữ liệu. Đây **không phải debounce gõ phím**, không gọi search tự động, cũng không hủy request cũ. Tìm kiếm quyền `permission-list.js` là lọc phía trình duyệt trên dữ liệu đã tải. Đã tìm route/service search cụ thể ở một số khu admin; không thấy bằng chứng đủ để khẳng định toàn repo không có rate limiter. Hãy kiểm tra middleware dùng trực tiếp trên endpoint cần bảo vệ.

### Số truy vấn: trước/sau

Ước tính theo code, một lần cache miss; con số conditional tùy có voucher/staff/user IDs. Mỗi aggregate/find bên dưới là một operation DB, dù một số được chạy song song.

| Luồng | Cache miss hiện tại | Cache hit hiện tại |
|---|---:|---:|
| Admin analytics | 4 aggregate + tối đa 1 find user = tối đa 5 | 0 query nguồn trong TTL 2 phút |
| Owner report | load invoices tối thiểu 2 find + expense 1 aggregate + finance board 3 aggregate = khoảng 6; có thể thêm voucher/staff find | 0 query report trong TTL 7 phút |

Không cache, nếu cùng báo cáo được gọi `R` lần thì xấp xỉ `6R` (owner) hoặc `4R`–`5R` (admin). Với cache và cùng key trong TTL, xấp xỉ một lần tính dữ liệu, tức khoảng 6 hoặc 4–5 query, rồi các request tiếp theo 0 query nguồn; concurrent miss cùng key được gộp thành 1 loader. Cache không làm giảm query của key khác nhau và cache dữ liệu báo cáo không thay thế index/aggregation tối ưu.

### ĐỀ XUẤT: cache tìm kiếm catalog có TTL, single-flight và invalidation

Cache toàn bộ bảng để lọc trên RAM chỉ phù hợp với danh mục nhỏ (ví dụ loại sân hoặc danh mục sản phẩm nhỏ), dữ liệu đọc nhiều và ít thay đổi. Không nên tải toàn bộ bookings/users/sales lớn về RAM chỉ để tìm kiếm; dùng MongoDB index, pagination và filter server-side.

Mẫu dưới đây minh họa cấu trúc; đặt tại service catalog phù hợp và thay `CatalogModel` bằng model thực tế. Đây là **code đề xuất**, chưa phải code đang có:

```js
// ĐỀ XUẤT: một module cache dùng Map + Promise đang tải.
const values = new Map();
const pending = new Map();
const TTL_MS = Number(process.env.CATALOG_CACHE_TTL_MS) || 7 * 60 * 1000;

async function getCatalogRows(key, loader) {
  const hit = values.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.rows;
  if (pending.has(key)) return pending.get(key); // single-flight

  const job = Promise.resolve().then(loader).then((rows) => {
    values.set(key, { rows, expiresAt: Date.now() + TTL_MS });
    return rows;
  }).finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

function invalidateCatalog(key) {
  values.delete(key); // gọi sau create/update/delete thành công
}

async function searchCatalog(rawQ) {
  const q = String(rawQ || "").trim().toLocaleLowerCase("vi");
  const rows = await getCatalogRows("catalog:v1", () => CatalogModel.find({ active: true }).lean());
  return q ? rows.filter((row) => row.name.toLocaleLowerCase("vi").includes(q)) : rows;
}
```

Cần bổ sung giới hạn kích thước/eviction nếu cache nhiều danh mục; tránh trả object bị caller sửa trực tiếp (clone/freeze hoặc quy ước read-only). Gọi `invalidateCatalog("catalog:v1")` sau khi ghi thành công. Nếu có nhiều server, mỗi process có Map riêng nên invalidation/TTL không đồng bộ. Khi dữ liệu lớn, cần chia sẻ cache, invalidation giữa instance, hoặc kết quả nặng/được truy cập thường xuyên: cân nhắc Redis (TTL, chia sẻ, atomic lock/single-flight cần thiết kế rõ). Redis không tự biến truy vấn lớn thành nhanh; vẫn cần index, giới hạn và đo tải.

### ĐỀ XUẤT: debounce + hủy request phía client, rate limit phía server

- Debounce 300–500ms: chỉ phát request sau khi người dùng dừng gõ; giữ `AbortController` hiện hành và abort khi có từ khóa mới/unmount. Với form server-render hiện tại, có thể dùng debounce chỉ khi đang gửi AJAX; không cần thêm debounce nếu chỉ submit thủ công.
- Hủy request cũ tránh UI hiển thị kết quả cũ sau kết quả mới. Lưu ý abort ở browser không đảm bảo server/Mongo query đã dừng; server cần hỗ trợ hủy nếu muốn tiết kiệm DB.
- Rate limit ở backend áp dụng trên route search (theo user/IP, có ngưỡng phù hợp), trả `429`; nếu triển khai nhiều instance nên dùng store dùng chung thay vì bộ đếm RAM đơn lẻ.

```js
// ĐỀ XUẤT frontend (fetch search): debounce 350ms và hủy request trước.
let timer;
let controller;
input.addEventListener("input", () => {
  clearTimeout(timer);
  controller?.abort();
  timer = setTimeout(async () => {
    controller = new AbortController();
    const response = await fetch(`/api/catalog?q=${encodeURIComponent(input.value)}`, {
      signal: controller.signal,
    });
    // cập nhật UI từ response...
  }, 350);
});
```

## 4. Thống kê hiện tại và mẫu chung an toàn

### Cách tính trong admin analytics

1. `resolvePeriod` chọn năm hợp lệ, ngày ISO hợp lệ, mặc định đầu/cuối năm và đổi chỗ ngày nếu from > to (`services/admin/analytics.service.js:36-49`).
2. `computeReport` tính vùng cần đọc (3 năm cho bảng so sánh, một năm cho cơ sở, khoảng được chọn cho range) rồi chạy bốn aggregation song song (`:64-79`).
3. Mongo lọc `$match` theo loại giao dịch/status và ngày, nhóm `$group` theo thời gian/đối tượng, cộng `amount`/đếm bản ghi (`repositories/analytics.repository.js:8-76`).
4. Service nhóm lại kết quả thành quý/tháng/năm, cộng payment thành revenue và refund/withdrawal thành expense; `profit = revenue - expense` (`services/admin/analytics.service.js:122-159`, `:255-264`). Tạo bảng chủ sân/khách hàng/cơ sở và tổng (`:176-253`).
5. Service gắn metadata/cache; controller chọn HTML, Excel hoặc PDF (`controllers/admin/analytics.controller.js:17-25`).

### Mẫu chung – ĐỀ XUẤT

Nguyên tắc quan trọng: cho request truyền **mã loại báo cáo**, thời gian, group và filters có kiểu xác định; không để client gửi tên field Mongo hoặc aggregation pipeline. Mỗi lựa chọn được tra qua whitelist do server sở hữu.

```js
// ĐỀ XUẤT: analytics.definition.js
const REPORTS = {
  revenue: {
    model: Ledger,
    dateField: "created_at",
    allowedGroups: { month: "month", year: "year" },
    allowedFilters: { ownerId: "owner_id", type: "type" },
    buildStages({ from, to, groupField, filters }) {
      return [
        { $match: { created_at: { $gte: from, $lte: to }, ...filters } },
        { $group: { _id: { period: groupField, type: "$type" }, total: { $sum: "$amount" } } },
        { $sort: { "_id.period": 1 } },
      ];
    },
  },
  bestProducts: {
    model: Sale,
    allowedGroups: { product: "items.drinkId" },
    allowedFilters: { venueId: "venueId", status: "status" },
    // Riêng report này định nghĩa pipeline nghiệp vụ tĩnh; không nhận pipeline từ request.
    buildStages: buildBestProductsStages,
  },
};

// ĐỀ XUẤT route → controller → service → repository
router.get("/stats", authorize, controller.stats);
async function stats(req, res, next) {
  try { res.json(await statsService.run(req.query)); }
  catch (err) { next(err); }
}
async function run({ type, from, to, group, venueId }) {
  const definition = REPORTS[type];
  if (!definition) throw httpError(400, "Loại thống kê không hợp lệ");
  const period = validateIsoRange(from, to);       // parse Date; giới hạn range tối đa
  const groupField = definition.allowedGroups[group];
  if (!groupField) throw httpError(400, "Tiêu chí nhóm không hợp lệ");
  const filters = buildAllowedFilters(definition.allowedFilters, { venueId });
  const pipeline = definition.buildStages({ ...period, groupField, filters });
  return statsRepository.aggregate(definition.model, pipeline);
}
```

**Ghi chú an toàn/cần hoàn thiện trước khi dùng mẫu:** `buildAllowedFilters` phải validate kiểu/format từng giá trị và ownership/authorization, không spread `req.query` thành Mongo filter. `groupField` chỉ được lấy từ `allowedGroups`, còn pipeline stage/field viết trong server code. Với report khác nhau có schema khác nhau, nên dùng builder riêng thay vì cố làm một pipeline “đa năng” bằng cách nối chuỗi field tùy ý. Giới hạn date range, kết quả (`$limit`), sort whitelist, và kiểm tra quyền truy cập dữ liệu.

#### Ví dụ 1 – doanh thu theo tháng

- `type=revenue`, `group=month`, `from=2026-01-01`, `to=2026-12-31`.
- Service chọn định nghĩa `revenue`; kiểm tra date và `month` nằm trong whitelist.
- Repository chạy `$match` theo khoảng ngày và điều kiện nghiệp vụ (ví dụ chỉ `payment`), sau đó `$group` theo năm/tháng, `$sum` amount, `$sort` theo period.
- Response: `[{ period: { year: 2026, month: 1 }, total: ... }, ...]` (định dạng cụ thể do DTO của dự án quyết định).

#### Ví dụ 2 – top 10 sản phẩm bán chạy

**ĐỀ XUẤT định nghĩa metric là số lượng bán (`sum items.qty`)**, không doanh thu; nếu cần “top theo doanh thu” đổi metric thành `sum items.lineTotal`. Pipeline tĩnh: `$match` sale `paid` trong kỳ/venue hợp lệ → `$unwind: "$items"` → `$group` theo `items.drinkId`/name và `$sum: "$items.qty"` → `$sort: { quantity: -1 }` → `$limit: 10`. Không lấy tên field hoặc `$limit` trực tiếp từ query; nếu cho chọn metric thì whitelist `quantity|revenue` và map sang expression cố định.

### Phần GIỮ NGUYÊN / CẦN SỬA khi mở rộng thống kê

- **GIỮ NGUYÊN:** route/controller/service/repository tách lớp; validation kỳ ngày; aggregation ở database để không tải toàn collection về Node; DTO/format response; cache key bao gồm tất cả tham số ảnh hưởng dữ liệu; quyền truy cập và filter ownership; helper dùng chung cho time boundaries.
- **CẦN SỬA/THÊM:** whitelist `type`, `group`, `metric`, `sort`; định nghĩa pipeline riêng phía server; validate giới hạn range, ObjectId, số tiền; thêm index theo `$match`; cập nhật cache key/invalidation sau mutation; test các kỳ rỗng, biên ngày/timezone, dữ liệu thiếu/null, quyền truy cập và tổng đối chiếu.
- Trong code hiện tại, `VALID_TABLES` (`services/admin/analytics.service.js:26`) whitelist bảng hiển thị; `resolveGroupMode` (`:28-30`) whitelist group hiển thị. Nhưng group mode này không thay pipeline database: nó chọn cách trình bày dữ liệu đã lấy. Khi thêm loại thống kê thật, whitelist riêng cho metric/group/filter vẫn cần thiết.

### Checklist tự thêm thống kê mới

1. Xác định câu hỏi nghiệp vụ, metric (tiền hay số lượng), nguồn collection và quy tắc trạng thái được tính.
2. Chốt kỳ ngày, timezone, ngày bắt đầu/kết thúc inclusive/exclusive và giới hạn tối đa.
3. Thêm mã report vào whitelist server; không dùng query value làm field/stage.
4. Thêm route có middleware auth/permission phù hợp.
5. Controller chỉ parse input, gọi service và trả response/error.
6. Service validate/normalize, kiểm tra ownership, gọi repository và tính DTO.
7. Repository thêm pipeline cố định, `$match` sớm, `$group`, `$sort`, `$limit` khi phù hợp.
8. Đánh giá index bằng dữ liệu và `explain`; kiểm tra scan/sort memory.
9. Tạo cache key chứa toàn bộ input ảnh hưởng kết quả; TTL cấu hình được và invalidation sau write.
10. Viết test cho whitelist sai, ngày sai/đảo, dữ liệu rỗng, boundary, timezone, quyền và tổng.
11. Đối chiếu kết quả bằng vài bản ghi tính tay; đo query/time trước-sau.
12. Thêm docs, response example và theo dõi lỗi/latency.

### Bài tập nhỏ (chưa có đáp án)

Thêm thống kê **top 5 cơ sở theo số booking đã hoàn tất trong một khoảng ngày**. Hãy tự xác định whitelist cho type/group/filter, route/controller/service/repository, điều kiện ngày và trạng thái, cách giới hạn top 5, cache key và test quyền owner/admin. Tránh nhận tên field hoặc `$sort` từ request. Khi hoàn tất, hãy gửi phần code để cùng review.

## 5. Hạn chế và lựa chọn cache

- **Dữ liệu lớn:** cache full collection tốn RAM, GC nặng, cold start tải chậm; search scan tuyến tính trên RAM vẫn O(n). Ưu tiên index + query có pagination, cache aggregate nhỏ hoặc cache catalog có giới hạn.
- **Nhiều server:** cache Map nằm riêng từng process; một instance ghi dữ liệu không tự xóa cache instance khác. Dùng Redis hoặc cơ chế pub/sub invalidation khi cần chia sẻ và đồng bộ.
- **Khi dùng Redis:** nhiều instance, cache cần tồn tại qua restart, dataset lớn hơn RAM của từng worker, hoặc invalidation/TTL cần nhất quán. Cân nhắc vận hành Redis, network latency, serialization, cache stampede/lock và hành vi khi Redis lỗi.
- **Search gõ liên tục:** debounce giảm số request từ client; abort giảm cập nhật thừa ở UI; rate limit bảo vệ server. Ba thứ này bổ sung nhau, không thay query index hay pagination.

## 6. Tệp tham khảo trong repository

- [Entry point](../index.js)
- [Database config](../config/database.js) và [env template](../.env.example)
- [Admin analytics route](../routes/admin/analytics.route.js), [controller](../controllers/admin/analytics.controller.js), [service](../services/admin/analytics.service.js), [repository](../repositories/analytics.repository.js)
- [Owner report route](../routes/owner/dashboard.route.js), [controller](../controllers/owner/report.controller.js), [service](../services/owner/report.service.js)
- [Repository base](../repositories/base.repository.js), [admin cache](../services/admin/admin-cache.js), [memory cache](../helpers/memory-cache.js)
- [Search input frontend](../public/admin/js/search-input.js), [query filters](../helpers/query-filter.js)

> Ghi chú về độ đầy đủ: phần mô tả query bám vào các tệp/đoạn được kiểm tra ở nhánh `main`; các module khác trong repo có thể có luồng và query bổ sung. Phần đề xuất chỉ là mẫu hướng dẫn, chưa được thêm vào source code.
