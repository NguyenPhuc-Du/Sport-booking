const { userRepository: User } = require("../../repositories/user.repository");
const { toOwnerProfileUpdateDto } = require("../../dtos/owner/profile.dto");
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
  const update = toOwnerProfileUpdateDto(body);
  const result = await User.updateOne({ _id: userId }, { $set: update });
  cache.forget(`owner:auth:${userId}`);
  clearCache();
  return result;
};
