const mongoose = require("mongoose");

/**
 * [DB] Mở một kết nối MongoDB dùng chung cho cả process Node.
 *
 * Mục đích       : mọi Model.find / aggregate (kể cả khu admin) đi qua cùng một
 *                  connection pool. Pool là bể socket Mongoose giữ sẵn, không mở
 *                  kết nối TCP mới cho từng câu truy vấn.
 * Tham số        : không có. URL không nhận từ bên gọi.
 * Giá trị trả về : Promise. Thành công thì in "Connected".
 *                  Thất bại thì chỉ in lỗi, không ném ra ngoài, process vẫn listen.
 * Được gọi từ    : index.js, ngay sau dotenv, trước app.listen và routeAdmin(app).
 * Gọi tới        : mongoose.connect.
 *
 * [LƯU Ý] Lỗi bị nuốt trong catch. Admin có thể mở trang khi MongoDB chưa lên;
 *         request sau đó mới vỡ ở tầng service.
 */
module.exports.connect = async () => {
    try {
        /* ===== [DB] TRUY VẤN: Mở kết nối MongoDB =====
         * Mục đích      : không lấy document. Chỉ mở kênh để mọi truy vấn admin
         *                 (users, ledger_entries, menu_items, ...) dùng sau.
         * Dòng RUN      : mongoose.connect ngay bên dưới. Mongoose tự bắt tay với MongoDB.
         * Chuỗi kết nối : node index.js
         *     -> require("dotenv").config() đọc file .env
         *     -> database.connect()
         *     -> mongoose.connect(URL)
         *     URL lấy từ MONGODB_URL, nếu trống thì DATABASE_URL.
         *     File này không ghi mật khẩu.
         * Tham số       : monitorCommands chỉ bật khi DEBUG_TIMING=1, để
         *                 middlewares/admin/timing.middleware.js đếm thời gian từng lệnh.
         * Kết quả trả về: không có hàng. mongoose.connection.readyState chuyển thành 1.
         * Tần suất chạy : một lần lúc process khởi động. Không đi qua admin-cache.
         * Chi phí       : nhẹ, một lần. Truy vấn sau tái sử dụng pool.
         * Ví dụ SQL tương đương: không có. MongoDB không dùng chuỗi SQL.
         */
        await mongoose.connect(process.env.MONGODB_URL || process.env.DATABASE_URL, {
          monitorCommands: process.env.DEBUG_TIMING === "1",
        });
        console.log("Connected");
    } catch (error) {
        console.log("Failed Connected:", error.message);
    }
}
