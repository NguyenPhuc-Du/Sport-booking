const User = require("../../models/user.model");
const cache = require("../../helpers/memory-cache");
const { huyCache } = require("../admin/bo-nho");

module.exports.getOwnerById = async (id) => {
  return await User.findById(id).select("-password_hash").lean();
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
    bankAccount: {
      bankName: String(bankName || "").trim(),
      accountNumber: String(accountNumber || "").trim(),
      accountName: String(accountName || "").trim().toUpperCase(),
      branch: String(branch || "").trim(),
    },
  };
  if (avatar_url) update.avatar_url = avatar_url;

  const result = await User.updateOne({ _id: userId }, update);
  cache.forget(`owner:auth:${userId}`);
  huyCache();
  return result;
};
