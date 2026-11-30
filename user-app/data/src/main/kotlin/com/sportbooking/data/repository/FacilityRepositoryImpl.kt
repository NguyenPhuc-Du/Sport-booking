package com.sportbooking.data.repository

import com.sportbooking.data.remote.ApiCaller
import com.sportbooking.data.remote.SportApi
import com.sportbooking.data.remote.dto.toDomain
import com.sportbooking.domain.common.DomainResult
import com.sportbooking.domain.model.FacilityDetail
import com.sportbooking.domain.model.HomeContent
import com.sportbooking.domain.model.SlotSchedule
import com.sportbooking.domain.repository.FacilityRepository
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

private const val CACHE_TTL_MS = 5 * 60 * 1000L

@Singleton
class FacilityRepositoryImpl @Inject constructor(
    private val api: SportApi,
    private val caller: ApiCaller,
) : FacilityRepository {
    private data class CacheEntry<T>(val data: T, val expiresAt: Long)

    private val homeCache = ConcurrentHashMap<String, CacheEntry<HomeContent>>()
    private val detailCache = ConcurrentHashMap<String, CacheEntry<FacilityDetail>>()

    override suspend fun home(sport: String, query: String): DomainResult<HomeContent> {
        val now = System.currentTimeMillis()
        val normSport = sport.trim().ifEmpty { "all" }
        val normQuery = query.trim().lowercase()
        val key = "$normSport|$normQuery"

        homeCache[key]?.takeIf { it.expiresAt > now }?.let {
            return DomainResult.Success(it.data)
        }

        // If full catalog ("all|") is cached in the 5-min session, filter in memory without extra network/DB queries
        val baseCached = homeCache["all|"]?.takeIf { it.expiresAt > now }?.data
        if (baseCached != null && (normSport != "all" || normQuery.isNotEmpty())) {
            val filtered = baseCached.facilities.filter { f ->
                val matchQuery = normQuery.isEmpty() ||
                    f.name.lowercase().contains(normQuery) ||
                    f.location.lowercase().contains(normQuery)
                matchQuery
            }
            if (normSport == "all") {
                val content = baseCached.copy(facilities = filtered)
                homeCache[key] = CacheEntry(content, now + CACHE_TTL_MS)
                return DomainResult.Success(content)
            }
        }

        return when (val result = caller.call { api.home(normSport, query.trim()) }) {
            is DomainResult.Success -> {
                val domain = result.data.toDomain()
                homeCache[key] = CacheEntry(domain, now + CACHE_TTL_MS)
                DomainResult.Success(domain)
            }
            is DomainResult.Failure -> result
        }
    }

    override suspend fun detail(id: String): DomainResult<FacilityDetail> {
        val now = System.currentTimeMillis()
        detailCache[id]?.takeIf { it.expiresAt > now }?.let {
            return DomainResult.Success(it.data)
        }
        return when (val result = caller.call { api.facility(id) }) {
            is DomainResult.Success -> {
                val domain = result.data.facility.toDomain()
                detailCache[id] = CacheEntry(domain, now + CACHE_TTL_MS)
                DomainResult.Success(domain)
            }
            is DomainResult.Failure -> result
        }
    }

    override suspend fun slots(facilityId: String, courtId: String, date: String): DomainResult<SlotSchedule> {
        return when (val result = caller.call { api.slots(facilityId, courtId, date) }) {
            is DomainResult.Success -> DomainResult.Success(result.data.toDomain())
            is DomainResult.Failure -> result
        }
    }
}
