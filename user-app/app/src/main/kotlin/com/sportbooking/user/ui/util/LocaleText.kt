package com.sportbooking.user.ui.util

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.sportbooking.user.R
import java.text.Normalizer

@Composable
fun localizedSportLabel(id: String, fallback: String): String {
    val res = sportLabelRes(id, fallback)
    return if (res != 0) stringResource(res) else fallback
}

@Composable
fun localizedBadge(badge: String?): String? {
    if (badge.isNullOrBlank()) return null
    val key = normalizeKey(badge)
    return when {
        key == "featured" || key == "noi bat" || key.contains("noi bat") ->
            stringResource(R.string.badge_featured)
        else -> badge
    }
}

@StringRes
fun sportLabelRes(id: String, fallback: String = ""): Int {
    when (id.lowercase()) {
        "all" -> return R.string.sport_all
        "badminton", "caulong" -> return R.string.sport_badminton
        "football", "soccer", "bongda" -> return R.string.sport_football
        "tennis", "quavot" -> return R.string.sport_tennis
        "pickleball" -> return R.string.sport_pickleball
        "basketball", "bongro" -> return R.string.sport_basketball
        "volleyball", "bongchuyen" -> return R.string.sport_volleyball
        "table_tennis", "bongban" -> return R.string.sport_table_tennis
    }

    val key = normalizeKey(fallback.ifBlank { id })
    return when {
        key.contains("bong da mini") || key.contains("mini football") || key.contains("futsal") ->
            R.string.sport_football_mini
        key.contains("cau long") || key.contains("badminton") -> R.string.sport_badminton
        key.contains("bong da") || key.contains("football") || key.contains("soccer") ->
            R.string.sport_football
        key.contains("tennis") && !key.contains("table") && !key.contains("bong ban") ->
            R.string.sport_tennis
        key.contains("pickle") -> R.string.sport_pickleball
        key.contains("bong ro") || key.contains("basketball") -> R.string.sport_basketball
        key.contains("bong chuyen") || key.contains("volleyball") -> R.string.sport_volleyball
        key.contains("bong ban") || key.contains("table tennis") -> R.string.sport_table_tennis
        key == "all" || key == "tat ca" -> R.string.sport_all
        else -> 0
    }
}

private fun normalizeKey(value: String): String {
    val decomposed = Normalizer.normalize(value.trim().lowercase(), Normalizer.Form.NFD)
    return decomposed.replace("\\p{M}+".toRegex(), "")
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
