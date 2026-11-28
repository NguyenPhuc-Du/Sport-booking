/**
 * Đổi hàng trên drawer thành tham số t1/t2. Không đụng DOM để test được.
 */
const TOAN_CHU = [
  ["contains", "chứa"],
  ["eq", "bằng"],
  ["starts", "bắt đầu bằng"],
  ["ne", "không phải"],
  ["ncontains", "không chứa"],
];

/**
 * @param {Array<object>} hang Điều kiện người dùng đang sửa.
 * @param {"and"|"or"} cheDo Ghép hai điều kiện chữ.
 * @returns {{gan: object}|{loi: string}}
 */
function doiQuery(hang, cheDo) {
  const du = hang.filter((item) => item.truong);
  if (du.length > 2) return { loi: "Chỉ lọc được 2 điều kiện một lần." };
  const ngayThieu = du.find((item) => item.truong === "createdAt" && !item.giaTri && (!item.tu || !item.den));
  if (ngayThieu) return { loi: "Chọn đủ từ ngày và đến ngày." };
  const khoang = du.filter((item) => item.tu || item.den);
  if (khoang.length && du.length > 1) return { loi: "Khoảng ngày đã dùng hết 2 điều kiện. Hãy bỏ điều kiện kia." };
  const gan = {};
  if (khoang.length) {
    if (khoang[0].tu > khoang[0].den) return { loi: "Từ ngày phải trước hoặc trùng đến ngày." };
    gan.t1 = "createdAt";
    gan.o1 = "gte";
    gan.v1 = khoang[0].tu;
    gan.t2 = "createdAt";
    gan.o2 = "lte";
    gan.v2 = khoang[0].den;
    gan.l2 = "and";
    return { gan };
  }
  const co = [];
  du.forEach((item) => {
    if (!item.giaTri || !String(item.giaTri).trim()) return;
    co.push(item);
  });
  co.forEach((item, index) => {
    const so = index + 1;
    gan[`t${so}`] = item.truong;
    gan[`o${so}`] = item.toan || "contains";
    gan[`v${so}`] = String(item.giaTri).trim();
  });
  if (co.length === 2) gan.l2 = cheDo === "or" ? "or" : cheDo === "not" ? "not" : "and";
  if (du.length && !co.length) return { loi: "Nhập giá trị cho điều kiện." };
  return { gan };
}

/**
 * Đọc t1/t2 trên URL. Hai mốc ngày tạo gộp thành một khoảng.
 * @param {object} p Tham số đã có t1, o1, v1, t2, o2, v2, l2.
 * @returns {{cheDo: string, hang: object[]}}
 */
function docDieuKien(p) {
  const mot = (truong, toan, giaTri) => (truong && giaTri ? { truong, toan: toan || "contains", giaTri } : null);
  const a = mot(p.t1, p.o1, p.v1);
  const b = mot(p.t2, p.o2, p.v2);
  const gop = a && b && a.truong === "createdAt" && b.truong === "createdAt" && a.toan === "gte" && b.toan === "lte";
  if (gop) return { cheDo: "and", hang: [{ truong: "createdAt", tu: a.giaTri, den: b.giaTri }] };
  return { cheDo: p.l2 === "or" ? "or" : p.l2 === "not" ? "not" : "and", hang: [a, b].filter(Boolean) };
}

function nhanToan(ma) {
  const thay = TOAN_CHU.find((item) => item[0] === ma);
  return thay ? thay[1] : ma;
}

const api = { TOAN_CHU, doiQuery, docDieuKien, nhanToan };
if (typeof module === "object" && module.exports) module.exports = api;
else window.BoLocLogic = api;
