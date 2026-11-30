package com.sportbooking.data.repository

import com.sportbooking.data.remote.ApiCaller
import com.sportbooking.data.remote.SportApi
import com.sportbooking.data.remote.dto.BookingRequest
import com.sportbooking.data.remote.dto.BookingRequestItemDto
import com.sportbooking.data.remote.dto.DrinkOrderDto
import com.sportbooking.data.remote.dto.toDomain
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.model.BookingDraft
import com.sportbooking.domain.model.BookingPage
import com.sportbooking.domain.model.BookingQuote
import com.sportbooking.domain.model.BookingReceipt
import com.sportbooking.domain.model.CheckoutOptions
import com.sportbooking.domain.repository.BookingRepository
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class BookingRepositoryImpl @Inject constructor(
    private val api: SportApi,
    private val caller: ApiCaller,
) : BookingRepository {
    override suspend fun checkoutOptions(
        facilityId: String,
        courtId: String?,
    ): DomainResult<CheckoutOptions> {
        return when (val result = caller.call { api.checkoutOptions(facilityId, courtId) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }

    override suspend fun quote(draft: BookingDraft): DomainResult<BookingQuote> {
        return when (val result = caller.call { api.quote(draft.toRequest()) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }

    override suspend fun create(draft: BookingDraft): DomainResult<BookingReceipt> {
        return when (val result = caller.call { api.createBooking(draft.toRequest()) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }

    override suspend fun retryPayment(code: String): DomainResult<BookingReceipt> {
        return when (val result = caller.call { api.retryPayment(code) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }

    override suspend fun list(filter: String): DomainResult<BookingPage> {
        return when (val result = caller.call { api.bookings(filter) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }

    override suspend fun cancel(code: String): DomainResult<BookingReceipt> {
        return when (val result = caller.call { api.cancel(code) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }

    private fun BookingDraft.toRequest(): BookingRequest {
        val singleCode = voucherCode
        val codes = when {
            voucherCodes.isNotEmpty() -> voucherCodes.map { it.trim().uppercase() }.filter { it.isNotEmpty() }.distinct()
            !singleCode.isNullOrBlank() -> listOf(singleCode.trim().uppercase())
            else -> emptyList()
        }
        val requestItems = items.takeIf { it.isNotEmpty() }?.map { item ->
            BookingRequestItemDto(
                facilityId = item.facilityId,
                courtId = item.courtId,
                date = item.date,
                time = item.time,
                hours = item.hours,
                drinks = item.drinks.map { DrinkOrderDto(it.drinkId, it.qty) },
            )
        }
        return BookingRequest(
            facilityId = facilityId,
            courtId = courtId,
            date = date,
            time = time,
            hours = hours,
            voucherCode = codes.firstOrNull(),
            voucherCodes = codes,
            paymentMethod = paymentMethod,
            drinks = if (requestItems != null) emptyList() else drinks.map { DrinkOrderDto(it.drinkId, it.qty) },
            idempotencyKey = idempotencyKey,
            items = requestItems,
        )
    }
}
