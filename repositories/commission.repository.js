const CommissionSetting = require("../models/commission-setting.model");
const CommissionSettingLog = require("../models/commission-setting-log.model");
const OwnerRate = require("../models/owner-rate.model");
const PlatformSetting = require("../models/platform-setting.model");
const { BaseRepository } = require("./base.repository");

class CommissionSettingRepository extends BaseRepository {
  constructor() {
    super(CommissionSetting);
  }
}

class CommissionSettingLogRepository extends BaseRepository {
  constructor() {
    super(CommissionSettingLog);
  }
}

class OwnerRateRepository extends BaseRepository {
  constructor() {
    super(OwnerRate);
  }
}

class PlatformSettingRepository extends BaseRepository {
  constructor() {
    super(PlatformSetting);
  }
}

module.exports = {
  commissionSettingRepository: new CommissionSettingRepository(),
  commissionSettingLogRepository: new CommissionSettingLogRepository(),
  ownerRateRepository: new OwnerRateRepository(),
  platformSettingRepository: new PlatformSettingRepository(),
  CommissionSettingRepository,
  CommissionSettingLogRepository,
  OwnerRateRepository,
  PlatformSettingRepository,
};
