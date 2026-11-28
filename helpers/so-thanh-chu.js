const SO = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const BAC = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ"];

/**
 * Đọc một nhóm 3 chữ số. dayDu = true khi còn nhóm lớn hơn, để đọc đủ "không trăm".
 * @param {number} n 0–999
 * @param {boolean} dayDu
 * @returns {string}
 */
function docNhom(n, dayDu) {
  const tram = Math.floor(n / 100);
  const chuc = Math.floor((n % 100) / 10);
  const don = n % 10;
  const phan = [];
  if (tram > 0) phan.push(`${SO[tram]} trăm`);
  else if (dayDu && n > 0) phan.push("không trăm");
  if (chuc > 1) {
    phan.push(`${SO[chuc]} mươi`);
    if (don === 1) phan.push("mốt");
    else if (don === 4) phan.push("tư");
    else if (don === 5) phan.push("lăm");
    else if (don > 0) phan.push(SO[don]);
  } else if (chuc === 1) {
    phan.push("mười");
    if (don === 5) phan.push("lăm");
    else if (don > 0) phan.push(SO[don]);
  } else if (don > 0) {
    if (tram > 0 || dayDu) phan.push("lẻ");
    phan.push(SO[don]);
  }
  return phan.join(" ");
}

/**
 * Đọc số nguyên không âm.
 * @param {number} value
 * @returns {string}
 */
function docSo(value) {
  const n = Math.floor(Math.abs(Number(value) || 0));
  if (n === 0) return "không";
  const nhom = [];
  let con = n;
  while (con > 0) {
    nhom.push(con % 1000);
    con = Math.floor(con / 1000);
  }
  const cau = [];
  for (let i = nhom.length - 1; i >= 0; i -= 1) {
    if (!nhom[i]) continue;
    cau.push(docNhom(nhom[i], i < nhom.length - 1));
    if (BAC[i]) cau.push(BAC[i]);
  }
  const chu = cau.join(" ").replace(/\s+/g, " ").trim();
  return chu.charAt(0).toUpperCase() + chu.slice(1);
}

/**
 * Số tiền bằng chữ, dùng cho hóa đơn.
 * @param {number} value
 * @returns {string} Ví dụ "Một triệu năm trăm chín mươi tám nghìn đồng".
 */
function docTien(value) {
  const n = Math.round(Number(value) || 0);
  if (n < 0) return `Âm ${docTien(Math.abs(n)).replace(/^Âm /, "")}`;
  return `${docSo(n)} đồng`;
}

module.exports = { docSo, docTien };
