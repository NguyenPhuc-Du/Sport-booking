const { drinkRepository: Drink } = require("../../repositories/drink.repository");
const {
  venueIdOf,
  toDrinkCatalogDto,
  toCreateDrinkDto,
  toUpdateDrinkDto,
} = require("../../dtos/owner/drink.dto");
const facilityService = require("./facility.service");
const { rememberOwnerCache, clearOwnerCache } = require("../../helpers/owner-cache");

function clearDrinkCache(ownerId) {
  clearOwnerCache(ownerId ? `owner:drinks:${ownerId}` : "owner:drinks:");
}

function toCatalog(drinks, withCostPrice = false) {
  return toDrinkCatalogDto(drinks, withCostPrice);
}

function listCachedDrinks(ownerId) {
  return rememberOwnerCache(`owner:drinks:${ownerId}`, async () => {
    const venues = await facilityService.getAllVenueByOwnerId(ownerId);
    const venueIds = venues.map((item) => item._id);
    const drinks = await Drink.find({ venueId: { $in: venueIds } })
      .populate("venueId", "name")
      .lean();
    return { venues, drinks };
  });
}

module.exports.createDrink = async (ownerId, data) => {
  const created = await Drink.create(toCreateDrinkDto(data));
  clearDrinkCache(ownerId);
  return created;
};

module.exports.getDrinkWithVenueById = async (id) => {
  return await Drink.findOne({
    _id: id,
  }).populate("venueId", "name").lean();
};

module.exports.updateDrink = async (ownerId, drinkId, data) => {
  const updated = await Drink.updateOne({ _id: drinkId }, toUpdateDrinkDto(data));
  clearDrinkCache(ownerId);
  return updated;
};

module.exports.updateDrinkStatus = async (ownerId, drinkId, status) => {
  const updated = await Drink.updateOne({ _id: drinkId }, { status });
  clearDrinkCache(ownerId);
  return updated;
};

module.exports.calculateDrinkStats = (drinks) => {
  const stats = { total: drinks.length, active: 0, inactive: 0, lowStock: 0, stockValue: 0 };
  for (const item of drinks) {
    if (item.status === "active") stats.active += 1;
    if (item.status === "inactive") stats.inactive += 1;
    if (Number(item.stock) <= 10) stats.lowStock += 1;
    stats.stockValue += (Number(item.price) || 0) * (Number(item.stock) || 0);
  }
  return stats;
};

module.exports.listCachedDrinks = listCachedDrinks;
module.exports.clearDrinkCache = clearDrinkCache;
module.exports.venueIdOf = venueIdOf;
module.exports.toCatalog = toCatalog;
