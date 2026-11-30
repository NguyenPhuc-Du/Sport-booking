const StockReceipt = require("../../models/stock-receipt.model");
const Drink = require("../../models/drink.model");
const facilityService = require("./facility.service");
const drinkService = require("./drink.service");
const supplierService = require("./supplier.service");
const searchHelper = require("../../helpers/search");
const { applyDateAndAmount, applyVenue, sumAmount, findByVenue } = require("../../helpers/query-filter");
const { readExcelRows } = require("../../helpers/excel-export");
const { mergeAdvanced, pickSort, advFilterFields } = require("../../helpers/owner-advanced-filter");

const RECEIPT_ADV_TYPES = {
  code: "chu",
  supplierName: "chu",
  venueName: "chu",
  amount: "so",
  receivedAt: "ngay",
  createdAt: "ngay",
};

const RECEIPT_SORT = {
  code: "code",
  supplierName: "supplierName",
  amount: "amount",
  receivedAt: "receivedAt",
  createdAt: "createdAt",
};

function listReceiptDocs(find, pagination, query = {}) {
  const sort = pickSort(query, RECEIPT_SORT, { receivedAt: -1, createdAt: -1 });
  let q = StockReceipt.find(find).sort(sort);
  if (pagination) q = q.skip(pagination.skipPage).limit(pagination.limitPage);
  return q.lean();
}

function listAllReceiptDocs(find, query = {}) {
  const sort = pickSort(query, RECEIPT_SORT, { receivedAt: -1, createdAt: -1 });
  return StockReceipt.find(find).sort(sort).lean();
}

function cellText(row, index) {
  const cell = row.getCell(index);
  if (!cell) return "";
  const v = cell.value;
  if (v == null) return "";
  if (typeof v === "object" && v.text != null) return String(v.text).trim();
  return String(v).trim();
}

module.exports.importReceiptFromExcel = async (ownerId, body, buffer) => {
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venue = venues.find((item) => String(item._id) === String(body.venueId || ""));
  if (!venue) throw new Error("Vui lòng chọn cơ sở");

  const supplier = await supplierService.listCachedSuppliers(ownerId).then((list) =>
    list.find(
      (item) =>
        String(item._id) === String(body.supplierId || "") && item.status === "active",
    ),
  );
  if (!supplier) throw new Error("Nhà cung cấp không hợp lệ");

  const parsed = await readExcelRows(buffer, (row, rowNumber) => {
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

  if (!parsed.hasSheet || !parsed.rows.length) {
    throw new Error("File không có dữ liệu (bỏ qua dòng tiêu đề)");
  }

  const { drinks } = await drinkService.listCachedDrinks(ownerId);
  const venueDrinks = drinks.filter((d) => String(d.venueId) === String(venue._id));
  const byName = new Map(
    venueDrinks.map((d) => [String(d.name || "").trim().toLowerCase(), d]),
  );

  const items = [];
  let amount = 0;
  for (const line of parsed.rows) {
    const product = byName.get(String(line.name).trim().toLowerCase());
    if (!product) throw new Error(`Không tìm thấy sản phẩm "${line.name}" tại cơ sở đã chọn`);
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

  return module.exports.createReceipt(ownerId, {
    venueId: venue._id,
    venueName: venue.name,
    supplierId: supplier._id,
    supplierName: supplier.name,
    items,
    amount,
    note: String(body.note || "").trim().slice(0, 200),
  });
};

module.exports.getReceiptForm = async (ownerId) => {
  const { venues, drinks } = await drinkService.listCachedDrinks(ownerId);
  const suppliers = (await supplierService.listCachedSuppliers(ownerId))
    .filter((item) => item.status === "active")
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "vi"));

  const catalog = drinkService.toCatalog(drinks, true);

  return { venues, catalog, suppliers };
};

module.exports.createReceipt = async (ownerId, body) => {
  const touched = [];
  try {
    for (const item of body.items) {
      const previous = await Drink.findOneAndUpdate(
        { _id: item.drinkId, venueId: body.venueId },
        {
          $inc: { stock: item.qty },
          $set: { costPrice: item.costPrice, supplier: body.supplierName },
        },
        { returnDocument: "before" },
      );
      if (!previous) throw new Error(`${item.name} không thuộc cơ sở này`);
      touched.push({
        id: item.drinkId,
        qty: item.qty,
        costPrice: Number(previous.costPrice) || 0,
        supplier: previous.supplier || "",
      });
    }

    return await StockReceipt.create({
      code: `PN${Date.now()}`,
      venueId: body.venueId,
      venueName: body.venueName,
      supplierId: body.supplierId,
      supplierName: body.supplierName,
      items: body.items,
      amount: body.amount,
      status: "received",
      receivedAt: new Date(),
      createdBy: ownerId,
      note: body.note || "",
    });
  } catch (error) {
    for (const row of touched) {
      await Drink.updateOne(
        { _id: row.id },
        {
          $inc: { stock: -row.qty },
          $set: { costPrice: row.costPrice, supplier: row.supplier },
        },
      );
    }
    throw error;
  } finally {
    drinkService.clearDrinkCache(ownerId);
  }
};

module.exports.buildReceiptFilter = (query, venueIds) => {
  const find = {};

  const objectSearch = searchHelper(query);
  if (objectSearch.regex) {
    find.$or = [
      { code: objectSearch.regex },
      { supplierName: objectSearch.regex },
    ];
  }

  const status = query.status;
  if (status === "received" || status === "cancelled") {
    find.status = status;
  }

  const venueId = applyVenue(find, "venueId", venueIds, query.venueId);
  const range = applyDateAndAmount(find, query, "receivedAt");
  const scopedFind = mergeAdvanced(find, query, RECEIPT_ADV_TYPES);
  return {
    find: scopedFind,
    filter: {
      keyword: objectSearch.keyword,
      status: find.status || "",
      venueId,
      ...range,
      ...advFilterFields(query),
    },
  };
};

module.exports.listReceipts = (find, pagination, query) => listReceiptDocs(find, pagination, query);
module.exports.listAllReceipts = (find, query) => listAllReceiptDocs(find, query);
module.exports.totalsForFilter = (find) => sumAmount(StockReceipt, find, "soPhieu");

module.exports.findOwnedReceipt = async (ownerId, receiptId) => {
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  return findByVenue(StockReceipt, receiptId, venues.map((item) => item._id));
};

module.exports.cancelReceipt = async (ownerId, receiptId) => {
  const venues = await facilityService.getAllVenueByOwnerId(ownerId);
  const venueIds = venues.map((item) => item._id);
  const receipt = await StockReceipt.findOne({
    _id: receiptId,
    venueId: { $in: venueIds },
    status: "received",
  }).lean();
  if (!receipt) throw new Error("Phiếu này đã hủy hoặc không tồn tại");

  const reversed = [];
  try {
    for (const item of receipt.items) {
      const updated = await Drink.findOneAndUpdate(
        {
          _id: item.drinkId,
          venueId: { $in: venueIds },
          stock: { $gte: item.qty },
        },
        { $inc: { stock: -item.qty } },
        { returnDocument: "after" },
      );
      if (!updated) {
        throw new Error(`${item.name} không còn đủ tồn để hủy phiếu nhập`);
      }
      reversed.push(item);
    }

    const cancelled = await StockReceipt.findOneAndUpdate(
      { _id: receipt._id, status: "received" },
      { status: "cancelled", cancelledAt: new Date() },
      { returnDocument: "after" },
    ).lean();
    if (!cancelled) throw new Error("Phiếu này đã được hủy");
    return cancelled;
  } catch (error) {
    for (const item of reversed) {
      await Drink.updateOne({ _id: item.drinkId }, { $inc: { stock: item.qty } });
    }
    throw error;
  } finally {
    drinkService.clearDrinkCache(ownerId);
  }
};
