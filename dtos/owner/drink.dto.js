function venueIdOf(value) {
  return String(value && value._id ? value._id : value || "");
}

function toDrinkCatalogDto(drinks = [], withCostPrice = false) {
  return drinks.map((item) => ({
    id: String(item._id),
    name: item.name,
    price: Number(item.price) || 0,
    ...(withCostPrice ? { costPrice: Number(item.costPrice) || 0 } : {}),
    stock: Number(item.stock) || 0,
    image: item.image || "",
    venueId: venueIdOf(item.venueId),
    status: item.status,
  }));
}

function toCreateDrinkDto(data = {}) {
  return {
    name: data.name,
    venueId: data.venueId,
    image: data.image,
    price: Number(data.price),
    costPrice: Number(data.price) || 0,
    stock: 0,
    supplier: "",
    status: data.status === "inactive" ? "inactive" : "active",
  };
}

function toUpdateDrinkDto(data = {}) {
  const update = {
    name: data.name,
    venueId: data.venueId,
    price: Number(data.price),
    status: data.status,
  };
  if (data.image) update.image = data.image;
  return update;
}

module.exports = {
  venueIdOf,
  toDrinkCatalogDto,
  toCreateDrinkDto,
  toUpdateDrinkDto,
};
