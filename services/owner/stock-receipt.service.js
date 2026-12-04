const { stockReceiptRepository: StockReceipt } = require("../../repositories/stock-receipt.repository");
const { drinkRepository: Drink } = require("../../repositories/drink.repository");
const facilityService = require("./facility.service");
const drinkService = require("./drink.service");
const supplierService = require("./supplier.service");
const searchHelper = require("../../helpers/search");
const { applyDateAndAmount, applyVenueScope } = require("../../helpers/query-filter");
const { pickSort } = require("../../helpers/owner-advanced-filter");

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
  if (objectSearch.regex) find.code = objectSearch.regex;

  const status = query.status;
  if (status === "received" || status === "cancelled") {
    find.status = status;
  }

  const venue = applyVenueScope(find, "venueId", venueIds, query.venueId, query.cs);
  const range = applyDateAndAmount(find, query, "receivedAt");
  return {
    find,
    filter: {
      keyword: objectSearch.keyword,
      status: find.status || "",
      venueId: venue.venueId,
      cs: venue.cs,
      ...range,
      sort: String(query.sort || ""),
      dir: query.dir === "asc" ? "asc" : "",
    },
  };
};

module.exports.listReceipts = (find, pagination, query) => listReceiptDocs(find, pagination, query);
module.exports.totalsForFilter = (find) => StockReceipt.totalsForFilter(find, "soPhieu");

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
