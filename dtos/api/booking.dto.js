function toCreateBookingInputDto(req, ipAddr) {
  return {
    userId: req.auth.userId,
    body: req.body,
    ipAddr,
  };
}

function toRetryPaymentInputDto(req, ipAddr) {
  return {
    userId: req.auth.userId,
    code: req.params.code,
    ipAddr,
  };
}

module.exports = {
  toCreateBookingInputDto,
  toRetryPaymentInputDto,
};
