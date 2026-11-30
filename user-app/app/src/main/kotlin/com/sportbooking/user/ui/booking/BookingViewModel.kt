package com.sportbooking.user.ui.booking

import android.app.Application
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.model.Court
import com.sportbooking.domain.model.FacilityDetail
import com.sportbooking.domain.model.TimeSlot
import com.sportbooking.data.local.CartCourtItem
import com.sportbooking.data.local.CourtCartStore
import com.sportbooking.domain.usecase.GetFacilityUseCase
import com.sportbooking.domain.usecase.GetSlotsUseCase
import com.sportbooking.user.R
import dagger.hilt.android.lifecycle.HiltViewModel
import java.time.LocalDate
import java.util.UUID
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class BookingUiState(
    val loading: Boolean = true,
    val facility: FacilityDetail? = null,
    val courtId: String = "",
    /** True when opened from a specific court — only that court is shown. */
    val courtLocked: Boolean = false,
    val date: LocalDate = LocalDate.now(),
    val slots: List<TimeSlot> = emptyList(),
    val selectedTimes: List<String> = emptyList(),
    val slotsLoading: Boolean = false,
    val error: String? = null,
    val selectionHint: String? = null,
    val cartMessage: String? = null,
) {
    val courts: List<Court>
        get() {
            val all = facility?.courts.orEmpty()
            if (!courtLocked || courtId.isBlank()) return all
            return all.filter { it.id == courtId }.ifEmpty { all }
        }
}

@HiltViewModel
class BookingViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val app: Application,
    private val getFacility: GetFacilityUseCase,
    private val getSlots: GetSlotsUseCase,
    private val cartStore: CourtCartStore,
) : ViewModel() {
    private val facilityId: String = checkNotNull(savedStateHandle["facilityId"])
    private val initialCourtId: String = savedStateHandle.get<String>("courtId").orEmpty()
    private val _state = MutableStateFlow(BookingUiState(courtLocked = initialCourtId.isNotBlank()))
    val state = _state.asStateFlow()
    private val _cartAdded = MutableSharedFlow<String>()
    val cartAdded = _cartAdded.asSharedFlow()

    private fun str(resId: Int): String = app.getString(resId)

    init {
        loadFacility()
    }

    fun loadFacility() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            when (val result = getFacility(facilityId)) {
                is DomainResult.Success -> {
                    val preferred = initialCourtId
                        .takeIf { id -> result.data.courts.any { it.id == id } }
                        ?: result.data.courts.firstOrNull()?.id.orEmpty()
                    _state.update {
                        it.copy(
                            loading = false,
                            facility = result.data,
                            courtId = preferred,
                            courtLocked = initialCourtId.isNotBlank() && preferred == initialCourtId,
                        )
                    }
                    if (preferred.isNotBlank()) {
                        loadSlots()
                    }
                }
                is DomainResult.Failure -> _state.update { it.copy(loading = false, error = result.message) }
            }
        }
    }

    fun onCourtSelected(courtId: String) {
        if (_state.value.courtLocked) return
        _state.update {
            it.copy(
                courtId = courtId,
                selectedTimes = emptyList(),
                slots = emptyList(),
                error = null,
                selectionHint = null,
            )
        }
        loadSlots()
    }

    fun onDateSelected(date: LocalDate) {
        _state.update {
            it.copy(
                date = date,
                selectedTimes = emptyList(),
                slots = emptyList(),
                error = null,
                selectionHint = null,
            )
        }
        loadSlots()
    }

    fun onSlotSelected(time: String) {
        val slots = _state.value.slots
        val index = slots.indexOfFirst { it.time == time }
        if (index < 0 || !slots[index].available) return

        val current = _state.value.selectedTimes
        if (time in current) {
            val remaining = current.filter { it != time }
            if (remaining.isEmpty()) {
                _state.update { it.copy(selectedTimes = emptyList(), selectionHint = null) }
                return
            }
            val kept = longestConsecutive(remaining, slots)
            _state.update {
                it.copy(
                    selectedTimes = kept,
                    selectionHint = if (kept.size < remaining.size) {
                        str(R.string.booking_selection_trimmed)
                    } else {
                        null
                    },
                )
            }
            return
        }

        if (current.isEmpty()) {
            _state.update { it.copy(selectedTimes = listOf(time), selectionHint = null) }
            return
        }

        val currentIndexes = current.mapNotNull { t ->
            slots.indexOfFirst { it.time == t }.takeIf { it >= 0 }
        }.sorted()
        if (currentIndexes.isEmpty()) {
            _state.update { it.copy(selectedTimes = listOf(time), selectionHint = null) }
            return
        }

        val newMin = minOf(currentIndexes.first(), index)
        val newMax = maxOf(currentIndexes.last(), index)
        val rangeIndexes = (newMin..newMax).toList()
        if (rangeIndexes.all { slots[it].available }) {
            _state.update {
                it.copy(
                    selectedTimes = rangeIndexes.map { i -> slots[i].time },
                    selectionHint = null,
                )
            }
            return
        }

        // Có khung đã đặt xen giữa → bắt đầu chọn lại từ khung vừa chạm
        _state.update {
            it.copy(
                selectedTimes = listOf(time),
                selectionHint = str(R.string.booking_selection_booked_gap),
            )
        }
    }

    fun retry() {
        if (_state.value.facility == null) {
            loadFacility()
        } else {
            loadSlots()
        }
    }

    private fun loadSlots() {
        val current = _state.value
        if (current.courtId.isBlank()) return
        viewModelScope.launch {
            _state.update {
                it.copy(
                    slotsLoading = true,
                    error = null,
                    selectionHint = null,
                    slots = emptyList(),
                    selectedTimes = emptyList(),
                )
            }
            when (val result = getSlots(facilityId, current.courtId, current.date.toString())) {
                is DomainResult.Success -> _state.update {
                    it.copy(slotsLoading = false, slots = result.data.slots)
                }
                is DomainResult.Failure -> _state.update {
                    it.copy(slotsLoading = false, slots = emptyList(), error = result.message)
                }
            }
        }
    }

    fun addCurrentSelectionToCart() {
        val current = _state.value
        val facility = current.facility ?: return
        val court = current.courts.find { it.id == current.courtId } ?: return
        val times = current.selectedTimes
        if (times.isEmpty()) return
        viewModelScope.launch {
            cartStore.add(
                CartCourtItem(
                    id = UUID.randomUUID().toString(),
                    facilityId = facilityId,
                    facilityName = facility.name,
                    courtId = court.id,
                    courtName = court.name,
                    date = current.date.toString(),
                    time = times.first(),
                    hours = times.size,
                ),
            )
            _cartAdded.emit(app.getString(R.string.cart_add))
        }
    }

    private fun longestConsecutive(times: List<String>, slots: List<TimeSlot>): List<String> {
        val indexes = times.mapNotNull { t ->
            slots.indexOfFirst { it.time == t }.takeIf { it >= 0 }
        }.sorted()
        if (indexes.isEmpty()) return emptyList()
        var bestStart = 0
        var bestLen = 1
        var runStart = 0
        for (i in 1 until indexes.size) {
            if (indexes[i] == indexes[i - 1] + 1) {
                val len = i - runStart + 1
                if (len > bestLen) {
                    bestLen = len
                    bestStart = runStart
                }
            } else {
                runStart = i
            }
        }
        return indexes.subList(bestStart, bestStart + bestLen).map { slots[it].time }
    }
}
