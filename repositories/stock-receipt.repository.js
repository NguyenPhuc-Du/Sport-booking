const StockReceipt = require("../models/stock-receipt.model");
const { BaseRepository } = require("./base.repository");
const { sumAmount } = require("../helpers/query-filter");

class StockReceiptRepository extends BaseRepository {
  constructor() {
    super(StockReceipt);
  }

  totalsForFilter(find, countKey = "soPhieu") {
    return sumAmount(this.model, find, countKey);
  }
}

module.exports = {
  stockReceiptRepository: new StockReceiptRepository(),
  StockReceiptRepository,
};
