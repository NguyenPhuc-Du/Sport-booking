const PriceRule = require("../models/price-rule.model");
const { BaseRepository } = require("./base.repository");

class PriceRuleRepository extends BaseRepository {
  constructor() {
    super(PriceRule);
  }
}

module.exports = {
  priceRuleRepository: new PriceRuleRepository(),
  PriceRuleRepository,
};
