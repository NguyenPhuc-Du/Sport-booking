const crypto = require("crypto");
const qs = require("qs");

function sortObject(obj) {
  const sorted = {};
  Object.keys(obj)
    .sort()
    .forEach((key) => {
      sorted[key] = encodeURIComponent(obj[key]).replace(/%20/g, "+");
    });
  return sorted;
}

function hmacSha512(secret, data) {
  return crypto.createHmac("sha512", secret).update(data, "utf-8").digest("hex");
}

function formatDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  // VNPay expects GMT+7 (Asia/Ho_Chi_Minh) YYYYMMDDHHmmss
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || "00";
  return (
    get("year") +
    get("month") +
    get("day") +
    get("hour") +
    get("minute") +
    get("second")
  );
}

function createPaymentUrl({
  amount,
  orderId,
  orderInfo,
  ipAddr,
  locale = "vn",
  expireAt = null,
}) {
  const now = new Date();
  const createDate = formatDate(now);
  const targetExpire =
    expireAt && new Date(expireAt).getTime() > now.getTime() + 60 * 1000
      ? new Date(expireAt)
      : new Date(now.getTime() + 15 * 60 * 1000);
  const expireDate = formatDate(targetExpire);

  let vnpParams = {
    vnp_Version: "2.1.0",
    vnp_Command: "pay",
    vnp_TmnCode: process.env.VNP_TMN_CODE,
    vnp_Amount: Math.round(amount) * 100, // VNPay tính theo đơn vị x100
    vnp_CurrCode: "VND",
    vnp_TxnRef: orderId,
    vnp_OrderInfo: orderInfo,
    vnp_OrderType: "other",
    vnp_Locale: locale,
    vnp_ReturnUrl: process.env.VNP_RETURN_URL,
    vnp_IpAddr: ipAddr || "127.0.0.1",
    vnp_CreateDate: createDate,
    vnp_ExpireDate: expireDate,
  };

  vnpParams = sortObject(vnpParams);
  const signData = qs.stringify(vnpParams, { encode: false });
  const secureHash = hmacSha512(process.env.VNP_HASH_SECRET, signData);

  vnpParams.vnp_SecureHash = secureHash;
  return {
    url: `${process.env.VNP_URL}?${qs.stringify(vnpParams, { encode: false })}`,
    createDate,
    expireDate,
  };
}

function verifyCallback(query) {
  const params = { ...query };
  const secureHash = params.vnp_SecureHash;
  delete params.vnp_SecureHash;
  delete params.vnp_SecureHashType;

  const sorted = sortObject(params);
  const signData = qs.stringify(sorted, { encode: false });
  const check = hmacSha512(process.env.VNP_HASH_SECRET, signData);

  return {
    valid: Boolean(secureHash) && check === secureHash,
    responseCode: params.vnp_ResponseCode,
    txnRef: params.vnp_TxnRef,
    transactionNo: params.vnp_TransactionNo || null,
    payDate: params.vnp_PayDate || null,
    bankCode: params.vnp_BankCode || null,
    amount: Number(params.vnp_Amount || 0) / 100,
    raw: query,
  };
}

function hasGatewayApi() {
  return Boolean(
    process.env.VNP_API_URL &&
      process.env.VNP_TMN_CODE &&
      process.env.VNP_HASH_SECRET,
  );
}

/**
 * VNPay QueryDR API (server-to-server transaction status check).
 * Safely returns { skipped: true } when VNP_API_URL is not configured.
 */
async function queryTransaction({ txnRef, transactionDate, ipAddr = "127.0.0.1" }) {
  if (!hasGatewayApi() || !txnRef || !transactionDate) {
    return { skipped: true };
  }
  const requestId = `Q${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
  const version = "2.1.0";
  const command = "querydr";
  const tmnCode = process.env.VNP_TMN_CODE;
  const orderInfo = `Kiem tra giao dich ${txnRef}`;
  const createDate = formatDate(new Date());

  const data = [
    requestId,
    version,
    command,
    tmnCode,
    txnRef,
    transactionDate,
    createDate,
    ipAddr,
    orderInfo,
  ].join("|");
  const secureHash = hmacSha512(process.env.VNP_HASH_SECRET, data);

  try {
    const res = await fetch(process.env.VNP_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vnp_RequestId: requestId,
        vnp_Version: version,
        vnp_Command: command,
        vnp_TmnCode: tmnCode,
        vnp_TxnRef: txnRef,
        vnp_OrderInfo: orderInfo,
        vnp_TransactionDate: transactionDate,
        vnp_CreateDate: createDate,
        vnp_IpAddr: ipAddr,
        vnp_SecureHash: secureHash,
      }),
    });
    const payload = await res.json();
    return {
      skipped: false,
      ok: payload.vnp_ResponseCode === "00" && payload.vnp_TransactionStatus === "00",
      responseCode: payload.vnp_ResponseCode,
      transactionStatus: payload.vnp_TransactionStatus,
      transactionNo: payload.vnp_TransactionNo || null,
      amount: Number(payload.vnp_Amount || 0) / 100,
      raw: payload,
    };
  } catch (error) {
    return { skipped: false, ok: false, error: error.message };
  }
}

/**
 * VNPay Refund API (02 = full refund, 03 = partial refund).
 * Safely returns { skipped: true } when VNP_API_URL is not configured.
 */
async function requestRefund({
  txnRef,
  amount,
  transactionNo,
  transactionDate,
  isFull = true,
  createBy = "system",
  ipAddr = "127.0.0.1",
}) {
  if (!hasGatewayApi() || !txnRef || !transactionDate || !amount) {
    return { skipped: true };
  }
  const requestId = `RF${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
  const version = "2.1.0";
  const command = "refund";
  const tmnCode = process.env.VNP_TMN_CODE;
  const transactionType = isFull ? "02" : "03";
  const vnpAmount = Math.round(amount) * 100;
  const orderInfo = `Hoan tien giao dich ${txnRef}`;
  const createDate = formatDate(new Date());

  const data = [
    requestId,
    version,
    command,
    tmnCode,
    transactionType,
    txnRef,
    vnpAmount,
    transactionNo || "0",
    transactionDate,
    createBy,
    createDate,
    ipAddr,
    orderInfo,
  ].join("|");
  const secureHash = hmacSha512(process.env.VNP_HASH_SECRET, data);

  try {
    const res = await fetch(process.env.VNP_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vnp_RequestId: requestId,
        vnp_Version: version,
        vnp_Command: command,
        vnp_TmnCode: tmnCode,
        vnp_TransactionType: transactionType,
        vnp_TxnRef: txnRef,
        vnp_Amount: vnpAmount,
        vnp_TransactionNo: transactionNo || "0",
        vnp_TransactionDate: transactionDate,
        vnp_CreateBy: createBy,
        vnp_CreateDate: createDate,
        vnp_IpAddr: ipAddr,
        vnp_OrderInfo: orderInfo,
        vnp_SecureHash: secureHash,
      }),
    });
    const payload = await res.json();
    return {
      skipped: false,
      ok: payload.vnp_ResponseCode === "00",
      responseCode: payload.vnp_ResponseCode,
      raw: payload,
    };
  } catch (error) {
    return { skipped: false, ok: false, error: error.message };
  }
}

module.exports = {
  createPaymentUrl,
  verifyCallback,
  queryTransaction,
  requestRefund,
  hasGatewayApi,
};
