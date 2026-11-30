package com.sportbooking.user.session

import com.sportbooking.data.local.CartCourtItem
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Holds cart items selected for merged checkout, and IDs to clear after successful pay.
 */
@Singleton
class CartCheckoutSession @Inject constructor() {
    @Volatile
    var mergeItems: List<CartCourtItem> = emptyList()
        private set

    @Volatile
    var cartIdsToClear: List<String> = emptyList()
        private set

    fun begin(items: List<CartCourtItem>) {
        mergeItems = items
        cartIdsToClear = items.map { it.id }
    }

    fun consumeMergeItems(): List<CartCourtItem> {
        val snapshot = mergeItems
        mergeItems = emptyList()
        return snapshot
    }

    fun peek(): List<CartCourtItem> = mergeItems

    fun clearPendingCartIds() {
        cartIdsToClear = emptyList()
    }

    fun takeCartIdsToClear(): List<String> {
        val ids = cartIdsToClear
        cartIdsToClear = emptyList()
        return ids
    }

    fun clear() {
        mergeItems = emptyList()
        cartIdsToClear = emptyList()
    }
}
