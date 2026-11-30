/**
 * Owner advanced search — same operators as admin (%N% contains / starts / ends / eq…).
 * Kept under services/owner so owner list services do not depend on admin modules.
 */
const { escapeRegex } = require("../../helpers/query-filter");
const { parseBoundaryDate } = require("../../helpers/format");

const ALLOWED_OPERATORS = [
  "eq",
  "ne",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "starts",
  "ends",
  "ncontains",
];

function buildCondition(field, operator, value, fieldType) {
  if (!fieldType || !ALLOWED_OPERATORS.includes(operator) || !value) return null;
  if (fieldType === "so" || fieldType === "number") {
    return compareNumber(field, operator, value);
  }
  if (fieldType === "ngay" || fieldType === "date") {
    return compareDate(field, operator, value);
  }
  return compareString(field, operator, value);
}

function combineConditions(first, second, logicOp) {
  if (!first && !second) return null;
  if (first && !second) return first;
  if (!first && second) return logicOp === "not" ? { $nor: [second] } : second;
  if (logicOp === "or") return { $or: [first, second] };
  if (logicOp === "not") return { $and: [first, { $nor: [second] }] };
  return { $and: [first, second] };
}

function compareString(field, operator, value) {
  const escaped = escapeRegex(value);
  if (operator === "contains") return { [field]: new RegExp(escaped, "i") };
  if (operator === "starts") return { [field]: new RegExp(`^${escaped}`, "i") };
  if (operator === "ends") return { [field]: new RegExp(`${escaped}$`, "i") };
  if (operator === "eq") return { [field]: new RegExp(`^${escaped}$`, "i") };
  if (operator === "ncontains") return { [field]: { $not: new RegExp(escaped, "i") } };
  if (operator === "ne") return { [field]: { $not: new RegExp(`^${escaped}$`, "i") } };
  const op = { gt: "$gt", gte: "$gte", lt: "$lt", lte: "$lte" }[operator];
  return op ? { [field]: { [op]: value } } : null;
}

function compareNumber(field, operator, value) {
  const num = Number(
    String(value).replace(/\s/g, "").replace(/\./g, "").replace(",", "."),
  );
  if (Number.isNaN(num)) return null;
  if (operator === "eq" || operator === "contains") return { [field]: num };
  if (operator === "ne") return { [field]: { $ne: num } };
  const op = { gt: "$gt", gte: "$gte", lt: "$lt", lte: "$lte" }[operator];
  return op ? { [field]: { [op]: num } } : null;
}

function compareDate(field, operator, value) {
  const startOfDay = parseBoundaryDate(value, false);
  if (!startOfDay || Number.isNaN(startOfDay.getTime())) return null;
  const nextDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);
  if (operator === "eq" || operator === "contains") {
    return { [field]: { $gte: startOfDay, $lt: nextDay } };
  }
  if (operator === "ne") {
    return { $or: [{ [field]: { $lt: startOfDay } }, { [field]: { $gte: nextDay } }] };
  }
  if (operator === "gt") return { [field]: { $gte: nextDay } };
  if (operator === "gte") return { [field]: { $gte: startOfDay } };
  if (operator === "lt") return { [field]: { $lt: startOfDay } };
  if (operator === "lte") return { [field]: { $lt: nextDay } };
  return null;
}

module.exports = {
  buildCondition,
  combineConditions,
};
