const { saleRepository: Sale } = require("../../repositories/sale.repository");
const { drinkRepository: Drink } = require("../../repositories/drink.repository");
const drinkService = require("./drink.service");
const {
  listUsableVouchers,
  consumeVoucherUses,
  releaseVoucherUses,
} = require("./walkin-voucher.service");
const searchHelper = require("../../helpers/search");
const { applyDateAndAmount, applyVenueScope } = require("../../helpers/query-filter");
const { pickSort } = require("../../helpers/owner-advanced-filter");

const SALE_SORT = {
  code: "code",
  guestName: "guestName",
  amount: "amount",
  paidAt: "paidAt",
  createdAt: "createdAt",
};

function listSalesDocs(find, pagination, query = {}) {
  const sort = pickSort(query, SALE_SORT, { paidAt: -1, createdAt: -1 });
  let q = Sale.find(find).sort(sort);
  if (pagination) q = q.skip(pagination.skipPage).limit(pagination.limitPage);
  return q.lean();
}

module.exports.getSaleCatalog = async (ownerId) => {
  const { venues, drinks } = await drinkService.listCachedDrinks(ownerId);
  const vouchers = await listUsableVouchers(venues.map((venue) => venue._id));
  return { venues, catalog: drinkService.toCatalog(drinks), vouchers };
};

module.exports.createWalkInSale = async (ownerId, body) => {
  const decremented = [];
  let consumedVouchers = [];
  try {
    for (const item of body.items) {
      const updated = await Drink.findOneAndUpdate(
        { _id: item.drinkId, stock: { $gte: item.qty } },
        { $inc: { stock: -item.qty } },
        { returnDocument: "after" },
      );
      if (!updated) throw new Error(`${item.name} không đủ tồn kho`);
      decremented.push(item);
    }

    const voucherCodes = String(body.voucherCode || "")
      .split(",")
      .map((code) => code.trim().toUpperCase())
      .filter(Boolean);
    if (voucherCodes.length) {
      consumedVouchers = await consumeVoucherUses(
        voucherCodes,
        null,
        body.venueId ? [body.venueId] : null,
      );
    }

    const sale = await Sale.create({
      code: `SLZ${Date.now()}`,
      venueId: body.venueId,
      venueName: body.venueName,
      guestName: body.guestName,
      guestPhone: body.guestPhone,
      items: body.items,
      subtotal: Number(body.subtotal) || Number(body.amount) || 0,
      discount: Number(body.discount) || 0,
      voucherCode: body.voucherCode || "",
      amount: body.amount,
      paymentMethod: body.paymentMethod,
      status: "paid",
      paidAt: new Date(),
      createdBy: ownerId,
      note: body.note || "",
    });
    try {
      const ledger = require("../admin/ledger.service");
      await ledger.recordPaidSale(sale, ownerId);
    } catch (err) {
      console.error("recordPaidSale error:", err);
    }
    try {
      require("./dashboard.service").invalidateOwnerDashboard(ownerId);
    } catch (_) {}
    return sale;
  } catch (error) {
    if (decremented.length) {
      await Drink.bulkWrite(
        decremented.map((item) => ({
          updateOne: {
            filter: { _id: item.drinkId },
            update: { $inc: { stock: item.qty } },
          },
        })),
      );
    }
    if (consumedVouchers.length) {
      await releaseVoucherUses(
        consumedVouchers,
        body.venueId ? [body.venueId] : null,
      );
    }
    throw error;
  } finally {
    drinkService.clearDrinkCache(ownerId);
  }
};

module.exports.buildSaleFilter = (query, venueIds) => {
  const find = {};

  const objectSearch = searchHelper(query);
  if (objectSearch.regex) find.code = objectSearch.regex;

  const venue = applyVenueScope(find, "venueId", venueIds, query.venueId, query.cs);
  const range = applyDateAndAmount(find, query, "paidAt");
  return {
    find,
    filter: {
      keyword: objectSearch.keyword,
      venueId: venue.venueId,
      cs: venue.cs,
      ...range,
      sort: String(query.sort || ""),
      dir: query.dir === "asc" ? "asc" : "",
    },
  };
};

module.exports.listSales = (find, pagination, query) => listSalesDocs(find, pagination, query);
module.exports.totalsForFilter = (find) => Sale.totalsForFilter(find, "soPhieu");
