const { supplierRepository: Supplier } = require("../../repositories/supplier.repository");
const { rememberOwnerCache, clearOwnerCache } = require("../../helpers/owner-cache");

function normalizeStatus(status) {
  return status === "inactive" ? "inactive" : "active";
}

function clearSupplierCache(ownerId) {
  clearOwnerCache(`owner:suppliers:${ownerId}`);
}

function listCachedSuppliers(ownerId) {
  return rememberOwnerCache(`owner:suppliers:${ownerId}`, () => {
    return Supplier.find({ ownerId }).sort({ createdAt: -1 }).lean();
  });
}

module.exports.getSupplier = async (ownerId, id) => {
  return await Supplier.findOne({ _id: id, ownerId }).lean();
};

module.exports.createSupplier = async (ownerId, body) => {
  const created = await Supplier.create({
    ownerId,
    name: body.name,
    phone: body.phone,
    address: body.address,
    note: body.note,
    status: normalizeStatus(body.status),
  });
  clearSupplierCache(ownerId);
  return created;
};

module.exports.updateSupplier = async (ownerId, id, body) => {
  const updated = await Supplier.findOneAndUpdate(
    { _id: id, ownerId },
    {
      name: body.name,
      phone: body.phone,
      address: body.address,
      note: body.note,
      status: normalizeStatus(body.status),
    },
    { returnDocument: "after" },
  );
  if (!updated) throw new Error("Không tìm thấy nhà cung cấp");
  clearSupplierCache(ownerId);
  return updated;
};

module.exports.updateSupplierStatus = async (ownerId, id, status) => {
  const updated = await Supplier.findOneAndUpdate(
    { _id: id, ownerId },
    { status: normalizeStatus(status) },
    { returnDocument: "after" },
  );
  if (!updated) throw new Error("Không tìm thấy nhà cung cấp");
  clearSupplierCache(ownerId);
  return updated;
};

module.exports.listCachedSuppliers = listCachedSuppliers;
