const User = require("../../models/user.model");
const cache = require("../../helpers/memory-cache");
const { clearCache } = require("../admin/admin-cache");
const { validateAndFormatBankAccount } = require("../../helpers/vietnam-banks");

module.exports.getOwnerById = async (id) => {
  return await User.findById(id).select("-password_hash").lean();
};

module.exports.updateOwnerBankAccount = async (userId, body) => {
  const bankAccount = validateAndFormatBankAccount(body);
  const result = await User.updateOne(
    { _id: userId },
    { $set: { bankAccount } },
  );
  cache.forget(`owner:auth:${userId}`);
  clearCache();
  return { result, bankAccount };
};

module.exports.updateOwnerProfile = async (userId, body) => {
  const {
    email,
    phone,
    fullName,
    avatar_url,
    bankName,
    accountNumber,
    accountName,
    branch,
  } = body;

  const update = {
    email,
    phone,
    fullName,
  };
  if (avatar_url) update.avatar_url = avatar_url;

  if (
    bankName !== undefined ||
    accountNumber !== undefined ||
    accountName !== undefined
  ) {
    const hasAnyBankInput = [bankName, accountNumber, accountName].some(
      (v) => String(v || "").trim().length > 0,
    );
    if (hasAnyBankInput) {
      update.bankAccount = validateAndFormatBankAccount({
        bankName,
        accountNumber,
        accountName,
        branch,
      });
    }
  }

  const result = await User.updateOne({ _id: userId }, { $set: update });
  cache.forget(`owner:auth:${userId}`);
  clearCache();
  return result;
};
