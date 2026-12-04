const mongoose = require("mongoose");

const TZ = "Asia/Ho_Chi_Minh";

class BaseRepository {
  constructor(model) {
    this.model = model;
  }

  build(doc) {
    return new this.model(doc);
  }

  find(filter = {}, projection, options) {
    return this.model.find(filter, projection, options);
  }

  findOne(filter = {}, projection, options) {
    return this.model.findOne(filter, projection, options);
  }

  findById(id, projection, options) {
    return this.model.findById(id, projection, options);
  }

  create(doc, options) {
    return this.model.create(doc, options);
  }

  insertMany(docs, options) {
    return this.model.insertMany(docs, options);
  }

  updateOne(filter, update, options) {
    return this.model.updateOne(filter, update, options);
  }

  updateMany(filter, update, options) {
    return this.model.updateMany(filter, update, options);
  }

  findOneAndUpdate(filter, update, options) {
    return this.model.findOneAndUpdate(filter, update, options);
  }

  findByIdAndUpdate(id, update, options) {
    return this.model.findByIdAndUpdate(id, update, options);
  }

  deleteOne(filter, options) {
    return this.model.deleteOne(filter, options);
  }

  deleteMany(filter, options) {
    return this.model.deleteMany(filter, options);
  }

  countDocuments(filter = {}) {
    return this.model.countDocuments(filter);
  }

  exists(filter = {}) {
    return this.model.exists(filter);
  }

  distinct(field, filter = {}) {
    return this.model.distinct(field, filter);
  }

  aggregate(pipeline = []) {
    return this.model.aggregate(pipeline);
  }

  bulkWrite(operations, options) {
    return this.model.bulkWrite(operations, options);
  }

  findPaginated(filter = {}, options = {}) {
    const {
      sort = { createdAt: -1 },
      pagination = null,
      select = "",
      populate = null,
    } = options;
    let query = this.model.find(filter);
    if (select) query = query.select(select);
    if (populate) query = query.populate(populate);
    query = query.sort(sort);
    if (pagination && pagination.limitPage > 0) {
      query = query.skip(pagination.skipPage || 0).limit(pagination.limitPage);
    }
    return query.lean();
  }

  async findByIds(rawIds = [], select = "") {
    const validIds = [
      ...new Set(
        (rawIds || [])
          .map((id) => String(id && id._id ? id._id : id || ""))
          .filter((id) => mongoose.Types.ObjectId.isValid(id)),
      ),
    ];
    if (!validIds.length) return [];
    let query = this.model.find({ _id: { $in: validIds } });
    if (select) query = query.select(select);
    return query.lean();
  }

  async aggregateTotalAndCount(match = {}, amountField = "amount") {
    const rows = await this.model.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalAmount: { $sum: { $ifNull: [`$${amountField}`, 0] } },
        },
      },
    ]);
    return {
      count: rows.length ? rows[0].count : 0,
      totalAmount: rows.length ? rows[0].totalAmount : 0,
    };
  }

  aggregateByTime(match = {}, options = {}) {
    const { dateField = "createdAt", amountField = "amount", groupField = null } = options;
    const idDoc = {
      y: { $year: { date: `$${dateField}`, timezone: TZ } },
      m: { $month: { date: `$${dateField}`, timezone: TZ } },
    };
    if (groupField) idDoc.group = `$${groupField}`;
    return this.model.aggregate([
      { $match: match },
      {
        $group: {
          _id: idDoc,
          total: { $sum: { $ifNull: [`$${amountField}`, 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { "_id.y": 1, "_id.m": 1 } },
    ]);
  }

  aggregateByEntityAndYear(match = {}, options = {}) {
    const { entityField = "createdBy", dateField = "createdAt", amountField = "amount" } = options;
    return this.model.aggregate([
      { $match: match },
      {
        $group: {
          _id: {
            entityId: `$${entityField}`,
            y: { $year: { date: `$${dateField}`, timezone: TZ } },
          },
          total: { $sum: { $ifNull: [`$${amountField}`, 0] } },
          count: { $sum: 1 },
        },
      },
      { $sort: { total: -1 } },
    ]);
  }

  aggregateByItemAndMonth(match = {}, options = {}) {
    const {
      itemsField = "items",
      itemNameField = "name",
      lineAmountField = "lineTotal",
      dateField = "createdAt",
    } = options;
    return this.model.aggregate([
      { $match: match },
      { $unwind: `$${itemsField}` },
      {
        $group: {
          _id: {
            name: { $ifNull: [`$${itemsField}.${itemNameField}`, "Khác"] },
            y: { $year: { date: `$${dateField}`, timezone: TZ } },
            m: { $month: { date: `$${dateField}`, timezone: TZ } },
          },
          total: { $sum: { $ifNull: [`$${itemsField}.${lineAmountField}`, 0] } },
          qty: { $sum: { $ifNull: [`$${itemsField}.qty`, 1] } },
        },
      },
      { $sort: { total: -1 } },
    ]);
  }
}

module.exports = { BaseRepository, TZ };
