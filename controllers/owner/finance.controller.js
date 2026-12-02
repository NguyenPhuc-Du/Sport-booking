const finance = require("../../services/owner/finance.service");
const facilities = require("../../services/owner/facility.service");
const ownerProfile = require("../../services/owner/owner-profile.service");
const ledger = require("../../services/admin/ledger.service");
const commission = require("../../services/admin/commission.service");
const paginationHelper = require("../../helpers/pagination");
const systemConfig = require("../../config/system");
const { VIETNAM_BANKS, findBank } = require("../../helpers/vietnam-banks");

const PREFIX = systemConfig.prefixOwner;

module.exports.payouts = async (req, res) => {
  const userId = res.locals.user.id;
  try {
    const slotService = require("../../services/app/slot.service");
    await slotService.completePastBookings();
  } catch (_) {}
  const [owner, position, payouts] = await Promise.all([
    ownerProfile.getOwnerById(userId),
    ledger.ownerPosition(userId),
    commission.listPayouts({ ownerId: userId }),
  ]);
  const bankInfo = findBank(owner?.bankAccount?.bankName);
  res.render("owner/pages/finance/payouts", {
    pageTitle: "Ví & Giải ngân",
    activeMenu: "payouts",
    owner,
    position,
    payouts,
    banks: VIETNAM_BANKS,
    bankInfo,
  });
};

module.exports.requestWithdrawPost = async (req, res) => {
  try {
    const payout = await commission.requestOwnerPayout(
      res.locals.user.id,
      req.body,
    );
    const amountText = `${Number(payout.netPayout || 0).toLocaleString("vi-VN")} ₫`;
    req.flash(
      "success",
      `Đã tạo yêu cầu rút tiền #${payout.code} (${amountText}). Bộ phận đối soát sẽ chuyển khoản về ngân hàng của bạn sớm nhất.`,
    );
  } catch (error) {
    req.flash("error", error.message || "Không thể tạo yêu cầu rút tiền");
  }
  res.redirect(`${PREFIX}/finance/payouts`);
};

module.exports.bankAccount = async (req, res) => {
  const userId = res.locals.user.id;
  const [owner, position] = await Promise.all([
    ownerProfile.getOwnerById(userId),
    ledger.ownerPosition(userId),
  ]);
  const bankInfo = findBank(owner?.bankAccount?.bankName);
  res.render("owner/pages/finance/bank-account", {
    pageTitle: "Tài khoản ngân hàng",
    activeMenu: "bank-account",
    owner,
    position,
    banks: VIETNAM_BANKS,
    bankInfo,
  });
};

module.exports.bankAccountPost = async (req, res) => {
  try {
    const { bankAccount } = await ownerProfile.updateOwnerBankAccount(
      res.locals.user.id,
      req.body,
    );
    req.flash(
      "success",
      `Đã lưu tài khoản ${bankAccount.bankName} · ${bankAccount.accountNumber} (${bankAccount.accountName})`,
    );
    if (req.body.returnTo === "payouts") {
      return res.redirect(`${PREFIX}/finance/payouts`);
    }
  } catch (error) {
    req.flash("error", error.message || "Lưu tài khoản ngân hàng thất bại");
  }
  res.redirect(`${PREFIX}/finance/bank-account`);
};

module.exports.index = async (req, res) => {
  const userId = res.locals.user.id;
  const { filter } = finance.buildCampaignFilter(req.query);
  const countCampaign = await finance.countCampaignByOwnerId(userId, req.query);
  const pagination = paginationHelper(
    { currentPage: 1, limitPage: 4 },
    req.query,
    countCampaign,
  );
  const campaigns = await finance.getCampaignsByOwnerId(
    userId,
    pagination,
    req.query,
  );
  res.render("owner/pages/finance/index", {
    pageTitle: "Chương trình khuyến mãi",
    activeMenu: "finance",
    campaigns,
    pagination,
    filter,
    totalCampaigns: countCampaign,
  });
};

module.exports.createCampaign = async (req, res) => {
  const userId = res.locals.user.id;
  const venues = await facilities.getAllVenueByOwnerId(userId);
  res.render("owner/pages/finance/campaign-create", {
    pageTitle: "Tạo chương trình",
    activeMenu: "finance",
    venues,
  });
};

module.exports.createCampaignPost = async (req, res) => {
  try {
    await finance.createCampaign(req.body, res.locals.user.id);
    req.flash("success", "Tạo chương trình khuyến mãi thành công");
    res.redirect(`${PREFIX}/finance`);
  } catch (error) {
    let msg = error.message || "Tạo chương trình khuyến mãi thất bại";
    if (error.code === 11000 || (error.message && error.message.includes("E11000"))) {
      msg = `Tên chương trình "${(req.body.name || "").trim()}" đã tồn tại trong hệ thống, vui lòng đặt tên khác!`;
    }
    req.flash("error", msg);
    res.redirect(req.get("Referer") || `${PREFIX}/finance`);
  }
};

module.exports.editCampaign = async (req, res) => {
  const userId = res.locals.user.id;
  const [campaign, venues] = await Promise.all([
    finance.findCampaignById(req.params.id, userId),
    facilities.getAllVenueByOwnerId(userId),
  ]);
  if (!campaign) {
    req.flash("error", "Không tìm thấy chương trình");
    return res.redirect(`${PREFIX}/finance`);
  }
  res.render("owner/pages/finance/campaign-edit", {
    pageTitle: "Sửa chương trình",
    activeMenu: "finance",
    campaign,
    venues,
  });
};

module.exports.editCampaignPatch = async (req, res) => {
  try {
    const updated = await finance.updateCampaign(
      req.params.id,
      res.locals.user.id,
      req.body,
    );
    if (!updated) {
      req.flash("error", "Không tìm thấy chương trình để cập nhật");
      return res.redirect(`${PREFIX}/finance`);
    }
    req.flash("success", "Cập nhật chương trình khuyến mãi thành công");
    res.redirect(`${PREFIX}/finance`);
  } catch (error) {
    let msg = error.message || "Cập nhật chương trình thất bại";
    if (error.code === 11000 || (error.message && error.message.includes("E11000"))) {
      msg = `Tên chương trình "${(req.body.name || "").trim()}" đã tồn tại trong hệ thống, vui lòng đặt tên khác!`;
    }
    req.flash("error", msg);
    res.redirect(req.get("Referer") || `${PREFIX}/finance`);
  }
};

module.exports.deleteCampaign = async (req, res) => {
  try {
    const ok = await finance.deleteCampaign(req.params.id, res.locals.user.id);
    if (ok) {
      req.flash("success", "Đã xoá chương trình khuyến mãi và các voucher liên quan");
    } else {
      req.flash("error", "Không tìm thấy chương trình để xoá");
    }
  } catch (error) {
    req.flash("error", error.message || "Xoá chương trình thất bại");
  }
  res.redirect(req.get("Referer") || `${PREFIX}/finance`);
};

module.exports.vouchersIndex = async (req, res) => {
  const userId = res.locals.user.id;
  const campaignId = req.params.id;
  const campaign = await finance.findCampaignById(campaignId, userId);
  if (!campaign) {
    req.flash("error", "Không tìm thấy chương trình");
    return res.redirect(`${PREFIX}/finance`);
  }

  const { filter } = finance.buildVoucherFilter(req.query);
  const countVoucher = await finance.countVoucherByCampaignId(
    campaignId,
    userId,
    req.query,
  );
  const pagination = paginationHelper(
    { currentPage: 1, limitPage: 4 },
    req.query,
    countVoucher,
  );
  const vouchers = countVoucher
    ? await finance.getVouchersByCampaignId(
        campaignId,
        userId,
        pagination,
        req.query,
      )
    : [];

  res.render("owner/pages/finance/vouchers", {
    pageTitle: `Voucher · ${campaign.name}`,
    activeMenu: "finance",
    campaign,
    voucher: vouchers,
    pagination,
    filter,
    totalVouchers: countVoucher,
  });
};

module.exports.create = async (req, res) => {
  const userId = res.locals.user.id;
  const campaignId = req.params.id || req.query.campaign_id;
  const campaign = await finance.findCampaignById(campaignId, userId);
  if (!campaign) {
    req.flash("error", "Vui lòng chọn chương trình trước khi tạo voucher");
    return res.redirect(`${PREFIX}/finance`);
  }
  const [drinks, courts] = await Promise.all([
    finance.listDrinksByVenues(campaign.venue_ids),
    finance.listCourtsForCampaign(campaign, userId),
  ]);
  res.render("owner/pages/finance/create", {
    pageTitle: "Tạo Voucher",
    activeMenu: "finance",
    campaign,
    ownerId: userId,
    drinks,
    courts,
  });
};

module.exports.createPost = async (req, res) => {
  const userId = res.locals.user.id;
  try {
    const voucher = await finance.createVoucher(
      { ...req.body, campaign_id: req.body.campaign_id },
      userId,
    );
    req.flash(
      "success",
      voucher.apply_scope === "account"
        ? `Tạo voucher thành công. Mã tự động: ${voucher.code}`
        : "Tạo voucher thành công",
    );
    res.redirect(`${PREFIX}/finance/campaigns/${req.body.campaign_id}/vouchers`);
  } catch (error) {
    let msg = error.message || "Tạo voucher thất bại";
    if (error.code === 11000 || (error.message && error.message.includes("E11000"))) {
      msg = `Mã khuyến mãi "${(req.body.code || "").trim().toUpperCase()}" đã tồn tại trên tài khoản của bạn, vui lòng nhập mã khác!`;
    }
    req.flash("error", msg);
    res.redirect(req.get("Referer") || `${PREFIX}/finance`);
  }
};

module.exports.delete = async (req, res) => {
  try {
    const ok = await finance.deleteVoucher(req.params.id, res.locals.user.id);
    if (ok) {
      req.flash("success", "Xoá voucher thành công");
    } else {
      req.flash("error", "Không tìm thấy voucher để xoá");
    }
  } catch (error) {
    req.flash("error", error.message || "Xoá voucher thất bại");
  }
  res.redirect(req.get("Referer") || `${PREFIX}/finance`);
};

module.exports.edit = async (req, res) => {
  const userId = res.locals.user.id;
  const voucher = await finance.findOneVoucherById(req.params.id, userId);
  if (!voucher) {
    req.flash("error", "Không tìm thấy voucher");
    return res.redirect(`${PREFIX}/finance`);
  }
  const campaign = await finance.findCampaignById(voucher.campaign_id, userId);
  const venueIdsForDrinks =
    campaign && campaign.venue_ids && campaign.venue_ids.length
      ? campaign.venue_ids
      : voucher.venue_ids;
  const [drinks, courts] = await Promise.all([
    finance.listDrinksByVenues(venueIdsForDrinks),
    campaign
      ? finance.listCourtsForCampaign(campaign, userId)
      : Promise.resolve([]),
  ]);
  res.render("owner/pages/finance/edit", {
    pageTitle: "Sửa voucher",
    activeMenu: "finance",
    voucher,
    campaign,
    drinks,
    courts,
  });
};

module.exports.editPatch = async (req, res) => {
  const userId = res.locals.user.id;
  try {
    const updated = await finance.updateOneVoucher(
      req.params.id,
      userId,
      req.body,
    );
    if (!updated) {
      req.flash("error", "Không tìm thấy voucher để cập nhật");
      return res.redirect(`${PREFIX}/finance`);
    }
    req.flash("success", "Cập nhật voucher thành công");
    res.redirect(
      `${PREFIX}/finance/campaigns/${updated.campaign_id}/vouchers`,
    );
  } catch (error) {
    let msg = error.message || "Sửa đổi voucher thất bại";
    if (error.code === 11000 || (error.message && error.message.includes("E11000"))) {
      msg = `Mã khuyến mãi "${(req.body.code || "").trim().toUpperCase()}" đã tồn tại trên tài khoản của bạn, vui lòng nhập mã khác!`;
    }
    req.flash("error", msg);
    res.redirect(req.get("Referer") || `${PREFIX}/finance`);
  }
};
