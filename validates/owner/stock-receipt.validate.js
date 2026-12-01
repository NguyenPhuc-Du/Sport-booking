const mongoose = require("mongoose");
const Drink = require("../../models/drink.model");
const Supplier = require("../../models/supplier.model");
const StockReceipt = require("../../models/stock-receipt.model");
const facilityService = require("../../services/owner/facility.service");
const drinkService = require("../../services/owner/drink.service");
const supplierService = require("../../services/owner/supplier.service");
const { readExcelRows } = require("../../helpers/excel-export");
const systemConfig = require("../../config/system");

function back(req, res) {
  return res.redirect(
    req.get("Referrer") || `${systemConfig.prefixOwner}/drinks/receipts/create`,
  );
}

module.exports.createPost = async (req, res, next) => {
  const venues = await facilityService.getAllVenueByOwnerId(res.locals.user.id);
  const venue = venues.find((item) => String(item._id) === String(req.body.venueId || ""));
  if (!venue) {
    req.flash("error", "Vui lòng chọn cơ sở");
    return back(req, res);
  }

  if (!req.body.supplierId) {
    req.flash("error", "Vui lòng chọn nhà cung cấp");
    return back(req, res);
  }
  const supplier = await Supplier.findOne({
    _id: req.body.supplierId,
    ownerId: res.locals.user.id,
    status: "active",
  }).lean();
  if (!supplier) {
    req.flash("error", "Nhà cung cấp không còn dùng được");
    return back(req, res);
  }

  let posted = req.body.items || [];
  if (typeof posted === "string") {
    try {
      posted = JSON.parse(posted);
    } catch (error) {
      posted = [];
    }
  }
  if (!posted.length) {
    req.flash("error", "Chưa chọn sản phẩm nào");
    return back(req, res);
  }

  const rows = [];
  for (const row of posted) {
    const id = String(row.drinkId || row.id || "");
    const qty = Number(row.qty);
    const costPrice = Math.round(Number(row.costPrice));
    if (!id) {
      req.flash("error", "Sản phẩm không hợp lệ");
      return back(req, res);
    }
    if (!Number.isInteger(qty) || qty < 1) {
      req.flash("error", "Số lượng phải là số nguyên dương");
      return back(req, res);
    }
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      req.flash("error", "Giá nhập không hợp lệ");
      return back(req, res);
    }

    const existed = rows.find((item) => item.id === id);
    if (existed) {
      existed.qty += qty;
      existed.costPrice = costPrice;
    } else {
      rows.push({ id, qty, costPrice });
    }
  }

  const products = await Drink.find({
    _id: { $in: rows.map((item) => item.id) },
    venueId: venue._id,
  }).lean();
  if (products.length !== rows.length) {
    req.flash("error", "Có sản phẩm không thuộc cơ sở này");
    return back(req, res);
  }

  const items = [];
  let amount = 0;
  for (const row of rows) {
    const product = products.find((item) => String(item._id) === row.id);
    const lineTotal = row.costPrice * row.qty;
    amount += lineTotal;
    items.push({
      drinkId: product._id,
      name: product.name,
      costPrice: row.costPrice,
      qty: row.qty,
      lineTotal,
    });
  }

  req.body.venueId = venue._id;
  req.body.venueName = venue.name;
  req.body.supplierId = supplier._id;
  req.body.supplierName = supplier.name;
  req.body.items = items;
  req.body.amount = amount;
  req.body.note = req.body.note ? req.body.note.trim().slice(0, 200) : "";
  next();
};

function cellText(row, index) {
  const cell = row.getCell(index);
  if (!cell) return "";
  const value = cell.value;
  if (value == null) return "";
  if (typeof value === "object" && value.text != null) return String(value.text).trim();
  return String(value).trim();
}

function receiptsBack(req, res) {
  return res.redirect(
    req.get("Referrer") || `${systemConfig.prefixOwner}/drinks/receipts`,
  );
}

module.exports.importPost = async (req, res, next) => {
  if (!req.file || !req.file.buffer) {
    req.flash("error", "Chọn file Excel (.xlsx) để nhập");
    return receiptsBack(req, res);
  }

  const venues = await facilityService.getAllVenueByOwnerId(res.locals.user.id);
  const venue = venues.find((item) => String(item._id) === String(req.body.venueId || ""));
  if (!venue) {
    req.flash("error", "Vui lòng chọn cơ sở");
    return receiptsBack(req, res);
  }

  const supplier = await supplierService.listCachedSuppliers(res.locals.user.id).then((list) =>
    list.find(
      (item) =>
        String(item._id) === String(req.body.supplierId || "") && item.status === "active",
    ),
  );
  if (!supplier) {
    req.flash("error", "Nhà cung cấp không hợp lệ");
    return receiptsBack(req, res);
  }

  let parsed;
  try {
    parsed = await readExcelRows(req.file.buffer, (row, rowNumber) => {
      const name = cellText(row, 1);
      const qty = Number(cellText(row, 2));
      const costPrice = Math.round(Number(String(cellText(row, 3)).replace(/\s/g, "")));
      if (!name) return null;
      if (!Number.isInteger(qty) || qty < 1) {
        throw new Error(`Dòng ${rowNumber}: số lượng phải là số nguyên dương`);
      }
      if (!Number.isFinite(costPrice) || costPrice < 0) {
        throw new Error(`Dòng ${rowNumber}: giá nhập không hợp lệ`);
      }
      return { name, qty, costPrice };
    });
  } catch (error) {
    req.flash("error", error.message || "Nhập Excel thất bại");
    return receiptsBack(req, res);
  }

  if (!parsed.hasSheet || !parsed.rows.length) {
    req.flash("error", "File không có dữ liệu (bỏ qua dòng tiêu đề)");
    return receiptsBack(req, res);
  }

  const { drinks } = await drinkService.listCachedDrinks(res.locals.user.id);
  const venueDrinks = drinks.filter((item) => String(item.venueId) === String(venue._id));
  const byName = new Map(
    venueDrinks.map((item) => [String(item.name || "").trim().toLowerCase(), item]),
  );

  const items = [];
  let amount = 0;
  for (const line of parsed.rows) {
    const product = byName.get(String(line.name).trim().toLowerCase());
    if (!product) {
      req.flash("error", `Không tìm thấy sản phẩm "${line.name}" tại cơ sở đã chọn`);
      return receiptsBack(req, res);
    }
    const lineTotal = line.costPrice * line.qty;
    amount += lineTotal;
    const existed = items.find((item) => String(item.drinkId) === String(product._id));
    if (existed) {
      existed.qty += line.qty;
      existed.costPrice = line.costPrice;
      existed.lineTotal += lineTotal;
    } else {
      items.push({
        drinkId: product._id,
        name: product.name,
        costPrice: line.costPrice,
        qty: line.qty,
        lineTotal,
      });
    }
  }

  req.body.venueId = venue._id;
  req.body.venueName = venue.name;
  req.body.supplierId = supplier._id;
  req.body.supplierName = supplier.name;
  req.body.items = items;
  req.body.amount = amount;
  req.body.note = req.body.note ? String(req.body.note).trim().slice(0, 200) : "";
  next();
};

module.exports.cancel = async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    req.flash("error", "Phiếu này đã hủy hoặc không tồn tại");
    return receiptsBack(req, res);
  }

  const venues = await facilityService.getAllVenueByOwnerId(res.locals.user.id);
  const venueIds = venues.map((item) => item._id);
  const receipt = await StockReceipt.findOne({
    _id: req.params.id,
    venueId: { $in: venueIds },
    status: "received",
  }).lean();
  if (!receipt) {
    req.flash("error", "Phiếu này đã hủy hoặc không tồn tại");
    return receiptsBack(req, res);
  }

  for (const item of receipt.items || []) {
    const drink = await Drink.findOne({
      _id: item.drinkId,
      venueId: { $in: venueIds },
      stock: { $gte: item.qty },
    }).select("_id").lean();
    if (!drink) {
      req.flash("error", `${item.name} không còn đủ tồn để hủy phiếu nhập`);
      return receiptsBack(req, res);
    }
  }

  next();
};
