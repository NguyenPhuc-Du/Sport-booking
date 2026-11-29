module.exports = (query) => {
  const objectSearch = {
    keyword: "",
  };

  if (query && query.keyword) {
    const keyword = String(query.keyword).trim();
    if (keyword) {
      objectSearch.keyword = keyword;
      const safe = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      objectSearch.regex = new RegExp(safe, "i");
    }
  }
  return objectSearch;
};