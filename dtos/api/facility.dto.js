function toFacilityHomeDto(sports, facilities) {
  return { sports, facilities };
}

function toFacilityDetailDto(facility) {
  return { facility };
}

function toFacilitySlotsDto(venue, court, date, slots) {
  return {
    facilityId: String(venue._id),
    courtId: String(court._id),
    date,
    slots,
  };
}

module.exports = {
  toFacilityHomeDto,
  toFacilityDetailDto,
  toFacilitySlotsDto,
};
