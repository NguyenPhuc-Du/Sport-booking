const Supplier = require("../models/supplier.model");
const { BaseRepository } = require("./base.repository");

class SupplierRepository extends BaseRepository {
  constructor() {
    super(Supplier);
  }
}

module.exports = {
  supplierRepository: new SupplierRepository(),
  SupplierRepository,
};
