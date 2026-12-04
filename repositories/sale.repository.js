const Sale = require("../models/sale.model");
const { BaseRepository } = require("./base.repository");
const { sumAmount } = require("../helpers/query-filter");

class SaleRepository extends BaseRepository {
  constructor() {
    super(Sale);
  }

  totalsForFilter(find, countKey = "soPhieu") {
    return sumAmount(this.model, find, countKey);
  }
}

module.exports = {
  saleRepository: new SaleRepository(),
  SaleRepository,
};
