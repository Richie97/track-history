package app.trackevolution.core

import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.core.api.StaticToken
import app.trackevolution.core.model.Entitlement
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
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

/**
 * The sample logbook (NS-64): the server's own files decode with the models a
 * student's logbook does, and its owner reads through `/sample`, writes nothing
 * and opens every chart.
 */
class SampleLogbookTest {

    private val store = OfflineStore(InMemoryOfflinePersistence())
    private val requests = mutableListOf<String>()

    /** `/api/sample/…` answered from `public/sample/`, as `routes/sample.ts` does. */
    private val root = ApiClient(
        MockEngine { request ->
            val path = request.url.encodedPath
            requests += "${request.method.value} $path"
            val json = headersOf(HttpHeaders.ContentType, "application/json")
            val name = path.removePrefix("/api/sample/").replace("me/profile", "profile").replace("events/", "event-")
            val file = RepoRoot.path("public/sample/$name.json")
            if (path.startsWith("/api/sample/") && file.isFile) {
                respond(file.readText(), HttpStatusCode.OK, json)
            } else {
                respond("""{"error":"not found"}""", HttpStatusCode.NotFound, json)
            }
        },
        baseUrl = "https://example.test",
        tokens = StaticToken("tok"),
        offline = store,
    )

    private val sample = root.forOwner(LogbookOwner.Sample)

    @Test
    fun `every file decodes as a student's logbook`() = runTest {
        val profile = sample.profile()
        assertTrue(profile.pro)
        assertFalse(profile.name.isNullOrEmpty())
        assertTrue(sample.tracks().isNotEmpty())
        assertTrue(sample.vehicles().isNotEmpty())
        val events = sample.events()
        assertTrue(events.isNotEmpty())
        for (event in events) {
            val detail = sample.event(event.id)
            assertEquals(event.id, detail.event.id)
            // The circuit is nowhere.
            assertTrue(detail.sessions.all { it.traceGeo == null })
        }
        assertTrue(requests.all { it.startsWith("GET /api/sample/") }, requests.toString())
    }

    @Test
    fun `the front page starts at the track driven most and its latest telemetry`() = runTest {
        val tracks = sample.tracks()
        val past = sample.events().filter { it.lapCount > 0 || it.bestMs != null }
        val start = SampleLogbook.sampleStarts(tracks, past)
        assertEquals(tracks.maxOf { it.eventCount }, start.track?.eventCount)
        assertEquals(start.track?.id, start.event?.trackId)
        val detail = sample.event(assertNotNullAndGet(start.event).id)
        assertTrue(detail.sessions.any { (it.channels?.laps?.size ?: 0) > 1 })
        assertNull(SampleLogbook.sampleStarts(emptyList(), emptyList()).track)
        assertNull(SampleLogbook.sampleStarts(tracks, emptyList()).event)
    }

    @Test
    fun `it is cached under its own prefix, apart from the viewer's logbook`() = runTest {
        sample.events()
        assertNotNull(store.cachedGet("/sample/events"))
        assertNull(store.cachedGet("/events"))
        // And never warmed: nobody opens it in a paddock.
        requests.clear()
        sample.warmCache(sample.events())
        assertEquals(listOf("GET /api/sample/events"), requests)
    }

    @Test
    fun `a write or a comment in it is refused before it is sent`() = runTest {
        assertThrows<ApiException.ReadOnly> { sample.deleteLap(3) }
        assertThrows<ApiException.ReadOnly> { sample.updateProfile(null) }
        assertThrows<ApiException.ReadOnly> { sample.eventComments(LogbookOwner.Sample, 1) }
        assertThrows<ApiException.ReadOnly> { sample.postComment(LogbookOwner.Sample, 1, "Hi") }
        assertThrows<ApiException.ReadOnly> { sample.markCommentsSeen(LogbookOwner.Sample, 1) }
        assertTrue(requests.isEmpty(), requests.toString())
        assertEquals(0, store.pendingCount())
    }

    @Test
    fun `it opens every chart, and says so only to a viewer without Pro`() {
        val owner = LogbookOwner.Sample
        val free = Entitlement.FREE
        val pro = Entitlement(tier = Entitlement.Tier.PRO)
        assertTrue(owner.readOnly)
        assertEquals("/sample", owner.pathPrefix)
        assertTrue(Entitlement.canViewChannels(owner.entitlement(free)))
        assertTrue(Entitlement.canViewChannels(owner.entitlement(null)))
        assertEquals(
            "This sample shows Pro. On the free plan you keep the speed, throttle and brake traces.",
            owner.sampleProNote(free),
        )
        assertNull(owner.sampleProNote(pro))
        assertNull(LogbookOwner.Me.sampleProNote(free))
        assertNull(LogbookOwner.Student(7, "Alex", pro = true).sampleProNote(free))
    }

    private fun <T : Any> assertNotNullAndGet(value: T?): T = value ?: throw AssertionError("expected a value")
}
