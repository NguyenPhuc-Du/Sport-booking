const TEXT_OPERATORS = [
  ["contains", "chứa (%N%)"],
  ["eq", "bằng"],
  ["starts", "bắt đầu bằng"],
  ["ends", "kết thúc bằng"],
  ["ne", "không phải"],
  ["ncontains", "không chứa"],
];

function buildFilterQuery(rows, joinMode) {
  const validRows = rows.filter((item) => item.field);
  if (validRows.length > 2) return { error: "Chỉ lọc được 2 điều kiện một lần." };
  const dateRanges = validRows.filter((item) => item.from || item.to);
  const missingDate = dateRanges.find((item) => !item.from || !item.to);
  if (missingDate) return { error: "Chọn đủ từ ngày và đến ngày." };
  if (dateRanges.length && validRows.length > 1) {
    return { error: "Khoảng ngày đã dùng hết 2 điều kiện. Hãy bỏ điều kiện kia." };
  }
  const params = {};
  if (dateRanges.length) {
    if (dateRanges[0].from > dateRanges[0].to) return { error: "Từ ngày phải trước hoặc trùng đến ngày." };
    const dateField = dateRanges[0].field || "createdAt";
    params.t1 = dateField;
    params.o1 = "gte";
    params.v1 = dateRanges[0].from;
    params.t2 = dateField;
    params.o2 = "lte";
    params.v2 = dateRanges[0].to;
    params.l2 = "and";
    return { params };
  }
  const active = [];
  validRows.forEach((item) => {
    if (!item.value || !String(item.value).trim()) return;
    active.push(item);
  });
  active.forEach((item, index) => {
    const num = index + 1;
    params[`t${num}`] = item.field;
    params[`o${num}`] = item.operator || "contains";
    params[`v${num}`] = String(item.value).trim();
  });
  if (active.length === 2) params.l2 = joinMode === "or" ? "or" : joinMode === "not" ? "not" : "and";
  if (validRows.length && !active.length) return { error: "Nhập giá trị cho điều kiện." };
  return { params };
}

function parseFilterConditions(p) {
  const toCondition = (field, operator, value) => (field && value ? { field, operator: operator || "contains", value } : null);
  const first = toCondition(p.t1, p.o1, p.v1);
  const second = toCondition(p.t2, p.o2, p.v2);
  const isDateRange =
    first &&
    second &&
    first.field === second.field &&
    first.operator === "gte" &&
    second.operator === "lte";
  if (isDateRange) {
    return { joinMode: "and", rows: [{ field: first.field, from: first.value, to: second.value }] };
  }
  return { joinMode: p.l2 === "or" ? "or" : p.l2 === "not" ? "not" : "and", rows: [first, second].filter(Boolean) };
}

function getOperatorLabel(code) {
  const found = TEXT_OPERATORS.find((item) => item[0] === code);
  return found ? found[1] : code;
}

const api = { TEXT_OPERATORS, buildFilterQuery, parseFilterConditions, getOperatorLabel };
if (typeof module === "object" && module.exports) module.exports = api;
else window.FilterLogic = api;
