package com.sportbooking.user.ui.cart

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sportbooking.data.local.CartCourtItem
import com.sportbooking.data.local.CourtCartStore
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.usecase.GetSlotsUseCase
import com.sportbooking.user.session.CartCheckoutSession
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class CartRow(
    val item: CartCourtItem,
    val available: Boolean? = null,
)

data class CartUiState(
    val items: List<CartRow> = emptyList(),
    val loading: Boolean = false,
    val mergeSheetOpen: Boolean = false,
    val selectedIds: Set<String> = emptySet(),
    val mergeError: String? = null,
)

@HiltViewModel
class CartViewModel @Inject constructor(
    private val cartStore: CourtCartStore,
    private val getSlots: GetSlotsUseCase,
    private val cartCheckoutSession: CartCheckoutSession,
) : ViewModel() {
    private val _state = MutableStateFlow(CartUiState())
    val state = _state.asStateFlow()
    private val _navigateCheckout = MutableSharedFlow<CartCourtItem>()
    val navigateCheckout = _navigateCheckout.asSharedFlow()

    init {
        viewModelScope.launch {
            cartStore.items.collect { list ->
                _state.update { current ->
                    val availability = current.items.associate { it.item.id to it.available }
                    val rows = list.map { item ->
                        CartRow(item = item, available = availability[item.id])
                    }
                    val validSelected = current.selectedIds.filter { id ->
                        rows.any { it.item.id == id && it.available != false }
                    }.toSet()
                    current.copy(items = rows, selectedIds = validSelected)
                }
            }
        }
    }

    fun refreshAvailability() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            val rows = _state.value.items.map { row ->
                val available = checkAvailable(row.item)
                row.copy(available = available)
            }
            _state.update { it.copy(items = rows, loading = false) }
        }
    }

    fun remove(id: String) {
        viewModelScope.launch { cartStore.remove(id) }
    }

    fun openMergeSheet() {
        val availableIds = _state.value.items
            .filter { it.available != false }
            .map { it.item.id }
            .toSet()
        _state.update {
            it.copy(
                mergeSheetOpen = true,
                selectedIds = availableIds,
                mergeError = null,
            )
        }
    }

    fun dismissMergeSheet() {
        _state.update { it.copy(mergeSheetOpen = false, mergeError = null) }
    }

    fun toggleMergeItem(id: String) {
        _state.update { current ->
            val row = current.items.find { it.item.id == id } ?: return@update current
            if (row.available == false) return@update current
            val next = current.selectedIds.toMutableSet()
            if (!next.add(id)) next.remove(id)
            current.copy(selectedIds = next, mergeError = null)
        }
    }

    fun selectAllAvailable() {
        _state.update { current ->
            current.copy(
                selectedIds = current.items
                    .filter { it.available != false }
                    .map { it.item.id }
                    .toSet(),
                mergeError = null,
            )
        }
    }

    fun confirmMergeCheckout() {
        val current = _state.value
        val selected = current.items
            .filter { it.item.id in current.selectedIds && it.available != false }
            .map { it.item }
        if (selected.isEmpty()) {
            _state.update { it.copy(mergeError = "NEED_ONE") }
            return
        }
        cartCheckoutSession.begin(selected)
        val first = selected.first()
        _state.update { it.copy(mergeSheetOpen = false, mergeError = null) }
        viewModelScope.launch { _navigateCheckout.emit(first) }
    }

    private suspend fun checkAvailable(item: CartCourtItem): Boolean {
        return when (
            val result = getSlots(facilityId = item.facilityId, courtId = item.courtId, date = item.date)
        ) {
            is DomainResult.Success -> {
                val slots = result.data.slots
                val start = item.time.trim().take(5)
                val startIdx = slots.indexOfFirst {
                    it.time.startsWith(start) || it.time == item.time
                }
                if (startIdx < 0) return false
                val endIdx = (startIdx + item.hours.coerceAtLeast(1) - 1).coerceAtMost(slots.lastIndex)
                (startIdx..endIdx).all { slots[it].available }
            }
            is DomainResult.Failure -> true
        }
    }
}
