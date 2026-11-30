const TEXT_OPERATORS = [
  ["contains", "chứa (%N%)"],
  ["eq", "bằng"],
  ["starts", "bắt đầu bằng"],
  ["ends", "kết thúc bằng"],
  ["ne", "không phải"],
  ["ncontains", "không chứa"],
];

function buildFilterQuery(rows) {
  const validRows = rows.filter((item) => item.field).slice(0, 1);
  if (!validRows.length) return { error: "Chọn trường cần lọc." };
  const item = validRows[0];
  const params = {};
  if (item.from || item.to) {
    if (!item.from || !item.to) return { error: "Chọn đủ từ ngày và đến ngày." };
    if (item.from > item.to) return { error: "Từ ngày phải trước hoặc trùng đến ngày." };
    const dateField = item.field || "createdAt";
    params.t1 = dateField;
    params.o1 = "gte";
    params.v1 = item.from;
    params.t2 = dateField;
    params.o2 = "lte";
    params.v2 = item.to;
    params.l2 = "and";
    return { params };
  }
  if (!item.value || !String(item.value).trim()) {
    return { error: "Nhập giá trị để lọc." };
  }
  params.t1 = item.field;
  params.o1 = item.operator || "contains";
  params.v1 = String(item.value).trim();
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
    return { rows: [{ field: first.field, from: first.value, to: second.value }] };
  }
  return { rows: first ? [first] : [] };
}

function getOperatorLabel(code) {
  const found = TEXT_OPERATORS.find((item) => item[0] === code);
  return found ? found[1] : code;
}

const api = { TEXT_OPERATORS, buildFilterQuery, parseFilterConditions, getOperatorLabel };
if (typeof module === "object" && module.exports) module.exports = api;
else window.FilterLogic = api;
