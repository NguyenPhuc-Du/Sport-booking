const express = require("express");
const auth = require("../../controllers/api/auth.controller");
const profile = require("../../controllers/api/profile.controller");
const facility = require("../../controllers/api/facility.controller");
const booking = require("../../controllers/api/booking.controller");
const payment = require("../../controllers/api/payment.controller");
const review = require("../../controllers/api/review.controller");
const requireAuth = require("../../middlewares/api/auth.middleware");
const optionalAuth = require("../../middlewares/api/optional-auth.middleware");
const upload = require("../../middlewares/api/upload.middleware");

const router = express.Router();

router.post("/auth/register", auth.register);
router.post("/auth/register/verify", auth.registerVerify);
router.post("/auth/otp/resend", auth.resendOtp);
router.post("/auth/password/forgot", auth.forgotPassword);
router.post("/auth/password/verify-otp", auth.verifyResetOtp);
router.post("/auth/password/reset", auth.resetPassword);
router.post("/auth/login", auth.login);
router.get("/auth/me", requireAuth, auth.me);

// Browse + quote: guest OK
router.get("/home", optionalAuth, facility.home);
router.get("/facilities/:id", optionalAuth, facility.detail);
router.get("/facilities/:id/reviews", optionalAuth, review.forFacility);
router.get("/facilities/:id/slots", optionalAuth, facility.slots);
router.get("/checkout/options", optionalAuth, facility.checkoutOptions);
router.post("/bookings/quote", optionalAuth, booking.quote);

router.get("/reviews/mine", requireAuth, review.mine);
router.post("/reviews", requireAuth, review.create);
router.put("/reviews/:id", requireAuth, review.update);

router.post("/bookings", requireAuth, booking.create);
router.get("/bookings", requireAuth, booking.list);
router.post("/bookings/:code/pay", requireAuth, booking.retryPayment);
router.post("/bookings/:code/cancel", requireAuth, booking.cancel);

router.get("/payments/vnpay/return", payment.vnpayReturn);
router.get("/payments/vnpay/ipn", payment.vnpayIpn);

router.get("/profile", requireAuth, profile.index);
router.put("/profile", requireAuth, profile.update);
router.post("/profile/avatar", requireAuth, upload.avatar, upload.toCloud, profile.avatar);

module.exports = router;
