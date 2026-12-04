function toVenueOptionDto(venue) {
  return {
    _id: venue._id,
    name: venue.name,
  };
}

function toVenueOptionsDto(venues = []) {
  return venues.map(toVenueOptionDto);
}

module.exports = {
  toVenueOptionDto,
  toVenueOptionsDto,
};
