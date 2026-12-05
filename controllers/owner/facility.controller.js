const facilities = require("../../services/owner/facility.service");
const prefixAdmin = require("../../config/system");
const paginationHelper = require("../../helpers/pagination");

const PREFIX = prefixAdmin.prefixOwner;

module.exports.index = async (req, res) => {
  const userId = res.locals.user.id; // lấy user id
  const VenueSelected = req.query.id; //lấy id cơ sở đang được chọn
  const [venues, countCourts] = await Promise.all([
    facilities.getAllVenueByOwnerId(userId), // lấy toàn bộ cơ sở được tạo bởi owner này
    facilities.countCourtsByOwner(userId), // đếm số sân con được tạo bởi người này
  ]);
  const countVenues = venues.length;
  //phân trang
  const objectPagination = {
    currentPage: 1,
    limitPage: 4,
  };
  const countPage = VenueSelected
    ? await facilities.countCourtsByVenue(VenueSelected, userId)
    : countCourts;
  const pagination = paginationHelper(objectPagination, req.query, countPage);
  const courts = VenueSelected
    ? await facilities.findCourtsByIdVenue(VenueSelected, pagination, userId)
    : await facilities.findCourtsByOwnerId(userId, pagination);
  //end phân trang
  res.render("owner/pages/facilities/index", {
    pageTitle: "Quản lý Cơ sở & Sân",
    activeMenu: "facilities",
    courts,
    venues,
    countVenues,
    countCourts,
    VenueSelected,
    pagination,
  });
};

module.exports.create = async (req, res) => {
  const userId = res.locals.user.id;
  const [venues, type] = await Promise.all([
    facilities.getAllVenueByOwnerId(userId),
    facilities.getAllCourtTypes(),
  ]);
  res.render("owner/pages/facilities/create", {
    pageTitle: "Thêm mới sân con",
    activeMenu: "facilities",
    venues,
    type,
  });
};

module.exports.edit = async (req, res) => {
  const userId = res.locals.user.id;
  const [venues, type, courts] = await Promise.all([
    facilities.getAllVenueByOwnerId(userId),
    facilities.getAllCourtTypes(),
    facilities.getOneCourtsById(req.params.id, userId), // lấy sân con từ url
  ]);
  if (!courts) {
    req.flash("error", "Không tìm thấy sân con");
    return res.redirect(`${PREFIX}/facilities`);
  }
  res.render("owner/pages/facilities/edit", {
    pageTitle: "Sửa sân con",
    activeMenu: "facilities",
    venues,
    type,
    courts,
  });
};

module.exports.detail = async (req, res) => {
  const userId = res.locals.user.id;
  const court = await facilities.getCourtDetailById(req.params.id, userId);
  if (!court) {
    req.flash("error", "Không tìm thấy sân con");
    return res.redirect(`${PREFIX}/facilities`);
  }

  const statusLabel = {
    active: "Đang hoạt động",
    inactive: "Ngưng hoạt động",
    maintenance: "Đang bảo trì",
  };

  res.render("owner/pages/facilities/detail", {
    pageTitle: court.name || "Chi tiết sân con",
    activeMenu: "facilities",
    court,
    statusLabel: statusLabel[court.status] || court.status, //gửi ý nghãi tiếng  việt dựa vào status
  });
};

module.exports.createPost = async (req, res) => {
  try {
    await facilities.createCourtsForOwner(req.body, res.locals.user.id);
    req.flash("success", "Thêm mới sân con thành công");
  } catch (error) {
    req.flash("error", error.message || "Thêm sân con thất bại");
  }
  res.redirect(req.get("Referer") || `${PREFIX}/facilities`); // nếu trình duyệt k trả reffer
};

module.exports.editPost = async (req, res) => {
  const userId = res.locals.user.id;
  const kept = [].concat(req.body.keep_image_urls || []); //concat ép về kiểu mảng, lấy danh sách ảnh được giữ
  const added = req.body.new_image_urls || []; //lấy danh sách ảnh mới
  const image_urls = [...kept, ...added].slice(0, 6); // gộp mảng và giới hạn 6 tấm

  const body = {
    court_type_id: req.body.court_type_id,
    name: req.body.name,
    surface: req.body.surface, //mặt sân
    capacity: req.body.capacity, //số ng
    note: req.body.note,
    status: req.body.status,
    image_urls,
  };

  try {
    const ok = await facilities.updateOneCourts(req.params.id, body, userId);
    if (!ok) {
      req.flash("error", "Không tìm thấy sân con hoặc không có quyền sửa");
      return res.redirect(`${PREFIX}/facilities`);
    }
    req.flash("success", "Cập nhật sân con thành công");
    res.redirect(`${PREFIX}/facilities`);
  } catch (error) {
    req.flash("error", error.message || "Cập nhật sân con thất bại");
    res.redirect(req.get("Referer") || `${PREFIX}/facilities`);
  }
};

module.exports.indexVenues = async (req, res) => {
  const userId = res.locals.user.id;
  const [allVenues, countCourts] = await Promise.all([
    facilities.getAllVenueByOwnerId(userId),
    facilities.countCourtsByOwner(userId),
  ]);
  const countVenues = allVenues.length;
  //phan trang
  const pagination = paginationHelper(
    { currentPage: 1, limitPage: 4 },
    req.query,
    countVenues,
  );
  //end
  const venues = allVenues.slice(
    pagination.skipPage,
    pagination.skipPage + pagination.limitPage,
  ); //slice(start,end)
  res.render("owner/pages/facilities/indexVenues", {
    pageTitle: "Cơ sở",
    activeMenu: "facilities",
    venues,
    countVenues,
    countCourts,
    pagination,
  });
};

module.exports.createVenues = async (req, res) => {
  const userId = res.locals.user.id;
  res.render("owner/pages/facilities/createVenues", {
    pageTitle: "Cơ sở",
    activeMenu: "facilities",
    userId,
  });
};

module.exports.createVenuesPost = async (req, res) => {
  try {
    await facilities.createVenue({
      ...req.body,
      owner_id: res.locals.user.id,
    });
    req.flash("success", "Thêm cơ sở thành công");
    return res.redirect(`${PREFIX}/facilities/venues`);
  } catch (error) {
    const msg = error.message || "Thêm cơ sở thất bại";
    const friendly = /Path `?(\w+)`? is required/i.test(msg) //regrex nếu khớp lỗi thì tra về tiếng việt (lỗi trường bắt buộc)
      ? "Vui lòng nhập đầy đủ tên và địa chỉ cơ sở"
      : msg;
    req.flash("error", friendly);
    return res.redirect(`${PREFIX}/facilities/venues/create`);
  }
};

module.exports.deleteVenues = async (req, res) => {
  try {
    const ok = await facilities.deleteVenues(req.params.id, res.locals.user.id);
    if (ok) {
      req.flash("success", "Bạn đã xoá cơ sở thành công");
    } else {
      req.flash("error", "Không tìm thấy cơ sở hoặc không có quyền xoá");
    }
  } catch (error) {
    req.flash("error", "Bạn đã xoá cơ sở thất bại");
  }
  res.redirect(req.get("Referer") || `${PREFIX}/facilities/venues`);
};

module.exports.editVenues = async (req, res) => {
  const userId = res.locals.user.id;
  const venues = await facilities.findVenuesById(req.params.id, userId);
  if (!venues) {
    req.flash("error", "Không tìm thấy cơ sở");
    return res.redirect(`${PREFIX}/facilities/venues`);
  }
  res.render("owner/pages/facilities/editVenues", {
    pageTitle: "Cơ sở",
    activeMenu: "facilities",
    userId,
    venues,
  });
};

module.exports.editVenuesPost = async (req, res) => {
  try {
    const ok = await facilities.updateOneVenues(
      req.params.id,
      req.body,
      res.locals.user.id,
    );
    if (!ok) {
      req.flash("error", "Không tìm thấy cơ sở hoặc không có quyền sửa");
    } else {
      req.flash("success", "Thay đổi dữ liệu cơ sở thành công");
    }
  } catch (error) {
    req.flash("error", error.message || "Thay đổi dữ liệu cơ sở thất bại");
  }
  res.redirect(req.get("Referer") || `${PREFIX}/facilities/venues`);
};

module.exports.changeStatus = async (req, res) => {
  const userId = res.locals.user.id;
  const status = req.params.status;
  const ok = await facilities.updateStatusCourts(req.params.id, status, userId);
  if (!ok) {
    req.flash("error", "Không tìm thấy sân hoặc không có quyền đổi trạng thái");
  } else if (status == "active") {
    req.flash("success", "Bảo trì sân thành công");
  } else {
    req.flash("success", "Mở lại sân thành công");
  }
  res.redirect(req.get("Referer") || `${PREFIX}/facilities`);
};
