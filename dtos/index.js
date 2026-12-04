const apiUserDto = require("./api/user.dto");
const apiFacilityDto = require("./api/facility.dto");
const apiBookingDto = require("./api/booking.dto");
const apiPaymentDto = require("./api/payment.dto");

const ownerBookingDto = require("./owner/booking.dto");
const ownerDrinkDto = require("./owner/drink.dto");
const ownerFacilityDto = require("./owner/facility.dto");
const ownerReportDto = require("./owner/report.dto");
const ownerProfileDto = require("./owner/profile.dto");

const adminAccountDto = require("./admin/account.dto");
const adminPaymentDto = require("./admin/payment.dto");
const adminAnalyticsDto = require("./admin/analytics.dto");

module.exports = {
  api: {
    user: apiUserDto,
    facility: apiFacilityDto,
    booking: apiBookingDto,
    payment: apiPaymentDto,
  },
  owner: {
    booking: ownerBookingDto,
    drink: ownerDrinkDto,
    facility: ownerFacilityDto,
    report: ownerReportDto,
    profile: ownerProfileDto,
  },
  admin: {
    account: adminAccountDto,
    payment: adminPaymentDto,
    analytics: adminAnalyticsDto,
  },
};
