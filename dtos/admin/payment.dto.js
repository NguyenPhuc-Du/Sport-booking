function toPaymentChannelDto(effect) {
  return Number(effect) > 0
    ? { code: "platform", label: "Nền tảng" }
    : { code: "cash", label: "Tiền mặt" };
}

function normalizeChannelParam(raw) {
  if (raw === "cash" || raw === "tien-mat") return "cash";
  if (raw === "platform" || raw === "nen-tang") return "platform";
  return "";
}

module.exports = {
  toPaymentChannelDto,
  normalizeChannelParam,
};
