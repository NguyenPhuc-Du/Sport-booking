const Facility = require("../models/facilities.model");
const Court = require("../models/court.model");
const CourtType = require("../models/court-types.model");
const { BaseRepository } = require("./base.repository");

class FacilityRepository extends BaseRepository {
  constructor() {
    super(Facility);
  }

  findByOwner(ownerId, extraFilter = {}) {
    return this.find({ owner_id: ownerId, deleted: false, ...extraFilter }).lean();
  }
}

class CourtRepository extends BaseRepository {
  constructor() {
    super(Court);
  }

  findByVenueIds(venueIds = [], extraFilter = {}) {
    return this.find({ venue_id: { $in: venueIds }, deleted: false, ...extraFilter }).lean();
  }
}

class CourtTypeRepository extends BaseRepository {
  constructor() {
    super(CourtType);
  }
}

module.exports = {
  facilityRepository: new FacilityRepository(),
  courtRepository: new CourtRepository(),
  courtTypeRepository: new CourtTypeRepository(),
  FacilityRepository,
  CourtRepository,
  CourtTypeRepository,
};
