function normalizePage(page, pageSize) {
  const asked = Number(pageSize);
  const size = asked >= 1 && asked <= 100 ? Math.floor(asked) : 10;
  const current = Math.max(parseInt(page, 10) || 1, 1);
  return { page: current, pageSize: size };
}

function buildPageList(current, total) {
  const pages = [];
  for (let i = 1; i <= total; i += 1) {
    const near = i === 1 || i === total || Math.abs(i - current) <= 1;
    if (near) pages.push(i);
    else if (pages[pages.length - 1] !== "…") pages.push("…");
  }
  return pages;
}

function queryPageItems(input, filter, page, pageSize) {
  let query = input.model
    .find(filter)
    .sort(input.sort || { createdAt: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize);
  if (input.select) query = query.select(input.select);
  if (input.populate) query = query.populate(input.populate);
  return query.lean();
}

async function paginateModel(input) {
  const safe = normalizePage(input.page, input.pageSize);
  const filter = input.filter || {};
  const [total, firstItems] = await Promise.all([
    input.model.countDocuments(filter),
    queryPageItems(input, filter, safe.page, safe.pageSize),
  ]);
  const totalPages = Math.max(Math.ceil(total / safe.pageSize), 1);
  const page = Math.min(safe.page, totalPages);
  const items =
    page === safe.page
      ? firstItems
      : await queryPageItems(input, filter, page, safe.pageSize);
  const from = total === 0 ? 0 : (page - 1) * safe.pageSize + 1;
  const to = total === 0 ? 0 : from + items.length - 1;
  return {
    items,
    total,
    page,
    pageSize: safe.pageSize,
    totalPages,
    from,
    to,
    hasPrev: page > 1,
    hasNext: page < totalPages,
    pageList: buildPageList(page, totalPages),
  };
}

function paginateArray(items, page, pageSize) {
  const list = Array.isArray(items) ? items : [];
  const safe = normalizePage(page, pageSize);
  const total = list.length;
  const totalPages = Math.max(Math.ceil(total / safe.pageSize), 1);
  const current = Math.min(safe.page, totalPages);
  const start = (current - 1) * safe.pageSize;
  const slice = list.slice(start, start + safe.pageSize);
  const from = total === 0 ? 0 : start + 1;
  const to = total === 0 ? 0 : start + slice.length;
  return {
    items: slice,
    total,
    page: current,
    pageSize: safe.pageSize,
    totalPages,
    from,
    to,
    hasPrev: current > 1,
    hasNext: current < totalPages,
    pageList: buildPageList(current, totalPages),
  };
}

function attachPaginationLinks(pagination, path, query, pageKey) {
  const paramKey = pageKey || "page";
  const base = query || {};
  const hrefFor = (page) => {
    const params = new URLSearchParams();
    Object.entries(base).forEach(([key, value]) => {
      if (value != null && value !== "" && key !== paramKey) {
        params.set(key, String(value));
      }
    });
    params.set(paramKey, String(page));
    return `${path}?${params.toString()}`;
  };
  return {
    ...pagination,
    prevHref: pagination.hasPrev ? hrefFor(pagination.page - 1) : "",
    nextHref: pagination.hasNext ? hrefFor(pagination.page + 1) : "",
    links: pagination.pageList.map((item) =>
      item === "…"
        ? { gap: true }
        : { label: item, href: hrefFor(item), active: item === pagination.page },
    ),
  };
}

module.exports = {
  normalizePage,
  buildPageList,
  paginateModel,
  paginateArray,
  attachPaginationLinks,
};
