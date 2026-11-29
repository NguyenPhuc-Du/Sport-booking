package com.sportbooking.user.ui.bookings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.model.Booking
import com.sportbooking.domain.model.BookingCounts
import com.sportbooking.domain.usecase.CancelBookingUseCase
import com.sportbooking.domain.usecase.CreateReviewUseCase
import com.sportbooking.domain.usecase.GetBookingsUseCase
import com.sportbooking.domain.usecase.RetryPaymentUseCase
import com.sportbooking.domain.usecase.UpdateReviewUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class BookingsUiState(
    val loading: Boolean = true,
    val filter: String = "all",
    val counts: BookingCounts = BookingCounts(0, 0, 0, 0),
    val bookings: List<Booking> = emptyList(),
    val error: String? = null,
    val workingCode: String? = null,
    val payingCode: String? = null,
    val reviewingCode: String? = null,
)

@HiltViewModel
class BookingsViewModel @Inject constructor(
    private val getBookings: GetBookingsUseCase,
    private val cancelBooking: CancelBookingUseCase,
    private val retryPaymentUseCase: RetryPaymentUseCase,
    private val createReview: CreateReviewUseCase,
    private val updateReview: UpdateReviewUseCase,
) : ViewModel() {
    private val _state = MutableStateFlow(BookingsUiState())
    val state = _state.asStateFlow()
    private val _paymentUrl = MutableSharedFlow<String>()
    val paymentUrl = _paymentUrl.asSharedFlow()

    init {
        load("all")
    }

    fun onFilterSelected(filter: String) = load(filter)

    fun refresh() = load(_state.value.filter)

    fun retryPayment(code: String) {
        if (_state.value.payingCode != null || _state.value.workingCode != null) return
        _state.update { it.copy(payingCode = code, error = null) }
        viewModelScope.launch {
            when (val result = retryPaymentUseCase(code)) {
                is DomainResult.Success -> {
                    val url = result.data.paymentUrl
                    _state.update { it.copy(payingCode = null) }
                    if (url.isNullOrBlank()) {
                        _state.update { it.copy(error = "Không tạo được link thanh toán") }
                    } else {
                        _paymentUrl.emit(url)
                    }
                }
                is DomainResult.Failure -> _state.update {
                    it.copy(payingCode = null, error = result.message)
                }
            }
        }
    }

    fun cancel(code: String) {
        if (_state.value.workingCode != null || _state.value.payingCode != null) return
        _state.update { it.copy(workingCode = code, error = null) }
        viewModelScope.launch {
            when (val result = cancelBooking(code)) {
                is DomainResult.Success -> load(_state.value.filter)
                is DomainResult.Failure -> _state.update { it.copy(workingCode = null, error = result.message) }
            }
        }
    }

    fun submitReview(code: String, rating: Int, text: String) {
        if (_state.value.reviewingCode != null) return
        val booking = _state.value.bookings.firstOrNull { it.code == code } ?: return
        val existing = booking.review
        _state.update { it.copy(reviewingCode = code, error = null) }
        viewModelScope.launch {
            val result = if (existing != null) {
                updateReview(existing.id, rating, text)
            } else {
                createReview(code, rating, text)
            }
            when (result) {
                is DomainResult.Success -> load(_state.value.filter)
                is DomainResult.Failure -> _state.update {
                    it.copy(reviewingCode = null, error = result.message)
                }
            }
        }
    }

    private fun load(filter: String) {
        viewModelScope.launch {
            _state.update {
                it.copy(
                    loading = true,
                    filter = filter,
                    bookings = if (it.filter == filter) it.bookings else emptyList(),
                    error = null,
                )
            }
            when (val result = getBookings(filter)) {
                is DomainResult.Success -> _state.update {
                    val visibleBookings = result.data.bookings.filter { b -> b.status != "pending_payment" }
                    val counts = result.data.counts
                    val adjustedAll = (counts.upcoming + counts.completed + counts.cancelled)
                        .takeIf { it > 0 || counts.pendingPayment > 0 }
                        ?: counts.all
                    it.copy(
                        loading = false,
                        workingCode = null,
                        payingCode = null,
                        reviewingCode = null,
                        counts = counts.copy(all = adjustedAll, pendingPayment = 0),
                        bookings = visibleBookings,
                    )
                }
                is DomainResult.Failure -> _state.update {
                    it.copy(
                        loading = false,
                        workingCode = null,
                        payingCode = null,
                        reviewingCode = null,
                        error = result.message,
                    )
                }
            }
        }
    }
}
