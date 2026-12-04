const Drink = require("../models/drink.model");
const { BaseRepository } = require("./base.repository");

class DrinkRepository extends BaseRepository {
  constructor() {
    super(Drink);
  }

  decrementStockAtomic(drinkId, qty) {
    return this.findOneAndUpdate(
      { _id: drinkId, stock: { $gte: qty } },
      { $inc: { stock: -qty } },
      { returnDocument: "after" },
    );
  }

  incrementStockForReceipt(drinkId, venueId, qty, costPrice, supplierName) {
    return this.findOneAndUpdate(
      { _id: drinkId, venueId },
      {
        $inc: { stock: qty },
        $set: { costPrice, supplier: supplierName },
      },
      { returnDocument: "before" },
    );
  }
}

module.exports = {
  drinkRepository: new DrinkRepository(),
  DrinkRepository,
};
