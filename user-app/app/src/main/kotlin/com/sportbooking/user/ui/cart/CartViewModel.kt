package com.sportbooking.user.ui.cart

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sportbooking.data.local.CartCourtItem
import com.sportbooking.data.local.CourtCartStore
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.usecase.GetSlotsUseCase
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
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
)

@HiltViewModel
class CartViewModel @Inject constructor(
    private val cartStore: CourtCartStore,
    private val getSlots: GetSlotsUseCase,
) : ViewModel() {
    private val _state = MutableStateFlow(CartUiState())
    val state = _state.asStateFlow()

    init {
        viewModelScope.launch {
            cartStore.items.collect { list ->
                _state.update { current ->
                    val availability = current.items.associate { it.item.id to it.available }
                    current.copy(
                        items = list.map { item ->
                            CartRow(item = item, available = availability[item.id])
                        },
                    )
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
