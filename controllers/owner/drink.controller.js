const venueService = require("../../services/owner/facility.service");
const drinkService = require("../../services/owner/drink.service");
const saleService = require("../../services/owner/sale.service");
const paginationHelper = require("../../helpers/pagination");
const systemConfig = require("../../config/system");

function salesPath(suffix = "") {
  return `${systemConfig.prefixOwner}/drinks/sales${suffix}`;
}

module.exports.index = async (req, res) => {
    const { venues, drinks } = await drinkService.listCachedDrinks(res.locals.user.id);
    const stats = drinkService.calculateDrinkStats(drinks);

    res.render("owner/pages/drinks/index",{
        pageTitle: "Giải khát",
        activeMenu: "drinks",
        drinks,
        venues,
        stats
    });
}

//[GET] /owner/drinks/create
module.exports.create = async (req, res) => {
    const ownerId = res.locals.user.id;

    const venues = await venueService.getAllVenueByOwnerId(ownerId);

    res.render("owner/pages/drinks/create", {
        pageTitle: "Giải khát",
        activeMenu: "drinks",
        venues
    });
}

//[POST] /owner/drinks/create
module.exports.createPost = async (req, res) => {
    try {
        await drinkService.createDrink(res.locals.user.id, req.body);

        req.flash("success", "Đã thêm sản phẩm. Tồn đang là 0 — hãy lập phiếu nhập kho khi có hàng.");
        res.redirect(req.get("Referrer"));

    } catch (error) {
        req.flash("error", "Thêm mới nước uống thất bại");
        res.redirect(req.get("Referrer"));
    }
}

//[GET] /owner/drinks/edit/:id
module.exports.edit = async(req, res) => {
    const drinkId = req.params.id;
    const ownerId = res.locals.user.id;

    const [drink, venues] = await Promise.all([
        drinkService.getDrinkWithVenueById(drinkId),
        venueService.getAllVenueByOwnerId(ownerId),
    ]);

    res.render("owner/pages/drinks/edit", {
        pageTitle: "Giải khát",
        activeMenu: "drinks",
        drink,
        venues
    });
}

//[PATCH] /owner/drinks/edit/:id
module.exports.editPatch = async (req, res) => {
    try {
        const drinkId = req.params.id;
        
        await drinkService.updateDrink(res.locals.user.id, drinkId, req.body);

        req.flash("success", "Cập nhật nước uống thành công");
        res.redirect(req.get("Referrer"));
    } catch (error) {
        req.flash("error", "Cập nhật nước uống thất bại!");
        res.redirect(req.get("Referrer"));
    }
}

module.exports.changeStatus = async (req, res) => {
    try {
        const drinkId = req.params.id;
        const status = req.body.status;

        await drinkService.updateDrinkStatus(res.locals.user.id, drinkId, status);

        req.flash("success", "Cập nhật trạng thái nước uống thành công");
        res.redirect(req.get("Referrer"));
    } catch (error) {
        req.flash("error", "Cập nhật trạng thái nước uống thất bại!");
        res.redirect(req.get("Referrer"));
    }
}

async function loadSaleFilter(req, res) {
    const venues = await venueService.getAllVenueByOwnerId(res.locals.user.id);
    const venueIds = venues.map((item) => item._id);
    const { find, filter } = saleService.buildSaleFilter(req.query, venueIds);
    return { venues, find, filter };
}

module.exports.sales = async (req, res) => {
    const { venues, find, filter } = await loadSaleFilter(req, res);
    const tong = await saleService.totalsForFilter(find);
    const pagination = paginationHelper({ limitPage: 8 }, req.query, tong.soPhieu);
    const sales = tong.soPhieu ? await saleService.listSales(find, pagination, req.query) : [];

    res.render("owner/pages/drinks/sales", {
        pageTitle: "Phiếu bán giải khát",
        activeMenu: "drinks",
        sales,
        venues,
        filter,
        pagination,
        tongTien: tong.tongTien,
        soPhieu: tong.soPhieu,
    });
};

//[GET] /owner/drinks/sales/create
module.exports.createSale = async (req, res) => {
    const { venues, catalog, vouchers } = await saleService.getSaleCatalog(res.locals.user.id);

    res.render("owner/pages/drinks/create-sale", {
        pageTitle: "Tạo phiếu bán",
        activeMenu: "drinks",
        venues,
        catalog,
        vouchers,
    });
};

//[POST] /owner/drinks/sales/create
module.exports.createSalePost = async (req, res) => {
    try {
        const sale = await saleService.createWalkInSale(res.locals.user.id, req.body);
        const saved = Number(sale.discount) || 0;
        req.flash(
            "success",
            saved
                ? `Đã tạo phiếu ${sale.code}, đã giảm ${saved.toLocaleString("vi-VN")}đ`
                : `Đã tạo phiếu ${sale.code}`,
        );
        return res.redirect(salesPath());
    } catch (error) {
        req.flash("error", error.message || "Tạo phiếu bán thất bại");
        return res.redirect(salesPath("/create"));
    }
};