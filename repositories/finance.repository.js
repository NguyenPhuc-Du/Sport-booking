const Voucher = require("../models/finance.model");
const Campaign = require("../models/campaign.model");
const { BaseRepository } = require("./base.repository");

class VoucherRepository extends BaseRepository {
  constructor() {
    super(Voucher);
  }
}

class CampaignRepository extends BaseRepository {
  constructor() {
    super(Campaign);
  }
}

module.exports = {
  voucherRepository: new VoucherRepository(),
  campaignRepository: new CampaignRepository(),
  VoucherRepository,
  CampaignRepository,
};
