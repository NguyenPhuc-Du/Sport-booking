const venueService = require("../../services/owner/facility.service");
const receiptService = require("../../services/owner/stock-receipt.service");
const paginationHelper = require("../../helpers/pagination");
const systemConfig = require("../../config/system");

function receiptsPath(suffix = "") {
  return `${systemConfig.prefixOwner}/drinks/receipts${suffix}`;
}

async function loadReceiptFilter(req, res) {
  const venues = await venueService.getAllVenueByOwnerId(res.locals.user.id);
  const venueIds = venues.map((item) => item._id);
  const { find, filter } = receiptService.buildReceiptFilter(req.query, venueIds);
  return { venues, find, filter };
}

module.exports.index = async (req, res) => {
  const { venues, find, filter } = await loadReceiptFilter(req, res);
  const tong = await receiptService.totalsForFilter(find);
  const pagination = paginationHelper({ limitPage: 10 }, req.query, tong.soPhieu);
  const receipts = tong.soPhieu ? await receiptService.listReceipts(find, pagination, req.query) : [];

  res.render("owner/pages/drinks/receipts", {
    pageTitle: "Phiếu nhập kho",
    activeMenu: "drinks",
    receipts,
    venues,
    filter,
    pagination,
    tongTien: tong.tongTien,
    soPhieu: tong.soPhieu,
  });
};

module.exports.create = async (req, res) => {
  const { venues, catalog, suppliers } = await receiptService.getReceiptForm(res.locals.user.id);
  res.render("owner/pages/drinks/create-receipt", {
    pageTitle: "Tạo phiếu nhập kho",
    activeMenu: "drinks",
    venues,
    catalog,
    suppliers,
    prefillId: /^[a-f\d]{24}$/i.test(String(req.query.drinkId || ""))
      ? String(req.query.drinkId)
      : "",
  });
};

module.exports.createPost = async (req, res) => {
  try {
    const receipt = await receiptService.createReceipt(res.locals.user.id, req.body);
    req.flash("success", `Đã nhập kho phiếu ${receipt.code}`);
    return res.redirect(receiptsPath());
  } catch (error) {
    req.flash("error", error.message || "Nhập kho thất bại");
    return res.redirect(receiptsPath("/create"));
  }
};

module.exports.cancel = async (req, res) => {
  try {
    const receipt = await receiptService.cancelReceipt(res.locals.user.id, req.params.id);
    req.flash("success", `Đã hủy phiếu ${receipt.code} và trừ lại tồn kho`);
    return res.redirect(receiptsPath());
  } catch (error) {
    req.flash("error", error.message || "Hủy phiếu nhập thất bại");
    return res.redirect(receiptsPath());
  }
};
