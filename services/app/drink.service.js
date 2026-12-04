const mongoose = require("mongoose");
const { drinkRepository: Drink } = require("../../repositories/drink.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { clearOwnerCache } = require("../../helpers/owner-cache");

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const MAX_QTY = 20;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function importPrice(item) {
  const cost = Number(item.costPrice);
  if (Number.isFinite(cost) && cost > 0) return cost;
  return Number(item.price) || 0;
}

function sellPrice(item) {
  return Math.floor((importPrice(item) * 130) / 100);
}

function publicDrink(item) {
  return {
    id: String(item._id),
    name: item.name,
    image: item.image || "",
    price: sellPrice(item),
    stock: item.stock,
  };
}

async function listForVenue(venueId) {
  if (!OBJECT_ID.test(String(venueId || ""))) return [];
  const items = await Drink.find({
    venueId,
    status: "active",
    stock: { $gt: 0 },
  })
    .select("name image price costPrice stock")
    .sort({ name: 1 })
    .lean();
  return items.map(publicDrink);
}

async function snapshotDrinks(venueId, rawItems) {
  const items = Array.isArray(rawItems) ? rawItems : [];
  if (!items.length) return { drinks: [], drinkTotal: 0 };

  const requested = [];
  const seen = new Set();

  for (const item of items) {
    const qty = Number(item.qty);
    if (!Number.isInteger(qty) || qty < 1) {
      throw httpError(400, "Số lượng nước không hợp lệ");
    }
    if (qty > MAX_QTY) {
      throw httpError(400, `Mỗi món tối đa ${MAX_QTY} sản phẩm`);
    }

    const id = String(item.drinkId || item.id || "");
    if (!OBJECT_ID.test(id)) {
      throw httpError(400, "Món nước không hợp lệ");
    }
    if (seen.has(id)) {
      throw httpError(400, "Mỗi món chỉ được chọn một lần");
    }
    seen.add(id);
    requested.push({ id, qty });
  }

  const found = await Drink.find({
    _id: { $in: requested.map((r) => r.id) },
    venueId,
    status: "active",
  })
    .select("name price costPrice stock")
    .lean();
  const drinkById = new Map(found.map((d) => [String(d._id), d]));

  const lines = [];
  for (const reqItem of requested) {
    const drink = drinkById.get(reqItem.id);
    if (!drink) throw httpError(404, "Không tìm thấy món nước của cơ sở này");
    if (drink.stock < reqItem.qty) {
      throw httpError(409, `${drink.name} chỉ còn ${drink.stock} sản phẩm`);
    }

    lines.push({
      drinkId: drink._id,
      name: drink.name,
      price: sellPrice(drink),
      qty: reqItem.qty,
    });
  }

  const drinkTotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  return { drinks: lines, drinkTotal };
}

async function decrementStock(drinks) {
  if (!drinks || !drinks.length) return;
  const taken = [];
  try {
    for (const line of drinks) {
      const updated = await Drink.findOneAndUpdate(
        { _id: line.drinkId, stock: { $gte: line.qty } },
        { $inc: { stock: -line.qty } },
        { returnDocument: "after" },
      );
      if (!updated) {
        await restoreStock(taken);
        throw httpError(409, `${line.name} vừa hết hàng`);
      }
      taken.push(line);
    }
  } finally {
    clearOwnerCache("owner:drinks:");
  }
}

async function restoreStock(drinks) {
  const lines = (drinks || []).filter((line) => line.drinkId && line.qty);
  if (!lines.length) return;
  try {
    await Drink.bulkWrite(
      lines.map((line) => ({
        updateOne: {
          filter: { _id: line.drinkId },
          update: { $inc: { stock: line.qty } },
        },
      })),
    );
  } finally {
    clearOwnerCache("owner:drinks:");
  }
}

async function releaseDrinks(bookingId) {
  if (!bookingId || !mongoose.Types.ObjectId.isValid(bookingId)) return;
  const booking = await Booking.findOneAndUpdate(
    { _id: bookingId, stockReleased: { $ne: true } },
    { $set: { stockReleased: true } },
    { returnDocument: "before" },
  );
  if (!booking) return;
  await restoreStock(booking.drinks);
}

module.exports = {
  listForVenue,
  snapshotDrinks,
  decrementStock,
  restoreStock,
  releaseDrinks,
};
