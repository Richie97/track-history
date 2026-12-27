package app.trackevolution.core

import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.core.api.StaticToken
import app.trackevolution.core.model.HeartReading
import app.trackevolution.core.model.SessionHeartRate
import app.trackevolution.core.offline.InMemoryOfflinePersistence
import app.trackevolution.core.offline.OfflineStore
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.io.IOException
import kotlin.math.abs

/**
 * The rules of `test/unit/heart-rate.test.js` that a port gets wrong, the
 * cross-language pin against `contracts/logic/heart-rate.json`, and that the
 * client keeps heart rate out of the offline store. Every reading is made up.
 */
class HeartRateTest {
    private val t0 = 1_750_000_000_000.0
    private val windows = HeartRate.lapWindows(
        t0,
        listOf(
            HeartRate.TimedLap(120_000, 100.0, 220.0),
            HeartRate.TimedLap(121_000, 220.0, 341.0),
            HeartRate.TimedLap(122_000, 500.0, 622.0),
        ),
    )

    private fun at(s: Double, bpm: Double, source: String = "Watch") =
        HeartRate.Sample(t0 + s * 1000, t0 + s * 1000, bpm, source)

    @Test
    fun `a reading on the line belongs to the lap it starts`() {
        assertEquals(emptyList<HeartReading>(), HeartRate.lapReadings(listOf(at(220.0, 160.0)), windows[0]))
        assertEquals(listOf(HeartReading(0.0, 160)), HeartRate.lapReadings(listOf(at(220.0, 160.0)), windows[1]))
    }

    @Test
    fun `an in-lap's readings belong to neither lap beside it`() {
        val body = HeartRate.sessionHeartRate(listOf(at(330.0, 150.0), at(400.0, 190.0), at(510.0, 155.0)), windows)
        assertEquals(listOf(2, 3), body!!.laps.map { it.lapNum })
        assertEquals(2, HeartRate.readingCount(body))
    }

    @Test
    fun `two sources are never mixed`() {
        val ring = listOf(at(110.0, 150.0, "Oura"), at(170.0, 151.0, "Oura"))
        val watch = listOf(at(112.0, 160.0), at(117.0, 161.0), at(122.0, 162.0))
        val body = HeartRate.sessionHeartRate(ring + watch, windows)
        assertEquals("Watch", body!!.source)
        assertEquals(3, HeartRate.readingCount(body))
    }

    // ---- the client --------------------------------------------------------

    private val store = OfflineStore(InMemoryOfflinePersistence())
    private val requests = mutableListOf<String>()
    private var online = true
    private val api = ApiClient(
        MockEngine { request ->
            requests += "${request.method.value} ${request.url.encodedPath}"
            if (!online) throw IOException("Unable to resolve host")
            respond(Goldens.bodyText("event-heart-rate"), HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        },
        baseUrl = "https://example.test",
        tokens = StaticToken("tok"),
        offline = store,
    )

    @Test
    fun `is read live or not at all, and never queued`() = runTest {
        assertEquals(2, api.eventHeartRate(1).laps.size)
        assertEquals(emptyList<String>(), store.cachedKeys().toList())

        online = false
        assertThrows<ApiException> { api.eventHeartRate(1) }
        assertThrows<ApiException> { api.putHeartRate(1, SessionHeartRate("Watch", emptyList())) }
        assertThrows<ApiException> { api.setHeartRate(false) }
        assertFalse(OfflineStore.isQueueable("PUT", "/sessions/1/heart-rate"))
        assertFalse(OfflineStore.isQueueable("DELETE", "/sessions/1/heart-rate"))
        assertEquals(0, store.syncStatus.value.pending)
    }

    @Test
    fun `a student's client sends nothing`() = runTest {
        val student = api.forOwner(LogbookOwner.Student(id = 3, name = "Alex", pro = true))
        assertThrows<ApiException.ReadOnly> { student.eventHeartRate(1) }
        assertThrows<ApiException.ReadOnly> { student.putHeartRate(1, SessionHeartRate("Watch", emptyList())) }
        assertTrue(requests.isEmpty())
    }

    // ---- cross-language pin ------------------------------------------------

    private val lenient = Json { ignoreUnknownKeys = true }

    @Test
    fun `matches the web implementation's reference output`() {
        val f = lenient.decodeFromString(Fixture.serializer(), RepoRoot.path("contracts/logic/heart-rate.json").readText())
        assertEquals(HeartRate.BPM_MIN, f.constants.BPM_MIN)
        assertEquals(HeartRate.BPM_MAX, f.constants.BPM_MAX)
        assertEquals(HeartRate.MIN_READINGS, f.constants.MIN_READINGS)
        assertEquals(HeartRate.TRACE_MIN_READINGS, f.constants.TRACE_MIN_READINGS)
        assertEquals(HeartRate.TRACE_MAX_GAP_S, f.constants.TRACE_MAX_GAP_S)
        assertEquals(HeartRate.LOOK_DAYS, f.constants.LOOK_DAYS)
        assertEquals(HeartRate.LOOK_EVERY_MS, f.constants.LOOK_EVERY_MS)

        val windows = HeartRate.lapWindows(
            f.windows.startedAtMs,
            f.windows.laps.map { HeartRate.TimedLap(it.timeMs, it.startT, it.endT) },
        )
        assertEquals(f.windows.expected, windows)

        assertTrue(f.sessions.size >= 7)
        for (c in f.sessions) {
            val body = HeartRate.sessionHeartRate(c.samples, windows)
            assertEquals(c.source, HeartRate.pickSource(c.samples, windows), c.name)
            assertEquals(c.body, body, c.name)
            assertEquals(c.count, HeartRate.readingCount(body), c.name)
        }
        assertTrue(f.summaries.size >= 11)
        for (c in f.summaries) {
            assertEquals(c.summary, HeartRate.heartSummary(c.readings, c.timeMs), c.name)
            assertEquals(c.text, HeartRate.heartText(c.readings, c.timeMs), c.name)
        }
        for (c in f.sessionAverages) assertEquals(c.avg, HeartRate.sessionHeartAvg(c.laps))
        val series = HeartRate.heartSeries(f.series.readings, f.series.speed, f.series.dStepM, f.series.timeMs)
        assertEquals(f.series.expected.size, series.size)
        series.zip(f.series.expected).forEach { (got, want) ->
            assertEquals(want.s, got.s)
            assertEquals(want.bpm, got.bpm)
            assertTrue(abs(want.d - got.d) <= 1e-9) { "$want vs $got" }
        }
        assertTrue(HeartRate.heartSeries(f.series.readings, null, 20.0, 9000).isEmpty())
        assertTrue(f.starts.size >= 5)
        for (c in f.starts) {
            assertEquals(c.expected, HeartRate.lapStarts(c.laps.map { HeartRate.TimedLap(it.timeMs, it.startT, it.endT) }))
        }
        assertTrue(f.clocks.size >= 15)
        for (c in f.clocks) assertEquals(c.expected, HeartRate.recordingClock(c.name), c.name)
        for (c in f.pending) {
            assertEquals(c.state, HeartRate.pendingState(c.entry.savedAtMs, c.entry.lookedAtMs, c.nowMs), c.name)
        }
    }

    @Serializable
    private data class Fixture(
        val constants: Constants,
        val windows: Windows,
        val sessions: List<Session>,
        val summaries: List<SummaryCase>,
        val sessionAverages: List<Average>,
        val series: Series,
        val starts: List<Starts>,
        val clocks: List<Clock>,
        val pending: List<Pending>,
    )

    @Serializable
    private data class Clock(val name: String, val expected: HeartRate.RecordingClock? = null)

    @Serializable
    private data class Starts(val laps: List<LapIn>, val expected: List<Int?>? = null)

    @Suppress("PropertyName")
    @Serializable
    private data class Constants(
        val BPM_MIN: Double,
        val BPM_MAX: Double,
        val MIN_READINGS: Int,
        val TRACE_MIN_READINGS: Int,
        val TRACE_MAX_GAP_S: Double,
        val LOOK_DAYS: Int,
        val LOOK_EVERY_MS: Double,
    )

    @Serializable
    private data class LapIn(val timeMs: Int, val startT: Double? = null, val endT: Double? = null)

    @Serializable
    private data class Windows(val startedAtMs: Double, val laps: List<LapIn>, val expected: List<HeartRate.Window>)

    @Serializable
    private data class Session(
        val name: String,
        val samples: List<HeartRate.Sample>,
        val source: String?,
        val body: SessionHeartRate?,
        val count: Int,
    )

    @Serializable
    private data class SummaryCase(
        val name: String,
        val timeMs: Int,
        val readings: List<HeartReading>,
        val summary: HeartRate.Summary?,
        val text: String?,
    )

    @Serializable
    private data class Average(val laps: List<List<HeartReading>>, val avg: Int?)

    @Serializable
    private data class Series(
        val dStepM: Double,
        val timeMs: Int,
        val speed: List<Double>,
        val readings: List<HeartReading>,
        val expected: List<HeartRate.Point>,
    )

    @Serializable
    private data class Entry(val savedAtMs: Double, val lookedAtMs: Double?)

    @Serializable
    private data class Pending(val name: String, val entry: Entry, val nowMs: Double, val state: HeartRate.PendingState)
}
