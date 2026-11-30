package com.sportbooking.data.local

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.cartStore by preferencesDataStore(name = "sportzone_court_cart")

data class CartCourtItem(
    val id: String,
    val facilityId: String,
    val facilityName: String,
    val courtId: String,
    val courtName: String,
    val date: String,
    val time: String,
    val hours: Int,
    val addedAt: Long = System.currentTimeMillis(),
)

@Singleton
class CourtCartStore @Inject constructor(
    @ApplicationContext private val context: Context,
    private val gson: Gson,
) {
    val items: Flow<List<CartCourtItem>> = context.cartStore.data.map { prefs ->
        decode(prefs[KEY])
    }

    suspend fun add(item: CartCourtItem) {
        context.cartStore.edit { prefs ->
            val current = decode(prefs[KEY]).toMutableList()
            current.removeAll {
                it.facilityId == item.facilityId &&
                    it.courtId == item.courtId &&
                    it.date == item.date &&
                    it.time == item.time
            }
            current.add(0, item)
            prefs[KEY] = gson.toJson(current.take(20))
        }
    }

    suspend fun remove(id: String) {
        context.cartStore.edit { prefs ->
            val next = decode(prefs[KEY]).filterNot { it.id == id }
            prefs[KEY] = gson.toJson(next)
        }
    }

    suspend fun removeMany(ids: Collection<String>) {
        if (ids.isEmpty()) return
        val idSet = ids.toSet()
        context.cartStore.edit { prefs ->
            val next = decode(prefs[KEY]).filterNot { it.id in idSet }
            prefs[KEY] = gson.toJson(next)
        }
    }

    suspend fun clearSelected(ids: Collection<String>) = removeMany(ids)

    private fun decode(raw: String?): List<CartCourtItem> {
        if (raw.isNullOrBlank()) return emptyList()
        return try {
            val type = object : TypeToken<List<CartCourtItem>>() {}.type
            gson.fromJson<List<CartCourtItem>>(raw, type).orEmpty()
        } catch (_: Exception) {
            emptyList()
        }
    }

    private companion object {
        val KEY = stringPreferencesKey("cart_items_json")
    }
}
