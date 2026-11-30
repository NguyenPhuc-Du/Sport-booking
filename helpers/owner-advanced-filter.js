const { buildCondition, combineConditions } = require("../services/owner/advanced-search");

function readAdvQuery(query = {}) {
  return {
    t1: String(query.t1 || ""),
    o1: String(query.o1 || ""),
    v1: String(query.v1 || ""),
    t2: String(query.t2 || ""),
    o2: String(query.o2 || ""),
    v2: String(query.v2 || ""),
    l2: String(query.l2 || "and"),
    sort: String(query.sort || ""),
    dir: query.dir === "asc" ? "asc" : "",
  };
}

function mergeAdvanced(find, query, fieldTypes) {
  const adv = readAdvQuery(query);
  const combined = combineConditions(
    buildCondition(adv.t1, adv.o1, String(adv.v1).trim(), fieldTypes[adv.t1]),
    buildCondition(adv.t2, adv.o2, String(adv.v2).trim(), fieldTypes[adv.t2]),
    adv.l2,
  );
  if (!combined) return find;
  if (!find || !Object.keys(find).length) return combined;
  return { $and: [find, combined] };
}

function pickSort(query, sortable, fallback) {
  const adv = readAdvQuery(query);
  const field = sortable[adv.sort] ? adv.sort : "";
  if (!field) return fallback;
  const dir = adv.dir === "asc" ? 1 : -1;
  return { [sortable[field]]: dir };
}

function advFilterFields(query) {
  const adv = readAdvQuery(query);
  return {
    t1: adv.t1,
    o1: adv.o1,
    v1: adv.v1,
    t2: adv.t2,
    o2: adv.o2,
    v2: adv.v2,
    l2: adv.l2,
    sort: adv.sort,
    dir: adv.dir,
  };
}

module.exports = {
  readAdvQuery,
  mergeAdvanced,
  pickSort,
  advFilterFields,
};