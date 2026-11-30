package com.sportbooking.user.ui.checkout

import android.app.Application
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sportbooking.data.local.CartCourtItem
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.model.BookingDraft
import com.sportbooking.domain.model.BookingDraftItem
import com.sportbooking.domain.model.BookingQuote
import com.sportbooking.domain.model.Drink
import com.sportbooking.domain.model.DrinkSelection
import com.sportbooking.domain.model.PaymentMethod
import com.sportbooking.domain.model.Voucher
import com.sportbooking.domain.usecase.CreateBookingUseCase
import com.sportbooking.domain.usecase.GetCheckoutOptionsUseCase
import com.sportbooking.domain.usecase.QuoteBookingUseCase
import com.sportbooking.user.R
import com.sportbooking.user.session.CartCheckoutSession
import com.sportbooking.user.session.GuestSessionStore
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.UUID
import javax.inject.Inject
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class FacilityDrinkGroup(
    val facilityId: String,
    val facilityName: String,
    val drinks: List<Drink>,
)

data class CheckoutUiState(
    val loading: Boolean = true,
    val bookingDate: String = "",
    val bookingTime: String = "",
    val quote: BookingQuote? = null,
    val payments: List<PaymentMethod> = emptyList(),
    val vouchers: List<Voucher> = emptyList(),
    val drinks: List<Drink> = emptyList(),
    /** Multi: drinks grouped by facility; single: one group or empty (use drinks). */
    val facilityDrinkGroups: List<FacilityDrinkGroup> = emptyList(),
    val isMulti: Boolean = false,
    /** Single: drinkId → qty. Multi: "facilityId|drinkId" → qty */
    val drinkQty: Map<String, Int> = emptyMap(),
    val paymentMethod: String = "vnpay",
    /** applyScope -> voucher code (max 1 per scope) */
    val selectedByScope: Map<String, String> = emptyMap(),
    val voucherSheetOpen: Boolean = false,
    /** When set, sheet only lists vouchers for this applyScope */
    val voucherSheetScope: String? = null,
    /** draft selection while sheet is open */
    val sheetSelection: Map<String, String> = emptyMap(),
    val voucherInput: String = "",
    val submitting: Boolean = false,
    val error: String? = null,
) {
    val selectedCodes: List<String>
        get() = selectedByScope.values.map { it.trim().uppercase() }.filter { it.isNotEmpty() }.distinct()

    val usableVouchers: List<Voucher>
        get() = usableVouchers(scope = null)

    fun usableVouchers(scope: String? = null): List<Voucher> {
        val effectiveDate = bookingDate.ifBlank { quote?.date.orEmpty() }
        val effectiveTime = bookingTime.ifBlank { quote?.time.orEmpty() }
        if (effectiveDate.isBlank() && effectiveTime.isBlank()) return emptyList()
        val courtPrice = quote?.courtPrice ?: 0L
        val drinkTotal = if (isMulti) {
            facilityDrinkGroups.sumOf { group ->
                group.drinks.sumOf { drink ->
                    drink.price * (drinkQty[drinkQtyKey(group.facilityId, drink.id)] ?: 0)
                }
            }
        } else {
            drinks.sumOf { drink -> drink.price * (drinkQty[drink.id] ?: 0) }
        }
        val slotHints = quote?.items?.map {
            VoucherSlotHint(date = it.date, time = it.time, courtPrice = it.courtPrice)
        }.orEmpty().ifEmpty {
            // mergeItems is CheckoutViewModel private — use quote date/time or single booking
            listOf(VoucherSlotHint(effectiveDate, effectiveTime, courtPrice))
        }
        return vouchers.usableNow(
            date = effectiveDate,
            time = effectiveTime,
            courtPrice = courtPrice,
            drinkTotal = drinkTotal,
            drinks = if (isMulti) facilityDrinkGroups.flatMap { it.drinks } else drinks,
            drinkQty = if (isMulti) {
                // Flatten to drinkId for eligibility heuristics (best-effort)
                drinkQty.mapKeys { it.key.substringAfter("|", it.key) }
            } else {
                drinkQty
            },
            scope = scope,
            slotHints = slotHints,
        )
    }
}

internal fun drinkQtyKey(facilityId: String, drinkId: String) = "$facilityId|$drinkId"

private const val WRONG_SCOPE_MESSAGE = "WRONG_VOUCHER_SCOPE"
private const val BACKGROUND_QUOTE_DEBOUNCE_MS = 250L
internal const val MAX_DRINK_QTY = 20

@HiltViewModel
class CheckoutViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val app: Application,
    private val getOptions: GetCheckoutOptionsUseCase,
    private val quoteBooking: QuoteBookingUseCase,
    private val createBooking: CreateBookingUseCase,
    private val guestStore: GuestSessionStore,
    private val cartCheckoutSession: CartCheckoutSession,
) : ViewModel() {
    private val facilityId: String = checkNotNull(savedStateHandle["facilityId"])
    private val courtId: String = checkNotNull(savedStateHandle["courtId"])
    private val date: String = checkNotNull(savedStateHandle["date"])
    private val time: String = checkNotNull(savedStateHandle["time"])
    private val hours: Int = savedStateHandle.get<Int>("hours")?.coerceIn(1, 24) ?: 1

    private val mergeItems: List<CartCourtItem> = cartCheckoutSession.consumeMergeItems()
    private val isMulti: Boolean = mergeItems.size > 1

    private val _state = MutableStateFlow(
        CheckoutUiState(
            bookingDate = date,
            bookingTime = time,
            isMulti = isMulti || mergeItems.isNotEmpty(),
        ),
    )
    val state = _state.asStateFlow()
    private val _paymentUrl = MutableSharedFlow<String>()
    val paymentUrl = _paymentUrl.asSharedFlow()
    /** Đơn 0đ (voucher 100%) đã xác nhận — không qua VNPay */
    private val _freeBookingCode = MutableSharedFlow<String>()
    val freeBookingCode = _freeBookingCode.asSharedFlow()
    private var quoteJob: Job? = null
    private var quoteSeq: Long = 0L
    private var idempotencyKey: String = UUID.randomUUID().toString()

    init {
        viewModelScope.launch {
            val facilityIds = if (mergeItems.isNotEmpty()) {
                mergeItems.map { it.facilityId }.distinct()
            } else {
                listOf(facilityId)
            }
            val optionResults = coroutineScope {
                facilityIds.map { fid ->
                    async {
                        val cid = when {
                            mergeItems.isNotEmpty() ->
                                mergeItems.firstOrNull { it.facilityId == fid }?.courtId
                            fid == facilityId -> courtId
                            else -> null
                        }
                        fid to getOptions(fid, cid)
                    }
                }.awaitAll()
            }
            val failures = optionResults.mapNotNull { (fid, result) ->
                (result as? DomainResult.Failure)?.let { fid to it.message }
            }
            if (failures.isNotEmpty() && optionResults.none { it.second is DomainResult.Success }) {
                _state.update {
                    it.copy(loading = false, error = failures.first().second)
                }
                return@launch
            }

            val voucherByCode = linkedMapOf<String, Voucher>()
            val payments = mutableListOf<PaymentMethod>()
            val drinkGroups = mutableListOf<FacilityDrinkGroup>()
            var singleDrinks = emptyList<Drink>()

            for ((fid, result) in optionResults) {
                if (result !is DomainResult.Success) continue
                val data = result.data
                if (payments.isEmpty()) payments += data.payments
                data.vouchers.forEach { voucherByCode.putIfAbsent(it.code.uppercase(), it) }
                val name = mergeItems.find { it.facilityId == fid }?.facilityName
                    ?: _state.value.quote?.facilityName.orEmpty()
                if (mergeItems.isNotEmpty()) {
                    drinkGroups += FacilityDrinkGroup(
                        facilityId = fid,
                        facilityName = name.ifBlank { fid },
                        drinks = data.drinks,
                    )
                } else {
                    singleDrinks = data.drinks
                }
            }

            val snapshot = guestStore.checkoutSnapshot?.takeIf {
                it.facilityId == facilityId &&
                    it.courtId == courtId &&
                    it.date == date &&
                    it.time == time &&
                    it.hours == hours
            }
            val method = snapshot?.paymentMethod
                ?: payments.firstOrNull()?.id
                ?: "vnpay"
            _state.update {
                it.copy(
                    payments = payments,
                    vouchers = voucherByCode.values.toList(),
                    drinks = singleDrinks,
                    facilityDrinkGroups = drinkGroups,
                    isMulti = mergeItems.isNotEmpty(),
                    paymentMethod = method,
                    drinkQty = snapshot?.drinkQty.orEmpty(),
                    selectedByScope = snapshot?.selectedByScope.orEmpty(),
                )
            }
            if (snapshot != null) guestStore.clearCheckout()
            refreshQuote()
        }
    }

    fun snapshotForGuestLogin() {
        val current = _state.value
        guestStore.checkoutSnapshot = GuestSessionStore.CheckoutSnapshot(
            facilityId = facilityId,
            courtId = courtId,
            date = date,
            time = time,
            hours = hours,
            drinkQty = current.drinkQty,
            selectedByScope = current.selectedByScope,
            paymentMethod = current.paymentMethod,
        )
        guestStore.pendingReturnRoute = checkoutRoute()
    }

    fun checkoutRoute(): String {
        val encodedTime = android.net.Uri.encode(time)
        return "checkout?facilityId=$facilityId&courtId=$courtId&date=$date&time=$encodedTime&hours=$hours"
    }

    fun onPaymentSelected(id: String) = _state.update { it.copy(paymentMethod = id, error = null) }

    fun onDrinkQty(id: String, qty: Int, facilityId: String? = null) {
        val current = _state.value
        val key = if (current.isMulti && !facilityId.isNullOrBlank()) {
            drinkQtyKey(facilityId, id)
        } else {
            id
        }
        val drink = if (current.isMulti && !facilityId.isNullOrBlank()) {
            current.facilityDrinkGroups
                .find { it.facilityId == facilityId }
                ?.drinks
                ?.find { it.id == id }
        } else {
            current.drinks.find { it.id == id }
        } ?: return
        val next = qty.coerceIn(0, drink.stock.coerceAtMost(MAX_DRINK_QTY))
        idempotencyKey = UUID.randomUUID().toString()
        _state.update { st ->
            val map = st.drinkQty.toMutableMap()
            if (next == 0) map.remove(key) else map[key] = next
            val flatDrinks = optimisticDrinks(st)
            val flatQty = optimisticDrinkQty(st.copy(drinkQty = map))
            val newDrinkTotal = flatDrinks.sumOf { item -> item.price * (flatQty[item.id] ?: 0) }
            val pruned = pruneIneligibleSelections(
                selected = st.selectedByScope,
                vouchers = st.vouchers,
                courtPrice = st.quote?.courtPrice ?: 0L,
                drinkTotal = newDrinkTotal,
                drinks = flatDrinks,
                drinkQty = flatQty,
            )
            val optimistic = st.quote?.let {
                computeOptimisticQuote(
                    quote = it,
                    drinkQty = flatQty,
                    drinks = flatDrinks,
                    vouchers = st.vouchers,
                    selectedByScope = pruned,
                )
            }
            st.copy(
                drinkQty = map,
                quote = optimistic,
                selectedByScope = pruned,
                error = null,
            )
        }
        refreshQuote(background = true)
    }

    private fun optimisticDrinks(state: CheckoutUiState): List<Drink> {
        return if (state.isMulti) {
            state.facilityDrinkGroups.flatMap { group ->
                group.drinks.map { drink ->
                    drink.copy(id = drinkQtyKey(group.facilityId, drink.id))
                }
            }
        } else {
            state.drinks
        }
    }

    private fun optimisticDrinkQty(state: CheckoutUiState): Map<String, Int> {
        return if (state.isMulti) {
            state.drinkQty
        } else {
            state.drinkQty
        }
    }

    fun toggleVoucherInline(voucher: Voucher) {
        val scope = normalizeVoucherScope(voucher.applyScope)
        idempotencyKey = UUID.randomUUID().toString()
        _state.update { current ->
            val selected = current.selectedByScope[scope] == voucher.code
            val nextSelection = if (selected) {
                current.selectedByScope - scope
            } else {
                applyExclusiveSelection(current.selectedByScope, scope, voucher.code)
            }
            val drinks = optimisticDrinks(current)
            val qty = optimisticDrinkQty(current)
            val optimistic = current.quote?.let {
                computeOptimisticQuote(
                    quote = it,
                    drinkQty = qty,
                    drinks = drinks,
                    vouchers = current.vouchers,
                    selectedByScope = nextSelection,
                )
            }
            current.copy(
                selectedByScope = nextSelection,
                sheetSelection = nextSelection,
                quote = optimistic,
                error = null,
            )
        }
        refreshQuote(background = true)
    }

    fun openVoucherSheet(scope: String) {
        val normalized = normalizeVoucherScope(scope)
        _state.update {
            it.copy(
                voucherSheetOpen = true,
                voucherSheetScope = normalized,
                sheetSelection = it.selectedByScope,
                voucherInput = "",
                error = null,
            )
        }
    }

    fun dismissVoucherSheet() = _state.update {
        it.copy(voucherSheetOpen = false, voucherSheetScope = null, voucherInput = "", error = null)
    }

    fun onVoucherInputChange(value: String) = _state.update {
        it.copy(voucherInput = value.uppercase(), error = null)
    }

    fun toggleSheetVoucher(voucher: Voucher) {
        val scope = normalizeVoucherScope(voucher.applyScope)
        val sheetScope = _state.value.voucherSheetScope
        if (sheetScope != null && scope != sheetScope) return
        _state.update { current ->
            val selected = current.sheetSelection[scope] == voucher.code
            val next = if (selected) {
                current.sheetSelection - scope
            } else {
                applyExclusiveSelection(current.sheetSelection, scope, voucher.code)
            }
            current.copy(sheetSelection = next, error = null)
        }
    }

    fun applyTypedVoucherToSheet() {
        val code = _state.value.voucherInput.trim().uppercase()
        if (code.isBlank()) return
        val current = _state.value
        val sheetScope = current.voucherSheetScope
        val matched = current.vouchers.find { it.code.equals(code, ignoreCase = true) }
        if (matched != null) {
            val scope = normalizeVoucherScope(matched.applyScope)
            if (sheetScope != null && scope != sheetScope) {
                _state.update { it.copy(error = WRONG_SCOPE_MESSAGE) }
                return
            }
            val courtPrice = current.quote?.courtPrice ?: 0L
            val drinkTotal = current.drinks.sumOf { drink -> drink.price * (current.drinkQty[drink.id] ?: 0) }
            val hints = current.quote?.items?.map {
                VoucherSlotHint(it.date, it.time, it.courtPrice)
            }.orEmpty()
            if (matched.isUsableNow(date, time, courtPrice, drinkTotal, current.drinks, current.drinkQty, hints)) {
                _state.update { st ->
                    st.copy(
                        sheetSelection = applyExclusiveSelection(st.sheetSelection, scope, matched.code),
                        voucherInput = "",
                        error = null,
                    )
                }
                return
            }
        }
        viewModelScope.launch {
            val base = _state.value.sheetSelection.toMutableMap()
            if (sheetScope != null) base.remove(sheetScope)
            val trial = (base.values + code)
                .map { it.trim().uppercase() }
                .filter { it.isNotEmpty() }
                .distinct()
            when (val result = quoteBooking(draft(null, trial))) {
                is DomainResult.Success -> {
                    var byScope = resolveScopes(
                        result.data.voucherCodes.ifEmpty {
                            result.data.voucherCode
                                ?.split(",")
                                ?.map { it.trim() }
                                ?.filter { it.isNotEmpty() }
                                .orEmpty()
                        },
                        result.data.voucherDiscounts.map { it.applyScope to it.code },
                    )
                    if (sheetScope != null) {
                        val appliedScope = byScope.entries.find {
                            it.value.equals(code, ignoreCase = true)
                        }?.key
                        if (appliedScope != null && appliedScope != sheetScope) {
                            _state.update { it.copy(error = WRONG_SCOPE_MESSAGE) }
                            return@launch
                        }
                        byScope = applyExclusiveSelection(
                            _state.value.sheetSelection.filterKeys { it != sheetScope },
                            sheetScope,
                            code,
                        )
                    }
                    _state.update {
                        it.copy(
                            sheetSelection = byScope,
                            voucherInput = "",
                            error = null,
                        )
                    }
                }
                is DomainResult.Failure -> _state.update {
                    it.copy(error = result.message)
                }
            }
        }
    }

    /**
     * 1 mã / loại. Stack: sân (+ đồ uống) + tài khoản (xài 1 lần).
     * Voucher hoá đơn đứng một mình.
     */
    private fun applyExclusiveSelection(
        current: Map<String, String>,
        scope: String,
        code: String,
    ): Map<String, String> {
        val next = current.toMutableMap()
        when (scope) {
            "order" -> {
                next.clear()
                next["order"] = code
            }
            "account" -> {
                next.remove("order")
                next["account"] = code
            }
            else -> {
                next.remove("order")
                next[scope] = code
            }
        }
        return next
    }

    fun confirmVoucherSheet() {
        idempotencyKey = UUID.randomUUID().toString()
        val snapshot = _state.value
        val nextSelection = snapshot.sheetSelection
        val usableCodes = snapshot.usableVouchers.map { it.code.uppercase() }.toSet()
        val allLocallyUsable = nextSelection.values.all { it.trim().uppercase() in usableCodes }

        if (allLocallyUsable && snapshot.quote != null) {
            _state.update { current ->
                val optimistic = current.quote?.let {
                    computeOptimisticQuote(
                        quote = it,
                        drinkQty = optimisticDrinkQty(current),
                        drinks = optimisticDrinks(current),
                        vouchers = current.vouchers,
                        selectedByScope = nextSelection,
                    )
                }
                current.copy(
                    quote = optimistic,
                    selectedByScope = nextSelection,
                    voucherSheetOpen = false,
                    voucherSheetScope = null,
                    voucherInput = "",
                    error = null,
                )
            }
            refreshQuote(background = true)
            return
        }

        val codes = nextSelection.values
            .map { it.trim().uppercase() }
            .filter { it.isNotEmpty() }
            .distinct()
        val seq = ++quoteSeq
        quoteJob?.cancel()
        quoteJob = viewModelScope.launch {
            _state.update { it.copy(error = null) }
            when (val result = quoteBooking(draft(null, codes))) {
                is DomainResult.Success -> {
                    if (seq != quoteSeq) return@launch
                    val applied = result.data.voucherCodes.ifEmpty {
                        result.data.voucherCode
                            ?.split(",")
                            ?.map { it.trim() }
                            ?.filter { it.isNotEmpty() }
                            .orEmpty()
                    }
                    val byScope = resolveScopes(applied, result.data.voucherDiscounts.map { it.applyScope to it.code })
                    _state.update {
                        it.copy(
                            loading = false,
                            quote = result.data,
                            selectedByScope = byScope,
                            sheetSelection = byScope,
                            voucherSheetOpen = false,
                            voucherSheetScope = null,
                            voucherInput = "",
                        )
                    }
                }
                is DomainResult.Failure -> {
                    if (seq != quoteSeq) return@launch
                    _state.update {
                        it.copy(loading = false, error = result.message)
                    }
                }
            }
        }
    }

    fun clearAllVouchers() {
        idempotencyKey = UUID.randomUUID().toString()
        val scope = _state.value.voucherSheetScope
        if (scope != null && _state.value.voucherSheetOpen) {
            _state.update { current ->
                current.copy(sheetSelection = current.sheetSelection - scope, error = null)
            }
            return
        }
        _state.update { current ->
            val optimistic = current.quote?.let {
                computeOptimisticQuote(
                    quote = it,
                    drinkQty = optimisticDrinkQty(current),
                    drinks = optimisticDrinks(current),
                    vouchers = current.vouchers,
                    selectedByScope = emptyMap(),
                )
            }
            current.copy(
                quote = optimistic,
                selectedByScope = emptyMap(),
                sheetSelection = emptyMap(),
                error = null,
            )
        }
        refreshQuote(background = true)
    }

    fun confirm() {
        val current = _state.value
        if (current.submitting || current.quote == null) return
        _state.update { it.copy(submitting = true, error = null) }
        viewModelScope.launch {
            when (val result = createBooking(draft(current.paymentMethod, current.selectedCodes, idempotencyKey))) {
                is DomainResult.Success -> {
                    val receipt = result.data
                    val url = receipt.paymentUrl
                    val status = receipt.booking.status
                    when {
                        !url.isNullOrBlank() -> {
                            // Cart IDs stay in CartCheckoutSession until VNPay success
                            _state.update { it.copy(submitting = false) }
                            _paymentUrl.emit(url)
                        }
                        status == "upcoming" || status == "completed" -> {
                            // Free / voucher-covered booking — already confirmed server-side
                            _state.update { it.copy(submitting = false) }
                            _freeBookingCode.emit(receipt.booking.code)
                        }
                        else -> {
                            _state.update {
                                it.copy(
                                    submitting = false,
                                    error = app.getString(R.string.checkout_payment_failed_link),
                                )
                            }
                        }
                    }
                }
                is DomainResult.Failure -> _state.update { it.copy(submitting = false, error = result.message) }
            }
        }
    }

    private fun refreshQuote(background: Boolean = false) {
        val seq = ++quoteSeq
        quoteJob?.cancel()
        quoteJob = viewModelScope.launch {
            if (background) {
                delay(BACKGROUND_QUOTE_DEBOUNCE_MS)
                if (seq != quoteSeq) return@launch
            } else {
                _state.update { it.copy(loading = it.quote == null, error = null) }
            }
            val codes = _state.value.selectedCodes
            when (val result = quoteBooking(draft(null, codes))) {
                is DomainResult.Success -> {
                    if (seq != quoteSeq) return@launch
                    val applied = result.data.voucherCodes.ifEmpty {
                        result.data.voucherCode
                            ?.split(",")
                            ?.map { it.trim() }
                            ?.filter { it.isNotEmpty() }
                            .orEmpty()
                    }
                    val byScope = resolveScopes(
                        applied,
                        result.data.voucherDiscounts.map { it.applyScope to it.code },
                    )
                    _state.update {
                        it.copy(
                            loading = false,
                            quote = result.data,
                            selectedByScope = if (codes.isEmpty()) emptyMap() else byScope.ifEmpty { it.selectedByScope },
                            error = if (background) null else it.error,
                        )
                    }
                }
                is DomainResult.Failure -> {
                    if (seq != quoteSeq) return@launch
                    if (!background && _state.value.quote == null && codes.isNotEmpty()) {
                        // A restored snapshot voucher became invalid; retry cleanly without vouchers.
                        _state.update { it.copy(selectedByScope = emptyMap(), sheetSelection = emptyMap()) }
                        refreshQuote(background = false)
                    } else if (background && _state.value.quote != null) {
                        // Keep optimistic UI; only surface hard failures on initial load / confirm.
                        _state.update { it.copy(loading = false) }
                    } else {
                        _state.update { it.copy(loading = false, error = result.message) }
                    }
                }
            }
        }
    }

    private fun pruneIneligibleSelections(
        selected: Map<String, String>,
        vouchers: List<Voucher>,
        courtPrice: Long,
        drinkTotal: Long,
        drinks: List<Drink>,
        drinkQty: Map<String, Int>,
    ): Map<String, String> {
        if (selected.isEmpty()) return selected
        val catalog = vouchers.associateBy { it.code.uppercase() }
        val hints = _state.value.quote?.items?.map {
            VoucherSlotHint(it.date, it.time, it.courtPrice)
        }.orEmpty()
        return selected.filter { (scope, code) ->
            val voucher = catalog[code.uppercase()] ?: return@filter false
            val voucherScope = normalizeVoucherScope(voucher.applyScope)
            if (voucherScope != scope) return@filter false
            voucher.isUsableNow(date, time, courtPrice, drinkTotal, drinks, drinkQty, hints)
        }
    }

    private fun resolveScopes(
        codes: List<String>,
        fromDiscounts: List<Pair<String, String>>,
    ): Map<String, String> {
        if (fromDiscounts.isNotEmpty()) {
            return fromDiscounts.associate { normalizeVoucherScope(it.first) to it.second }
        }
        val catalog = _state.value.vouchers.associateBy { it.code.uppercase() }
        return codes.mapNotNull { code ->
            val voucher = catalog[code.uppercase()]
            val scope = voucher?.applyScope?.let(::normalizeVoucherScope) ?: return@mapNotNull null
            scope to code
        }.toMap()
    }

    private fun draft(
        paymentMethod: String?,
        codes: List<String>,
        submitKey: String? = null,
    ): BookingDraft {
        val st = _state.value
        if (mergeItems.isNotEmpty()) {
            val items = mergeItems.map { item ->
                val drinks = st.drinkQty
                    .filter { (key, qty) ->
                        qty > 0 && key.startsWith("${item.facilityId}|")
                    }
                    .map { (key, qty) ->
                        DrinkSelection(drinkId = key.substringAfter("|"), qty = qty)
                    }
                BookingDraftItem(
                    facilityId = item.facilityId,
                    courtId = item.courtId,
                    date = item.date,
                    time = item.time.take(5),
                    hours = item.hours,
                    drinks = drinks,
                )
            }
            val first = mergeItems.first()
            return BookingDraft(
                facilityId = first.facilityId,
                courtId = first.courtId,
                date = first.date,
                time = first.time.take(5),
                hours = first.hours,
                voucherCodes = codes,
                voucherCode = codes.firstOrNull(),
                paymentMethod = paymentMethod,
                drinks = emptyList(),
                idempotencyKey = submitKey,
                items = items,
            )
        }
        return BookingDraft(
            facilityId = facilityId,
            courtId = courtId,
            date = date,
            time = time,
            hours = hours,
            voucherCodes = codes,
            voucherCode = codes.firstOrNull(),
            paymentMethod = paymentMethod,
            drinks = st.drinkQty
                .filter { it.value > 0 }
                .map { DrinkSelection(drinkId = it.key, qty = it.value) },
            idempotencyKey = submitKey,
        )
    }
}
