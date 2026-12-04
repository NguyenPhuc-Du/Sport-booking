const { validateAndFormatBankAccount } = require("../../helpers/vietnam-banks");

function toOwnerProfileUpdateDto(body = {}) {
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

  return update;
}

module.exports = {
  toOwnerProfileUpdateDto,
};
