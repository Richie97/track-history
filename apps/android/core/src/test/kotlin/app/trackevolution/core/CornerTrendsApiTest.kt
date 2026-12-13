package app.trackevolution.core

import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.core.api.StaticToken
import app.trackevolution.core.model.CornerTrends
import app.trackevolution.core.offline.InMemoryOfflinePersistence
import app.trackevolution.core.offline.OfflineStore
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.io.IOException

/**
 * `ApiClient.cornerTrends` (NS-59): the path and the car filter, the offline
 * cache keyed per car, the 402 as its own exception, and a student's client
 * refusing unsent — the route is not on the coach mount.
 */
class CornerTrendsApiTest {

    private val store = OfflineStore(InMemoryOfflinePersistence())
    private val requests = mutableListOf<String>()
    private var online = true
    private var status = HttpStatusCode.OK

    private val api: ApiClient = run {
        val engine = MockEngine { request ->
            val query = request.url.encodedQuery
            requests += request.url.encodedPath + if (query.isEmpty()) "" else "?$query"
            if (!online) throw IOException("Unable to resolve host")
            val body = if (status == HttpStatusCode.OK) Goldens.bodyText("track-corners") else """{"error":"pro required"}"""
            respond(body, status, headersOf(HttpHeaders.ContentType, "application/json"))
        }
        ApiClient(engine, baseUrl = "https://example.test", tokens = StaticToken("tok"), offline = store)
    }

    private val golden = Goldens.decode("track-corners", CornerTrends.serializer())

    @Test
    fun `asks for the default car, one car, or the events with no car`() = runTest {
        assertEquals(golden, api.cornerTrends(3))
        api.cornerTrends(3, "2")
        api.cornerTrends(3, CornerTrends.NO_CAR)
        assertEquals(
            listOf("/api/tracks/3/corners", "/api/tracks/3/corners?vehicle_id=2", "/api/tracks/3/corners?vehicle_id=none"),
            requests,
        )
    }

    @Test
    fun `reads offline from the cached response, one entry per car`() = runTest {
        val fresh = api.cornerTrends(3, "2")

        online = false
        assertEquals(fresh, api.cornerTrends(3, "2"))
        assertTrue(store.syncStatus.value.offline)
        // Another car's trend was never fetched, and one car's is not another's.
        val error = assertThrows<ApiException.Transport> { api.cornerTrends(3, "5") }
        assertEquals(ApiException.OFFLINE_UNCACHED, error.message)
    }

    @Test
    fun `a 402 is the paywall's exception, even with a trend cached`() = runTest {
        api.cornerTrends(3)
        status = HttpStatusCode.PaymentRequired
        val error = assertThrows<ApiException.PaymentRequired> { api.cornerTrends(3) }
        assertTrue(error.isPaymentRequired)
    }

    @Test
    fun `a student's client sends nothing`() = runTest {
        val student = api.forOwner(LogbookOwner.Student(id = 3, name = "Alex", pro = true))
        assertThrows<ApiException.ReadOnly> { student.cornerTrends(3) }
        assertTrue(requests.isEmpty())
    }

    @Test
    fun `dry is no label or the dry label`() {
        assertTrue(CornerTrends.isDry(null))
        assertTrue(CornerTrends.isDry("dry"))
        assertFalse(CornerTrends.isDry("wet"))
        assertFalse(CornerTrends.isDry("mixed"))
    }
}
