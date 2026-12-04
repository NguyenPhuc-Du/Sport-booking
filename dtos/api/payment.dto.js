function toVnpayInvalidSignatureDto() {
  return {
    RspCode: "97",
    Message: "Invalid signature",
  };
}

module.exports = {
  toVnpayInvalidSignatureDto,
};
