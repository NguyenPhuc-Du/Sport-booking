package com.sportbooking.user.ui.checkout

import com.sportbooking.domain.model.BookingQuote
import com.sportbooking.domain.model.Drink
import com.sportbooking.domain.model.DrinkLine
import com.sportbooking.domain.model.Voucher
import com.sportbooking.domain.model.VoucherDiscount
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.round

private val DATE_FMT = DateTimeFormatter.ISO_LOCAL_DATE
private val VALID_SCOPES = setOf("court", "drink", "order", "account")

fun normalizeVoucherScope(scope: String?): String {
    val value = scope?.trim()?.lowercase().orEmpty()
    return if (value in VALID_SCOPES) value else "court"
}

fun bookingTimeStart(time: String): String {
    val match = Regex("""\d{1,2}:\d{2}""").find(time) ?: return ""
    val raw = match.value
    val parts = raw.split(":")
    val h = parts.getOrNull(0)?.toIntOrNull() ?: return ""
    val m = parts.getOrNull(1)?.toIntOrNull() ?: return ""
    return "%02d:%02d".format(h, m)
}

fun dayTypeOf(dateStr: String): String {
    return try {
        val date = LocalDate.parse(dateStr, DATE_FMT)
        when (date.dayOfWeek) {
            DayOfWeek.SATURDAY, DayOfWeek.SUNDAY -> "weekend"
            else -> "weekday"
        }
    } catch (_: Exception) {
        "all"
    }
}

private fun toMinutes(hhmm: String): Int? {
    val parts = hhmm.split(":")
    if (parts.size < 2) return null
    val h = parts[0].toIntOrNull() ?: return null
    val m = parts[1].toIntOrNull() ?: return null
    return h * 60 + m
}

fun Voucher.matchesDay(dateStr: String): Boolean {
    val type = dayType.trim().lowercase().ifBlank { "all" }
    if (type == "all") return true
    if (dateStr.isBlank()) return true
    return dayTypeOf(dateStr) == type
}

fun Voucher.matchesTime(bookingStart: String): Boolean {
    if (timeStart.isBlank() && timeEnd.isBlank()) return true
    if (timeStart.isBlank() || timeEnd.isBlank() || bookingStart.isBlank()) return false
    val t = toMinutes(bookingStart) ?: return false
    val start = toMinutes(timeStart) ?: return false
    val end = toMinutes(timeEnd) ?: return false
    return t >= start && t < end
}

fun drinkEligibleTotal(
    drinks: List<Drink>,
    qty: Map<String, Int>,
    productIds: List<String>,
): Long {
    val allowed = productIds.map { it.trim() }.filter { it.isNotEmpty() }.toSet()
    return drinks.sumOf { drink ->
        val count = qty[drink.id] ?: 0
        if (count <= 0) return@sumOf 0L
        if (allowed.isNotEmpty() && drink.id !in allowed) return@sumOf 0L
        drink.price * count
    }
}

data class VoucherSlotHint(
    val date: String,
    val time: String,
    val courtPrice: Long = 0L,
)

fun Voucher.isUsableNow(
    date: String,
    time: String,
    courtPrice: Long,
    drinkTotal: Long,
    drinks: List<Drink>,
    drinkQty: Map<String, Int>,
    slotHints: List<VoucherSlotHint> = emptyList(),
): Boolean {
    if (remaining <= 0) return false
    val hints = slotHints.filter { it.date.isNotBlank() || it.time.isNotBlank() }
    val dayTimeOk = if (hints.isNotEmpty()) {
        hints.any { matchesDay(it.date) && matchesTime(bookingTimeStart(it.time)) }
    } else {
        matchesDay(date) && matchesTime(bookingTimeStart(time))
    }
    if (!dayTimeOk) return false

    return when (normalizeVoucherScope(applyScope)) {
        "court" -> {
            val base = if (hints.isNotEmpty()) {
                hints.filter {
                    matchesDay(it.date) && matchesTime(bookingTimeStart(it.time))
                }.sumOf { it.courtPrice }.takeIf { it > 0L } ?: courtPrice
            } else {
                courtPrice
            }
            base >= minOrderAmount
        }
        "drink" -> {
            val base = drinkEligibleTotal(drinks, drinkQty, productIds)
            base > 0L && base >= minOrderAmount
        }
        "order", "account" -> (courtPrice + drinkTotal) >= minOrderAmount
        else -> courtPrice >= minOrderAmount
    }
}

fun List<Voucher>.usableNow(
    date: String,
    time: String,
    courtPrice: Long,
    drinkTotal: Long,
    drinks: List<Drink>,
    drinkQty: Map<String, Int>,
    scope: String? = null,
    slotHints: List<VoucherSlotHint> = emptyList(),
): List<Voucher> {
    val wanted = scope?.let(::normalizeVoucherScope)
    return filter { voucher ->
        if (wanted != null && normalizeVoucherScope(voucher.applyScope) != wanted) {
            return@filter false
        }
        voucher.isUsableNow(date, time, courtPrice, drinkTotal, drinks, drinkQty, slotHints)
    }
}

fun Voucher.computeDiscount(base: Long): Long {
    if (base <= 0L) return 0L
    val raw = if (discountType.equals("fixed", ignoreCase = true)) {
        discountValue
    } else {
        var pct = round((base * discountValue) / 100.0).toLong()
        // 100%: không áp trần max_discount
        if (discountValue < 100L && maxDiscount > 0L) {
            pct = minOf(pct, maxDiscount)
        }
        pct
    }
    return raw.coerceIn(0L, base)
}

/**
 * Mirrors backend slot.service.js quotePrice so UI updates immediately before the API responds.
 */
fun computeOptimisticQuote(
    quote: BookingQuote,
    drinkQty: Map<String, Int>,
    drinks: List<Drink>,
    vouchers: List<Voucher>,
    selectedByScope: Map<String, String>,
): BookingQuote {
    val lines = drinks.mapNotNull { drink ->
        val count = drinkQty[drink.id] ?: 0
        if (count <= 0) return@mapNotNull null
        DrinkLine(
            drinkId = drink.id,
            name = drink.name,
            price = drink.price,
            qty = count,
        )
    }
    val drinkTotal = lines.sumOf { it.price * it.qty }
    val courtPrice = quote.courtPrice
    val orderTotal = courtPrice + drinkTotal

    val catalog = vouchers.associateBy { it.code.uppercase() }
    val previousDiscounts = quote.voucherDiscounts.associateBy { it.code.uppercase() }

    val voucherDiscounts = mutableListOf<VoucherDiscount>()
    var courtDiscount = 0L
    var drinkDiscount = 0L

    selectedByScope["court"]?.trim()?.uppercase()?.takeIf { it.isNotEmpty() }?.let { code ->
        val voucher = catalog[code]
        val d = voucher?.computeDiscount(courtPrice)
            ?: previousDiscounts[code]?.discount?.coerceIn(0L, courtPrice)
            ?: 0L
        courtDiscount = d
        voucherDiscounts += VoucherDiscount(code = code, applyScope = "court", discount = d)
    }

    selectedByScope["drink"]?.trim()?.uppercase()?.takeIf { it.isNotEmpty() }?.let { code ->
        val voucher = catalog[code]
        val d = if (voucher != null) {
            val base = drinkEligibleTotal(drinks, drinkQty, voucher.productIds)
            voucher.computeDiscount(base)
        } else {
            previousDiscounts[code]?.discount?.coerceIn(0L, drinkTotal) ?: 0L
        }
        drinkDiscount = d
        voucherDiscounts += VoucherDiscount(code = code, applyScope = "drink", discount = d)
    }

    // Hoá đơn đứng một mình trên tạm tính; sân + tài khoản (xài 1 lần) được stack.
    selectedByScope["order"]?.trim()?.uppercase()?.takeIf { it.isNotEmpty() }?.let { code ->
        val voucher = catalog[code]
        val d = voucher?.computeDiscount(orderTotal)
            ?: previousDiscounts[code]?.discount?.coerceIn(0L, orderTotal)
            ?: 0L
        voucherDiscounts += VoucherDiscount(code = code, applyScope = "order", discount = d)
    }

    if (selectedByScope["order"].isNullOrBlank()) {
        selectedByScope["account"]?.trim()?.uppercase()?.takeIf { it.isNotEmpty() }?.let { code ->
            val remaining = (orderTotal - courtDiscount - drinkDiscount).coerceAtLeast(0L)
            val voucher = catalog[code]
            val d = voucher?.computeDiscount(remaining)
                ?: previousDiscounts[code]?.discount?.coerceIn(0L, remaining)
                ?: 0L
            voucherDiscounts += VoucherDiscount(code = code, applyScope = "account", discount = d)
        }
    }

    val totalDiscount = voucherDiscounts.sumOf { it.discount }
    val appliedCodes = voucherDiscounts.map { it.code }
    val amount = (orderTotal - totalDiscount).coerceAtLeast(0L)

    return quote.copy(
        drinks = lines,
        drinkTotal = drinkTotal,
        discount = totalDiscount,
        amount = amount,
        voucherCode = appliedCodes.takeIf { it.isNotEmpty() }?.joinToString(","),
        voucherCodes = appliedCodes,
        voucherDiscounts = voucherDiscounts,
    )
}
