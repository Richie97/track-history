package app.trackevolution.screens

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.SavedStateHandle
import app.trackevolution.core.CompareLaps
import app.trackevolution.core.EventDates
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.core.model.CornerTrends
import app.trackevolution.core.model.Lap
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.LocalUnitSystem
import app.trackevolution.ui.theme.TrackTheme
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The Corners card (NS-59 ticket 4), over the golden contract's own
 * `track-corners` capture: three events (the middle one wet, and its lap short
 * of the second corner), one left out for its length, two corners.
 *
 * What it pins: the card says the golden's numbers in both unit systems; a
 * free account and a 402 both get the offer in place, the first without a
 * request; under two usable events it is the empty state; a coach's view has
 * no card; the car choice is sent, and survives in the `SavedStateHandle`; and
 * *Compare these laps* hands over the row's two laps.
 */
@RunWith(RobolectricTestRunner::class)
class CornerTrendsCardTest {

    @get:Rule
    val compose = createComposeRule()

    private val requests = CopyOnWriteArrayList<String>()

    private fun api(
        corners: (vehicle: String?) -> String = { GOLDEN },
        status: HttpStatusCode = HttpStatusCode.OK,
    ): ApiClient {
        val engine = MockEngine { request ->
            val path = request.url.encodedPath
            val query = request.url.encodedQuery
            requests += path + if (query.isEmpty()) "" else "?$query"
            val json = headersOf(HttpHeaders.ContentType, "application/json")
            when {
                path.endsWith("/corners") && status != HttpStatusCode.OK ->
                    respond("""{"error":"pro required"}""", status, json)
                path.endsWith("/corners") -> respond(corners(request.url.parameters["vehicle_id"]), HttpStatusCode.OK, json)
                path.endsWith("/tracks") -> respond(TRACKS, HttpStatusCode.OK, json)
                path.endsWith("/events") -> respond("[]", HttpStatusCode.OK, json)
                else -> respond(ME, HttpStatusCode.OK, json)
            }
        }
        return ApiClient(engine, baseUrl = "https://example.test")
    }

    private fun model(api: ApiClient, saved: SavedStateHandle? = null) =
        TrackModel(CoroutineScope(Dispatchers.Default), api, trackId = TRACK_ID, saved = saved)

    private fun cornerRequests() = requests.filter { it.contains("/corners") }

    // ---- the words ---------------------------------------------------------

    @Test
    fun `the rows say the golden's numbers in both unit systems`() {
        val (t1, t2) = golden.corners
        assertEquals("49 → 54 mph", CornerTrendsText.speedLine(golden, t1, UnitSystem.IMPERIAL))
        assertEquals("79 → 87 km/h", CornerTrendsText.speedLine(golden, t1, UnitSystem.METRIC))
        assertEquals("13.82 → 12.86 s", CornerTrendsText.timeLine(golden, t1))
        assertEquals("best", CornerTrendsText.gapText(t1))

        assertEquals("60 → 59 mph", CornerTrendsText.speedLine(golden, t2, UnitSystem.IMPERIAL))
        assertEquals("97 → 95 km/h", CornerTrendsText.speedLine(golden, t2, UnitSystem.METRIC))
        assertEquals("12.12 → 12.15 s", CornerTrendsText.timeLine(golden, t2))
        assertEquals("+0.04 s", CornerTrendsText.gapText(t2))
    }

    @Test
    fun `the headline, the footer and the visits are the golden's too`() {
        assertEquals(
            "T1 · −0.95 s since ${EventDates.fmtDate("2026-02-14")}",
            CornerTrendsText.gainedLine(golden),
        )
        assertEquals("T2 · +0.04 s off your own best", CornerTrendsText.leftLine(golden))
        assertEquals("3 events · 1 left out (lap length didn't match)", CornerTrendsText.footer(golden))
        assertTrue(CornerTrendsText.hasWet(golden))

        val (t1, t2) = golden.corners
        val wet = golden.events[1]
        assertEquals(
            "${EventDates.fmtDate("2026-03-07")} · wet · 42 mph · 15.69 s",
            CornerTrendsText.visitLine(wet, t1.visits[1], UnitSystem.IMPERIAL),
        )
        assertEquals(
            "${EventDates.fmtDate("2026-03-07")} · wet · 67 km/h · 15.69 s",
            CornerTrendsText.visitLine(wet, t1.visits[1], UnitSystem.METRIC),
        )
        // The wet lap stopped short of the second corner: a null visit.
        assertEquals(
            "${EventDates.fmtDate("2026-03-07")} · wet · this lap doesn't cover the corner",
            CornerTrendsText.visitLine(wet, t2.visits[1], UnitSystem.IMPERIAL),
        )
    }

    @Test
    fun `a wet visit is listed and never one of a row's two figures`() {
        // The wet event is the middle one; make it the latest and the row must
        // still end on the latest *dry* visit, as the server's gap does.
        val wetLast = golden.copy(events = listOf(golden.events[0], golden.events[2], golden.events[1]))
        val corner = golden.corners[0].let { it.copy(visits = listOf(it.visits[0], it.visits[2], it.visits[1])) }
        assertEquals(listOf(0, 1), CornerTrendsText.trendIndexes(wetLast, corner))
        assertEquals("13.82 → 12.86 s", CornerTrendsText.timeLine(wetLast, corner))
    }

    @Test
    fun `an unknown reason is counted without inventing words for it`() {
        val later = golden.copy(excluded = listOf(golden.excluded[0].copy(reason = "added_later")))
        assertEquals("3 events · 1 left out", CornerTrendsText.footer(later))
        assertNull(CornerTrendsText.reasonText("added_later"))
    }

    @Test
    fun `compare opens the best visit against the latest`() {
        val trends = trend(times = listOf(5000, 4000, 4500))
        val pair = CornerTrendsText.comparePair(trends, trends.corners[0])!!
        assertEquals(20 to 30, pair.first.lapId to pair.second.lapId)
    }

    @Test
    fun `when the latest is the best, compare opens the first visit against it`() {
        val trends = trend(times = listOf(5000, 4500, 4000))
        val pair = CornerTrendsText.comparePair(trends, trends.corners[0])!!
        assertEquals(10 to 30, pair.first.lapId to pair.second.lapId)
    }

    @Test
    fun `one visit is nothing to compare`() {
        val trends = trend(times = listOf(5000, null, null))
        assertNull(CornerTrendsText.comparePair(trends, trends.corners[0]))
        assertEquals("5.00 s", CornerTrendsText.timeLine(trends, trends.corners[0]))
    }

    @Test
    fun `a corner's span covers it on a sparse line`() {
        val line = CornerTrends.Line(
            points = listOf(listOf(0.0, 0.0), listOf(1.0, 0.0), listOf(2.0, 0.0), listOf(3.0, 0.0)),
            distanceM = listOf(0.0, 100.0, 200.0, 300.0),
        )
        val corner = golden.corners[0].copy(startM = 150.0, endM = 250.0)
        assertEquals(1..3, CornerTrendsText.spanIndexes(line, corner))
        assertEquals(4, CornerTrendsText.lineSamples(line)!!.size)
        assertNull(CornerTrendsText.lineSamples(line.copy(distanceM = listOf(0.0))))
    }

    @Test
    fun `preset laps pick their rows, and anything else leaves the default`() {
        val rows = listOf(
            CompareLaps.Row(7, "2026-06-01", null, 40, "AM", 1, 92_000, 0),
            CompareLaps.Row(7, "2026-06-01", null, 40, "AM", 2, 91_000, 1),
            CompareLaps.Row(8, "2026-07-04", null, 50, null, 1, 89_000, 0),
        )
        val laps = mapOf(
            40 to listOf(Lap(id = 401, sessionId = 40, lapNum = 1, timeMs = 92_000), Lap(id = 402, sessionId = 40, lapNum = 2, timeMs = 91_000)),
            50 to listOf(Lap(id = 501, sessionId = 50, lapNum = 1, timeMs = 89_000)),
        )
        assertEquals(CompareLaps.Picks(1, 2), CompareLapsModel.presetPicks(rows, laps, 402, 501))
        assertNull(CompareLapsModel.presetPicks(rows, laps, 402, 402))
        assertNull(CompareLapsModel.presetPicks(rows, laps, 402, 999))
        assertNull(CompareLapsModel.presetPicks(rows, laps, null, 501))
    }

    // ---- the model ---------------------------------------------------------

    @Test
    fun `the car choice is sent and kept across process death`() {
        val api = api(corners = { TWO_CARS })
        val handle = SavedStateHandle()
        val first = model(api, handle)
        first.loadCorners()
        await { first.cornerTrends != null && !first.cornersLoading }
        assertEquals(listOf("/api/tracks/$TRACK_ID/corners"), cornerRequests())

        first.toggleCorner(1)
        first.pickCornerCar(first.cornerTrends!!.vehicles[1])
        await { cornerRequests().size == 2 && !first.cornersLoading }
        assertEquals("/api/tracks/$TRACK_ID/corners?vehicle_id=none", cornerRequests()[1])
        // A new car is a new corner list: the open row does not carry over.
        assertNull(first.openCorner)

        // The process died; the handle is what is left.
        val restored = model(api, handle)
        assertEquals(CornerTrends.NO_CAR, restored.cornerCar)
        restored.loadCorners()
        await { cornerRequests().size == 3 }
        assertEquals("/api/tracks/$TRACK_ID/corners?vehicle_id=none", cornerRequests()[2])
    }

    @Test
    fun `picking the car already on show asks nothing`() {
        val model = model(api(corners = { TWO_CARS }))
        model.loadCorners()
        await { model.cornerTrends != null && !model.cornersLoading }
        model.pickCornerCar(model.cornerTrends!!.vehicles[0])
        assertEquals(1, cornerRequests().size)
    }

    @Test
    fun `a coach's view never asks for a student's corners`() {
        val student = api().forOwner(LogbookOwner.Student(id = 3, name = "Alex", pro = true))
        val model = model(student)
        model.loadCorners()
        assertFalse(model.cornersLoading)
        assertTrue(cornerRequests().isEmpty())
    }

    // ---- the card ----------------------------------------------------------

    @Test
    fun `a Pro account's card reads the trend and offers each row and the compare`() {
        val model = model(api())
        val compared = mutableListOf<Pair<Int, Int>>()
        show(model, canView = true, onCompare = { a, b -> compared += a to b })
        await { model.cornerTrends != null }
        compose.waitForIdle()
        invoke(CornerTrendsText.SHOW)

        val said = description()
        assertTrue(said, said.contains("T1: minimum speed 49 to 54 mph, time 13.82 to 12.86 seconds, the latest is your best"))
        assertTrue(said, said.contains("T2: minimum speed 60 to 59 mph, time 12.12 to 12.15 seconds, plus 0.04 seconds off your best"))
        assertTrue(said, said.contains(CornerTrendsText.NUMBERS_NOTE))
        assertEquals(listOf(CornerTrendsText.HIDE, "Show T1 by event", "Show T2 by event"), actions())

        invoke("Show T2 by event")
        assertEquals(2, model.openCorner)
        assertTrue(description().contains("this lap doesn't cover the corner"))
        val compare = actions().single { it.startsWith(CornerTrendsText.COMPARE) }
        invoke(compare)
        // The golden normalises every id to 1; which laps a row picks is the
        // pure tests' claim, that they are handed over is this one's.
        val pair = CornerTrendsText.comparePair(golden, golden.corners[1])!!
        assertEquals(listOf(pair.first.lapId to pair.second.lapId), compared)

        invoke("Hide T2 by event")
        assertNull(model.openCorner)
    }

    @Test
    fun `the card lands closed, saying what is inside, and opens and shuts`() {
        val handle = SavedStateHandle()
        val model = model(api(), handle)
        show(model, canView = true)
        await { model.cornerTrends != null }
        compose.waitForIdle()

        assertFalse(model.cornersExpanded)
        val closed = description()
        assertTrue(closed, closed.startsWith("${CornerTrendsText.TITLE}. "))
        assertTrue(closed, closed.contains("2 corners"))
        assertFalse(closed, closed.contains("T1:"))
        assertEquals(listOf(CornerTrendsText.SHOW), actions())
        assertEquals("Collapsed", card().config[SemanticsProperties.StateDescription])

        invoke(CornerTrendsText.SHOW)
        assertTrue(model.cornersExpanded)
        assertTrue(description().contains("T1:"))
        assertEquals("Expanded", card().config[SemanticsProperties.StateDescription])
        // Open survives process death with the page; a fresh visit is a new handle.
        assertTrue(model(api(), handle).cornersExpanded)
        assertFalse(model(api()).cornersExpanded)

        invoke(CornerTrendsText.HIDE)
        assertFalse(model.cornersExpanded)
        assertEquals(listOf(CornerTrendsText.SHOW), actions())
    }

    @Test
    fun `metric units reach the card`() {
        val model = model(api())
        show(model, canView = true, units = UnitSystem.METRIC)
        await { model.cornerTrends != null }
        compose.waitForIdle()
        invoke(CornerTrendsText.SHOW)
        assertTrue(description().contains("T1: minimum speed 79 to 87 km/h"))
    }

    @Test
    fun `a free account gets the offer in place and nothing is asked`() {
        var subscribed = 0
        show(model(api()), canView = false, onSubscribe = { subscribed++ })
        compose.onNodeWithTag("proLocked").assertExists()
        compose.onNodeWithText("See Track Evolution Pro").performClick()
        assertEquals(1, subscribed)
        assertTrue(cornerRequests().isEmpty())
        assertTrue(compose.onAllNodesWithTag("cornersCard").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun `a 402 is the offer, never an error`() {
        val model = model(api(status = HttpStatusCode.PaymentRequired))
        show(model, canView = true)
        await { model.cornersLocked }
        compose.waitForIdle()
        compose.onNodeWithTag("proLocked").assertExists()
        assertNull(model.cornersError)
        assertTrue(compose.onAllNodesWithTag("retry").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun `under two usable events it is the empty state, with the other car still on offer`() {
        val model = model(api(corners = { ONE_EVENT }))
        show(model, canView = true)
        await { model.cornerTrends != null }
        compose.waitForIdle()
        assertTrue(description(), description().contains(CornerTrendsText.NO_TREND))
        invoke(CornerTrendsText.SHOW)
        val said = description()
        assertTrue(said, said.contains("Corner trends need two events with a telemetry lap in the same car. This car has 1 here"))
        assertEquals(listOf(CornerTrendsText.HIDE, "Show ${CornerTrendsText.NO_CAR_NAME}"), actions())
    }

    @Test
    fun `a failed load says why and retries through the one control`() {
        val model = model(api(status = HttpStatusCode.InternalServerError))
        show(model, canView = true)
        await { model.cornersError != null }
        compose.waitForIdle()
        compose.onNodeWithTag("retry").assertExists()
        val before = cornerRequests().size
        compose.onNodeWithTag("retry").performClick()
        await { cornerRequests().size == before + 1 }
    }

    @Test
    fun `the track page has the card for its owner and none for a coach`() {
        val owner = model(api())
        showPage(owner, readOnly = false)
        await { owner.state == LoadState.Ready }
        compose.waitForIdle()
        compose.onNodeWithTag("proLocked").assertExists()
    }

    @Test
    fun `a coach's read-only track page has no Corners card and no offer`() {
        val coach = model(api())
        showPage(coach, readOnly = true)
        await { coach.state == LoadState.Ready }
        compose.waitForIdle()
        assertTrue(compose.onAllNodesWithTag("proLocked").fetchSemanticsNodes().isEmpty())
        assertTrue(compose.onAllNodesWithTag("cornersCard").fetchSemanticsNodes().isEmpty())
        assertTrue(cornerRequests().isEmpty())
    }

    // ---- helpers -----------------------------------------------------------

    private fun show(
        model: TrackModel,
        canView: Boolean,
        units: UnitSystem = UnitSystem.IMPERIAL,
        onSubscribe: () -> Unit = {},
        onCompare: (Int, Int) -> Unit = { _, _ -> },
    ) {
        shown = true
        compose.setContent {
            TrackTheme {
                CompositionLocalProvider(LocalUnitSystem provides units) {
                    CornersCard(model = model, canView = canView, onSubscribe = onSubscribe, onCompare = onCompare)
                }
            }
        }
    }

    private fun showPage(model: TrackModel, readOnly: Boolean) {
        shown = true
        compose.setContent {
            TrackTheme {
                TrackScreen(
                    model = model,
                    onOpenEvent = {},
                    onAddEvent = {},
                    onCompareLaps = {},
                    onLeaderboard = {},
                    onShare = {},
                    serverUrl = "https://example.test",
                    readOnly = readOnly,
                    // A coach who is Pro themselves: still nothing.
                    canViewCornerTrends = readOnly,
                )
            }
        }
    }

    private var shown = false

    /**
     * Until a model's request, made on its own dispatcher, has answered. With
     * a composition on show the rule waits, so the answer is drawn too.
     */
    private fun await(condition: () -> Boolean) {
        if (shown) {
            compose.waitUntil(10_000) { condition() }
            return
        }
        val deadline = System.currentTimeMillis() + 10_000
        while (!condition()) {
            check(System.currentTimeMillis() < deadline) { "timed out waiting for the model" }
            Thread.sleep(5)
        }
    }

    private fun card() = compose.onNodeWithTag("cornersCard").fetchSemanticsNode()

    private fun description(): String =
        card().config[SemanticsProperties.ContentDescription].joinToString(" ")

    private fun actions(): List<String> =
        card().config.getOrElse(SemanticsActions.CustomActions) { emptyList() }.map { it.label }

    private fun invoke(label: String) {
        val action = card().config[SemanticsActions.CustomActions].first { it.label == label }
        compose.runOnIdle { action.action() }
        compose.waitForIdle()
    }

    /** One corner over three dry events whose laps are 10, 20 and 30. */
    private fun trend(times: List<Int?>): CornerTrends {
        val dry = times.filterNotNull()
        return CornerTrends(
            trackId = 1,
            vehicleId = 2,
            vehicles = listOf(CornerTrends.TrendVehicle(vehicleId = 2, name = "Car", events = 3)),
            stepM = 20.0,
            lengthM = 1000.0,
            events = listOf("2026-01-01", "2026-02-01", "2026-03-01").mapIndexed { i, date ->
                CornerTrends.TrendEvent(
                    eventId = i + 1,
                    startDate = date,
                    conditions = if (i == 0) null else "dry",
                    sessionId = i + 1,
                    lapId = (i + 1) * 10,
                    timeMs = 60_000,
                )
            },
            excluded = emptyList(),
            corners = listOf(
                CornerTrends.Corner(
                    n = 1,
                    startM = 100.0,
                    endM = 200.0,
                    peakG = 1.0,
                    visits = times.map { ms -> ms?.let { CornerTrends.Visit(minSpeedKph = 80.0, timeMs = it) } },
                    bestTimeMs = dry.minOrNull(),
                    bestEventId = null,
                    gainedMs = if (dry.size < 2) null else dry.first() - dry.last(),
                    leftMs = if (dry.size < 2) null else dry.last() - dry.min(),
                ),
            ),
            headline = CornerTrends.Headline(),
            line = null,
        )
    }

    private companion object {
        const val ME = """
            {"user":{"id":1,"email":"e@example.test","name":"Eric","share_slug":"eric"},
             "totals":{"events":1,"track_days":1}}
        """

        private val repoRoot: File = run {
            var candidate: File? = File(System.getProperty("user.dir")).absoluteFile
            while (candidate != null) {
                if (File(candidate, "package.json").isFile) return@run candidate
                candidate = candidate.parentFile
            }
            error("repository root not found above ${System.getProperty("user.dir")}")
        }

        private fun goldenBody(name: String) =
            Json.parseToJsonElement(File(repoRoot, "contracts/golden/$name.json").readText()).jsonObject["body"]!!

        private val body: JsonObject = goldenBody("track-corners").jsonObject

        val GOLDEN: String = body.toString()
        val golden: CornerTrends = Json.decodeFromString(CornerTrends.serializer(), GOLDEN)

        private val noCar = JsonObject(
            mapOf("events" to JsonPrimitive(2), "name" to JsonNull, "vehicle_id" to JsonNull),
        )

        /** The golden with a second group in the picker: the events with no car linked. */
        val TWO_CARS: String =
            JsonObject(body + ("vehicles" to JsonArray(body["vehicles"]!!.jsonArray + noCar))).toString()

        /** One usable event: no corner list, and the other car still to pick. */
        val ONE_EVENT: String = JsonObject(
            body + mapOf(
                "vehicles" to JsonArray(body["vehicles"]!!.jsonArray + noCar),
                "events" to JsonArray(listOf(body["events"]!!.jsonArray[0])),
                "excluded" to JsonArray(emptyList()),
                "corners" to JsonArray(emptyList()),
                "headline" to JsonObject(mapOf("most_gained" to JsonNull, "most_left" to JsonNull)),
            ),
        ).toString()

        // One row of the golden's tracks list: models decode strictly, and every
        // row in a capture carries id 1.
        private val track = goldenBody("tracks-list").jsonArray[0].jsonObject
        val TRACKS: String = "[$track]"
        val TRACK_ID: Int = track["id"].toString().toInt()
    }
}
