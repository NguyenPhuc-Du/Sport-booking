package com.sportbooking.data.remote.dto

import com.sportbooking.domain.model.AppNotification
import com.sportbooking.domain.model.Booking
import com.sportbooking.domain.model.BookingCounts
import com.sportbooking.domain.model.BookingPage
import com.sportbooking.domain.model.BookingQuote
import com.sportbooking.domain.model.BookingReceipt
import com.sportbooking.domain.model.CheckoutOptions
import com.sportbooking.domain.model.Court
import com.sportbooking.domain.model.Drink
import com.sportbooking.domain.model.DrinkLine
import com.sportbooking.domain.model.BookingReviewSummary
import com.sportbooking.domain.model.FacilityDetail
import com.sportbooking.domain.model.FacilityReview
import com.sportbooking.domain.model.FacilitySummary
import com.sportbooking.domain.model.HomeContent
import com.sportbooking.domain.model.PaymentMethod
import com.sportbooking.domain.model.Profile
import com.sportbooking.domain.model.Review
import com.sportbooking.domain.model.SlotSchedule
import com.sportbooking.domain.model.Sport
import com.sportbooking.domain.model.TimeSlot
import com.sportbooking.domain.model.User
import com.sportbooking.domain.model.Voucher
import com.sportbooking.domain.model.VoucherDiscount

fun UserDto.toDomain() = User(id, fullName, email, phone, avatarUrl, status)

fun HomeDto.toDomain() = HomeContent(
    sports = sports.map { Sport(it.id, it.label) },
    facilities = facilities.map { it.toDomain() },
)

fun FacilitySummaryDto.toDomain() = FacilitySummary(
    id, name, location, rating, reviews, badge, sports, sportIds, image,
)

fun FacilityDetailDto.toDomain() = FacilityDetail(
    id = id,
    name = name,
    location = location,
    hours = hours,
    phone = phone,
    rating = rating,
    reviews = reviews,
    badge = badge,
    description = description,
    sports = sports,
    sportIds = sportIds,
    image = image,
    images = images,
    courts = courts.map { Court(it.id, it.name, it.surface, it.capacity) },
    reviewList = reviewList.orEmpty().map {
        FacilityReview(
            id = it.id,
            author = it.author,
            rating = it.rating,
            date = it.date,
            text = it.text,
            ownerReply = it.ownerReply,
            ownerReplyDate = it.ownerReplyDate,
        )
    },
)

fun SlotScheduleDto.toDomain() = SlotSchedule(
    facilityId = facilityId,
    courtId = courtId,
    date = date,
    slots = slots.map { TimeSlot(it.time, it.price, it.peak, it.available) },
)

fun PaymentMethodDto.toDomain() = PaymentMethod(id, title, description)

fun DrinkDto.toDomain() = Drink(id, name, image.orEmpty(), price, stock)

fun DrinkLineDto.toDomain() = DrinkLine(drinkId, name, price, qty)

fun VoucherDto.toDomain() = Voucher(
    code = code,
    description = description,
    name = name.orEmpty(),
    applyScope = applyScope ?: "court",
    discountType = discountType ?: "fixed",
    discountValue = discountValue ?: 0,
    maxDiscount = maxDiscount ?: 0,
    minOrderAmount = minOrderAmount ?: 0,
    valueText = valueText.orEmpty(),
    remaining = remaining ?: 0,
    dayType = dayType ?: "all",
    timeStart = timeStart.orEmpty(),
    timeEnd = timeEnd.orEmpty(),
    productIds = productIds.orEmpty(),
)

fun CheckoutOptionsDto.toDomain() = CheckoutOptions(
    vouchers = vouchers.map { it.toDomain() },
    payments = payments.map { it.toDomain() },
    drinks = drinks.orEmpty().map { it.toDomain() },
)

fun BookingQuoteItemDto.toDomain() = com.sportbooking.domain.model.BookingQuoteItem(
    facilityId = facilityId.orEmpty(),
    facilityName = facilityName.orEmpty(),
    courtId = courtId.orEmpty(),
    courtName = courtName.orEmpty(),
    date = date.orEmpty(),
    time = time.orEmpty(),
    hours = hours ?: 1,
    courtPrice = courtPrice ?: 0,
    discount = discount ?: 0,
    drinks = drinks.orEmpty().map { it.toDomain() },
    drinkTotal = drinkTotal ?: 0,
)

fun BookingQuoteDto.toDomain() = BookingQuote(
    facilityId, facilityName, courtId, courtName, date, time, courtPrice, discount, amount, voucherCode,
    drinks = drinks.orEmpty().map { it.toDomain() },
    drinkTotal = drinkTotal ?: 0,
    voucherCodes = voucherCodes
        ?: voucherCode?.split(",")?.map { it.trim() }?.filter { it.isNotEmpty() }.orEmpty(),
    voucherDiscounts = voucherDiscounts.orEmpty().map {
        VoucherDiscount(it.code, it.applyScope, it.discount)
    },
    subtotal = subtotal ?: (courtPrice + (drinkTotal ?: 0)),
    items = items.orEmpty().map { it.toDomain() },
)

fun BookingItemDto.toDomain() = com.sportbooking.domain.model.BookingItem(
    facilityId = facilityId.orEmpty(),
    facilityName = facilityName.orEmpty(),
    courtId = courtId.orEmpty(),
    courtName = courtName.orEmpty(),
    date = date.orEmpty(),
    time = time.orEmpty(),
    hours = hours ?: 1,
    courtPrice = courtPrice ?: 0,
    drinkTotal = drinkTotal ?: 0,
    drinks = drinks.orEmpty().map { it.toDomain() },
)

fun BookingDto.toDomain() = Booking(
    code, status, statusLabel, facilityId, facilityName, courtId, courtName,
    date, time, courtPrice, discount, amount, voucherCode, paymentMethod, bookedAt,
    drinks = drinks.orEmpty().map { it.toDomain() },
    drinkTotal = drinkTotal ?: 0,
    expiresAt = expiresAt,
    canRetryPayment = canRetryPayment ?: false,
    refundAmount = refundAmount ?: 0,
    refundPercent = refundPercent ?: 0,
    refundStatus = refundStatus ?: "none",
    review = review?.let { BookingReviewSummary(it.id, it.rating, it.text) },
    items = items.orEmpty().map { it.toDomain() },
)

fun BookingPageDto.toDomain() = BookingPage(
    filter = filter,
    counts = BookingCounts(counts.all, counts.upcoming, counts.completed, counts.cancelled, counts.pendingPayment),
    bookings = bookings.map { it.toDomain() },
)

fun BookingReceiptDto.toDomain() = BookingReceipt(booking.toDomain(), paymentUrl)

fun ProfileDto.toDomain() = Profile(
    user = user.toDomain(),
    notifications = notifications.map { AppNotification(it.type, it.title, it.text, it.date) },
    reviews = reviews.map {
        Review(
            id = it.id.orEmpty(),
            facility = it.facility,
            facilityId = it.facilityId.orEmpty(),
            bookingCode = it.bookingCode.orEmpty(),
            rating = it.rating,
            text = it.text,
            createdAt = it.createdAt.orEmpty(),
            ownerReply = it.ownerReply,
            ownerReplyAt = it.ownerReplyAt,
        )
    },
)

fun ReviewDetailDto.toDomain() = Review(
    id = id,
    facility = facilityName,
    facilityId = facilityId,
    bookingCode = bookingCode,
    rating = rating,
    text = text,
    createdAt = createdAt.orEmpty(),
    ownerReply = ownerReply,
    ownerReplyAt = ownerReplyAt,
)
