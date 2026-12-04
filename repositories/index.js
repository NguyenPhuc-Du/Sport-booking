const { BaseRepository, TZ } = require("./base.repository");
const { userRepository, otpRepository } = require("./user.repository");
const { facilityRepository, courtRepository, courtTypeRepository } = require("./facility.repository");
const { bookingRepository } = require("./booking.repository");
const { priceRuleRepository } = require("./price-rule.repository");
const { drinkRepository } = require("./drink.repository");
const { saleRepository } = require("./sale.repository");
const { stockReceiptRepository } = require("./stock-receipt.repository");
const { supplierRepository } = require("./supplier.repository");
const { voucherRepository, campaignRepository } = require("./finance.repository");
const {
  ledgerRepository,
  paymentTransactionRepository,
  payoutRepository,
} = require("./ledger.repository");
const {
  commissionSettingRepository,
  commissionSettingLogRepository,
  ownerRateRepository,
  platformSettingRepository,
} = require("./commission.repository");
const {
  roleRepository,
  permissionRepository,
  rolePermissionRepository,
  userRoleRepository,
  menuItemRepository,
} = require("./rbac.repository");
const analyticsRepository = require("./analytics.repository");

module.exports = {
  BaseRepository,
  TZ,
  userRepository,
  otpRepository,
  facilityRepository,
  courtRepository,
  courtTypeRepository,
  bookingRepository,
  priceRuleRepository,
  drinkRepository,
  saleRepository,
  stockReceiptRepository,
  supplierRepository,
  voucherRepository,
  campaignRepository,
  ledgerRepository,
  paymentTransactionRepository,
  payoutRepository,
  commissionSettingRepository,
  commissionSettingLogRepository,
  ownerRateRepository,
  platformSettingRepository,
  roleRepository,
  permissionRepository,
  rolePermissionRepository,
  userRoleRepository,
  menuItemRepository,
  analyticsRepository,
};
