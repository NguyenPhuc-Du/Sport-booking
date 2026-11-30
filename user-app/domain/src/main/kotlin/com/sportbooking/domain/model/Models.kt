package com.sportbooking.domain.model

data class User(
    val id: String,
    val fullName: String,
    val email: String,
    val phone: String,
    val avatarUrl: String?,
    val status: String,
)

data class Sport(
    val id: String,
    val label: String,
)

data class FacilitySummary(
    val id: String,
    val name: String,
    val location: String,
    val rating: Double,
    val reviews: Int,
    val badge: String?,
    val sports: List<String>,
    val sportIds: List<String>,
    val image: String,
)

data class HomeContent(
    val sports: List<Sport>,
    val facilities: List<FacilitySummary>,
)

data class Court(
    val id: String,
    val name: String,
    val surface: String,
    val capacity: String,
)

data class FacilityReview(
    val id: String,
    val author: String,
    val rating: Int,
    val date: String,
    val text: String,
    val ownerReply: String? = null,
    val ownerReplyDate: String? = null,
)

data class FacilityDetail(
    val id: String,
    val name: String,
    val location: String,
    val hours: String,
    val phone: String,
    val rating: Double,
    val reviews: Int,
    val badge: String?,
    val description: String,
    val sports: List<String>,
    val sportIds: List<String>,
    val image: String,
    val images: List<String>,
    val courts: List<Court>,
    val reviewList: List<FacilityReview> = emptyList(),
)

data class TimeSlot(
    val time: String,
    val price: Long,
    val peak: Boolean,
    val available: Boolean,
)

data class SlotSchedule(
    val facilityId: String,
    val courtId: String,
    val date: String,
    val slots: List<TimeSlot>,
)

data class PaymentMethod(
    val id: String,
    val title: String,
    val description: String,
)

data class Voucher(
    val code: String,
    val description: String,
    val name: String = "",
    val applyScope: String = "court",
    val discountType: String = "fixed",
    val discountValue: Long = 0,
    val maxDiscount: Long = 0,
    val minOrderAmount: Long = 0,
    val valueText: String = "",
    val remaining: Int = 0,
    val dayType: String = "all",
    val timeStart: String = "",
    val timeEnd: String = "",
    val productIds: List<String> = emptyList(),
)

data class VoucherDiscount(
    val code: String,
    val applyScope: String,
    val discount: Long,
)

data class Drink(
    val id: String,
    val name: String,
    val image: String,
    val price: Long,
    val stock: Int,
)

data class DrinkLine(
    val drinkId: String,
    val name: String,
    val price: Long,
    val qty: Int,
)

data class DrinkSelection(
    val drinkId: String,
    val qty: Int,
)

data class CheckoutOptions(
    val vouchers: List<Voucher>,
    val payments: List<PaymentMethod>,
    val drinks: List<Drink> = emptyList(),
)

data class BookingQuoteItem(
    val facilityId: String,
    val facilityName: String,
    val courtId: String,
    val courtName: String,
    val date: String,
    val time: String,
    val hours: Int = 1,
    val courtPrice: Long = 0,
    val discount: Long = 0,
    val drinks: List<DrinkLine> = emptyList(),
    val drinkTotal: Long = 0,
)

data class BookingQuote(
    val facilityId: String,
    val facilityName: String,
    val courtId: String,
    val courtName: String,
    val date: String,
    val time: String,
    val courtPrice: Long,
    val discount: Long,
    val amount: Long,
    val voucherCode: String?,
    val drinks: List<DrinkLine> = emptyList(),
    val drinkTotal: Long = 0,
    val voucherCodes: List<String> = emptyList(),
    val voucherDiscounts: List<VoucherDiscount> = emptyList(),
    val subtotal: Long = 0,
    val items: List<BookingQuoteItem> = emptyList(),
) {
    val isMulti: Boolean get() = items.size > 1
    val displaySubtotal: Long
        get() = if (subtotal > 0) subtotal else courtPrice + drinkTotal
}

data class BookingDraftItem(
    val facilityId: String,
    val courtId: String,
    val date: String,
    val time: String,
    val hours: Int = 1,
    val drinks: List<DrinkSelection> = emptyList(),
)

data class BookingDraft(
    val facilityId: String,
    val courtId: String,
    val date: String,
    val time: String,
    val hours: Int = 1,
    val voucherCode: String? = null,
    val voucherCodes: List<String> = emptyList(),
    val paymentMethod: String? = null,
    val drinks: List<DrinkSelection> = emptyList(),
    val idempotencyKey: String? = null,
    /** Khi multi: gửi items[] + voucherCodes cấp đơn; drinks theo từng item. */
    val items: List<BookingDraftItem> = emptyList(),
)

data class BookingReviewSummary(
    val id: String,
    val rating: Int,
    val text: String,
)

data class BookingItem(
    val facilityId: String = "",
    val facilityName: String = "",
    val courtId: String = "",
    val courtName: String = "",
    val date: String = "",
    val time: String = "",
    val hours: Int = 1,
    val courtPrice: Long = 0,
    val drinkTotal: Long = 0,
    val drinks: List<DrinkLine> = emptyList(),
)

data class Booking(
    val code: String,
    val status: String,
    val statusLabel: String,
    val facilityId: String,
    val facilityName: String,
    val courtId: String,
    val courtName: String,
    val date: String,
    val time: String,
    val courtPrice: Long,
    val discount: Long,
    val amount: Long,
    val voucherCode: String?,
    val paymentMethod: String,
    val bookedAt: String,
    val drinks: List<DrinkLine> = emptyList(),
    val drinkTotal: Long = 0,
    val expiresAt: String? = null,
    val canRetryPayment: Boolean = false,
    val refundAmount: Long = 0,
    val refundPercent: Int = 0,
    val refundStatus: String = "none",
    val review: BookingReviewSummary? = null,
    val items: List<BookingItem> = emptyList(),
) {
    val isMulti: Boolean get() = items.size > 1
}

data class BookingCounts(
    val all: Int,
    val upcoming: Int,
    val completed: Int,
    val cancelled: Int,
    val pendingPayment: Int = 0,
)

data class BookingPage(
    val filter: String,
    val counts: BookingCounts,
    val bookings: List<Booking>,
)

data class BookingReceipt(
    val booking: Booking,
    val paymentUrl: String?,
)

data class AppNotification(
    val type: String,
    val title: String,
    val text: String,
    val date: String,
)

data class Review(
    val id: String,
    val facility: String,
    val facilityId: String = "",
    val bookingCode: String = "",
    val rating: Int,
    val text: String,
    val createdAt: String = "",
    val ownerReply: String? = null,
    val ownerReplyAt: String? = null,
)

data class Profile(
    val user: User,
    val notifications: List<AppNotification>,
    val reviews: List<Review>,
)
