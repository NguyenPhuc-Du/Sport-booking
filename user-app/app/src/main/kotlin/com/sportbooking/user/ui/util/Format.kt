package com.sportbooking.user.ui.util

import java.text.NumberFormat
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

private fun appLocale(): Locale = Locale.getDefault()

private fun moneyFormat(): NumberFormat =
    NumberFormat.getNumberInstance(
        if (appLocale().language.equals("vi", ignoreCase = true)) {
            Locale.forLanguageTag("vi-VN")
        } else {
            Locale.US
        },
    )

fun Long.toVnd(): String {
    val suffix = if (appLocale().language.equals("vi", ignoreCase = true)) "đ" else " VND"
    return moneyFormat().format(this) + suffix
}

fun LocalDate.dayLabel(): String {
    val today = LocalDate.now()
    val vi = appLocale().language.equals("vi", ignoreCase = true)
    return when (this) {
        today -> if (vi) "Hôm nay" else "Today"
        today.plusDays(1) -> if (vi) "Ngày mai" else "Tomorrow"
        else -> format(
            DateTimeFormatter.ofPattern(
                if (vi) "dd/MM" else "MMM d",
                appLocale(),
            ),
        )
    }
}

fun LocalDate.monthShortLabel(): String {
    val vi = appLocale().language.equals("vi", ignoreCase = true)
    return if (vi) "Th$monthValue" else format(DateTimeFormatter.ofPattern("MMM", appLocale()))
}

fun LocalDate.apiDate(): String = format(DateTimeFormatter.ISO_LOCAL_DATE)
