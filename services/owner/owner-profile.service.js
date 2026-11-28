const User = require("../../models/user.model");

module.exports.getOwnerById = async (id) => {
  return await User.findOne({
    _id: id,
  });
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

  return await User.updateOne({ _id: userId }, update);
};
