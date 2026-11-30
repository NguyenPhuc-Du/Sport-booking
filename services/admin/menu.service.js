const MenuItem = require("../../models/menu-item.model");
const { remember, SESSION_TTL_MS } = require("./admin-cache");

function buildMenuTreeForPermissions(permissions, items) {
  const allowed = new Set(permissions || []);
  const rows = items || [];
  const visible = rows.filter((item) => {
    if (!item.requiredPermission) return true;
    return allowed.has(item.requiredPermission);
  });
  const childrenOf = new Map();
  visible.forEach((item) => {
    const key = item.parentCode || "";
    if (!childrenOf.has(key)) childrenOf.set(key, []);
    childrenOf.get(key).push(item);
  });
  childrenOf.forEach((list) => list.sort((a, b) => a.order - b.order));
  return (childrenOf.get("") || [])
    .map((item) => ({
      ...item,
      children: item.path ? [] : childrenOf.get(item.code) || [],
    }))
    .filter((item) => item.path || item.children.length);
}

async function getMenuForUser(permissions) {
  const items = await remember("menu", SESSION_TTL_MS, () =>
    MenuItem.find().sort({ order: 1 }).lean(),
  );
  return buildMenuTreeForPermissions(permissions, items);
}

module.exports = {
  buildMenuTreeForPermissions,
  getMenuForUser,
};
