package com.sportbooking.user.ui.util

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.sportbooking.user.R

@Composable
fun localizedSportLabel(id: String, fallback: String): String {
    val res = sportLabelRes(id)
    return if (res != 0) stringResource(res) else fallback
}

@StringRes
fun sportLabelRes(id: String): Int = when (id.lowercase()) {
    "all" -> R.string.sport_all
    "badminton", "caulong" -> R.string.sport_badminton
    "football", "soccer", "bongda" -> R.string.sport_football
    "tennis", "quavot" -> R.string.sport_tennis
    "pickleball" -> R.string.sport_pickleball
    "basketball", "bongro" -> R.string.sport_basketball
    "volleyball", "bongchuyen" -> R.string.sport_volleyball
    "table_tennis", "bongban" -> R.string.sport_table_tennis
    else -> 0
}

@Composable
fun localizedBookingStatus(status: String, fallback: String = ""): String {
    val res = bookingStatusRes(status)
    return if (res != 0) stringResource(res) else fallback.ifBlank { status }
}

@StringRes
fun bookingStatusRes(status: String): Int = when (status.lowercase()) {
    "pending_payment", "pending" -> R.string.status_pending_payment
    "upcoming", "confirmed", "active" -> R.string.status_upcoming
    "completed", "finished" -> R.string.status_completed
    "cancelled", "rejected" -> R.string.status_cancelled
    "expired" -> R.string.status_expired
    else -> 0
}
