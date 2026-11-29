const Review = require("../../models/review.model");
const User = require("../../models/user.model");
const Booking = require("../../models/booking.model");
const facilityService = require("./facility.service");
const cache = require("../../helpers/memory-cache");
const { formatDate } = require("../app/review.service");

const REVIEW_TTL = 60 * 1000;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function listForOwner(ownerId) {
  return cache.remember(`owner:reviews:${ownerId}`, REVIEW_TTL, async () => {
    const venues = await facilityService.getAllVenueByOwnerId(ownerId);
    const venueIds = venues.map((v) => v._id);
    if (!venueIds.length) return [];

    const reviews = await Review.find({ facilityId: { $in: venueIds } })
      .sort({ createdAt: -1 })
      .lean();
    if (!reviews.length) return [];

    const userIds = [...new Set(reviews.map((r) => String(r.userId)))];
    const codes = reviews.map((r) => r.bookingCode);
    const [users, bookings] = await Promise.all([
      User.find({ _id: { $in: userIds } }).select("fullName").lean(),
      Booking.find({ code: { $in: codes } }).select("code date time").lean(),
    ]);
    const nameById = new Map(users.map((u) => [String(u._id), u.fullName || "Khách"]));
    const bookingByCode = new Map(bookings.map((b) => [b.code, b]));

    return reviews.map((r) => {
      const booking = bookingByCode.get(r.bookingCode);
      return {
        id: String(r._id),
        venue: r.facilityName,
        customer: nameById.get(String(r.userId)) || "Khách",
        bookingCode: r.bookingCode,
        rating: r.rating,
        comment: r.text,
        createdAt: formatDate(r.createdAt),
        slot: booking ? `${booking.date} · ${booking.time}` : "—",
        reply: r.ownerReply || "",
        replyDate: r.ownerReplyAt ? formatDate(r.ownerReplyAt) : "",
        hidden: !!r.hidden,
      };
    });
  });
}

async function assertOwnerReview(ownerId, reviewId) {
  const [review, venues] = await Promise.all([
    Review.findById(reviewId),
    facilityService.getAllVenueByOwnerId(ownerId),
  ]);
  if (!review) throw httpError(404, "Không tìm thấy đánh giá");
  const owned = venues.some((v) => String(v._id) === String(review.facilityId));
  if (!owned) throw httpError(403, "Không có quyền với đánh giá này");
  return review;
}

async function reply(ownerId, reviewId, replyText) {
  const text = String(replyText || "").trim();
  if (!text) throw httpError(400, "Nội dung phản hồi không được trống");
  if (text.length > 500) throw httpError(400, "Phản hồi tối đa 500 ký tự");

  const review = await assertOwnerReview(ownerId, reviewId);
  review.ownerReply = text;
  review.ownerReplyAt = new Date();
  await review.save();
  cache.forget(`owner:reviews:${ownerId}`);
  cache.forget(`app:facility:${review.facilityId}`);
  cache.forget("app:home:");
  return {
    reply: review.ownerReply,
    replyDate: formatDate(review.ownerReplyAt),
  };
}

async function toggleHidden(ownerId, reviewId) {
  const review = await assertOwnerReview(ownerId, reviewId);
  review.hidden = !review.hidden;
  await review.save();
  cache.forget(`owner:reviews:${ownerId}`);
  cache.forget(`app:facility:${review.facilityId}`);
  cache.forget("app:home:");
  return { hidden: review.hidden };
}

module.exports = { listForOwner, reply, toggleHidden };
