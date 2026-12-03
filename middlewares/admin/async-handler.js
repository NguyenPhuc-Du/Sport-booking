/**
 * [LOGIC] Điểm bọc controller async của riêng khu admin.
 *
 * Mục đích       : controller async nếu throw hoặc reject thì lỗi được đưa vào
 *                  next(err), để error handler trong routes/admin/index.route.js
 *                  render trang 500. Nếu không bọc, Express 4 không bắt được
 *                  Promise bị reject và request treo.
 * Tham số        : không có ở file này. Hàm thật nằm ở helpers/async-handler.js.
 * Giá trị trả về : chính hàm asyncHandler dùng chung.
 * Được gọi từ    : middlewares/admin/action.js. Một số controller require thẳng helper.
 * Gọi tới        : helpers/async-handler.js.
 *
 * [HỌC] File này không chứa logic riêng. Sửa hành vi bắt lỗi thì sửa helper gốc,
 *       vì owner và API cũng dùng cùng một hàm.
 */
module.exports = require("../../helpers/async-handler");
