package app.trackevolution.recording

import android.content.Context
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import app.trackevolution.clips.ClipRequest
import app.trackevolution.core.HeartRate
import app.trackevolution.core.LineReview
import app.trackevolution.core.LocationFix
import app.trackevolution.core.NewEventDates
import app.trackevolution.core.RecorderCore
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.model.ClipStorage
import app.trackevolution.core.model.Entitlement
import app.trackevolution.core.telemetry.ByteArraySource
import app.trackevolution.core.telemetry.LapClips
import app.trackevolution.core.telemetry.ParsedTelemetry
import app.trackevolution.videoimport.ImportedClip
import app.trackevolution.videoimport.TelemetryImporter
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The review flow as the importer drives it: several clips, one picked line
 * applied to the ones that need it, and a `POST /events/:id/sessions` per
 * included clip carrying laps, the racing line and the per-lap channels.
 *
 * What is asserted here is the *shape of the request* the phone sends — the
 * parsers' correctness is `VideoContractTest`'s job in `:core`, and the flow's
 * job is to not lose anything between a parsed clip and the wire. The recording
 * case is here too, because generalising the flow gave a recorded session
 * per-lap channels for the first time, and that is worth pinning.
 */
@RunWith(RobolectricTestRunner::class)
class RecordingFlowImportTest {

    private val context: Context = ApplicationProvider.getApplicationContext()
    private val posted = CopyOnWriteArrayList<Pair<String, String>>()

    private fun api(events: String = EVENTS): ApiClient {
        val engine = MockEngine { request ->
            val path = request.url.encodedPath
            val body = when {
                request.method == HttpMethod.Post && path.matches(Regex(".*/events/\\d+/sessions$")) -> {
                    posted.add(path to (request.body as TextContent).text)
                    """{"id":501}"""
                }
                path.endsWith("/events") -> events
                else -> """{"ok":true}"""
            }
            respond(body, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }
        return ApiClient(engine, baseUrl = "https://example.test")
    }

    private fun fixture(name: String): ByteArray {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (dir != null && !File(dir, "package.json").isFile) dir = dir.parentFile
        return File(dir ?: error("repository root not found"), "contracts/logic/video/$name").readBytes()
    }

    private fun clip(name: String): ImportedClip =
        TelemetryImporter.parseOne(name) { ByteArraySource(fixture(name)) }

    private fun awaitSaved(flow: RecordingFlow) = runBlocking {
        withTimeout(15_000) { flow.saved.first { it } }
    }

    private fun awaitEvents(flow: RecordingFlow) = runBlocking {
        withTimeout(15_000) { while (flow.state.value.events.isEmpty()) delay(5) }
    }

    private fun body(i: Int) = Json.parseToJsonElement(posted[i].second).jsonObject

    @Test
    fun `with no events it stages for a new event, and leaving the form brings the review back intact`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api(events = "[]"))
        flow.beginImport(TelemetryImporter.finish(listOf(clip("pdr-delta.mp4"))), preferredEventId = null)
        runBlocking { withTimeout(15_000) { while (!flow.state.value.eventsLoaded) delay(5) } }

        assertTrue("an answer with no events offers a new one", flow.state.value.offersNewEvent)
        assertFalse("and there is nothing to Save onto", flow.state.value.canSave)

        flow.stageForNewEvent()
        assertTrue(flow.state.value.awaitingNewEvent)
        assertEquals(
            "the new event is dated from the clip, one day long",
            NewEventDates.Span("2026-06-20", 1),
            flow.stagedSpan,
        )
        val handed = flow.takeStaged()
        assertNull("taken with the drafts", flow.stagedSpan)
        assertEquals(1, handed.size)
        assertEquals(listOf(47124, 47124), handed[0].laps)

        // Back out of the form: the review is as it was, nothing posted.
        flow.newEventAbandoned()
        var state = flow.state.value
        assertFalse(state.awaitingNewEvent)
        assertEquals(1, state.items.size)
        assertTrue(state.items[0].include)
        assertTrue(flow.staged.value.isEmpty())
        assertTrue(posted.isEmpty())

        // Again, and this time the form creates the event and posts it.
        flow.stageForNewEvent()
        flow.newEventCreated(context, flow.takeStaged())
        state = flow.state.value
        assertFalse(state.awaitingNewEvent)
        assertTrue("the review is done with", state.items.isEmpty())
    }

    @Test
    fun `events that fail to load are said with a retry, not an empty picker`() {
        var fail = true
        val engine = MockEngine { request ->
            if (fail && request.url.encodedPath.endsWith("/events")) {
                respond("""{"error":"Server is down"}""", HttpStatusCode.InternalServerError, headersOf(HttpHeaders.ContentType, "application/json"))
            } else {
                respond(EVENTS, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
            }
        }
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), ApiClient(engine, baseUrl = "https://example.test"))
        flow.beginImport(TelemetryImporter.finish(listOf(clip("pdr-delta.mp4"))), preferredEventId = null)
        runBlocking { withTimeout(15_000) { while (flow.state.value.eventsError == null) delay(5) } }

        assertEquals("Couldn't load your events: Server is down", flow.state.value.eventsError)
        assertFalse("no answer about the logbook, so no new event either", flow.state.value.offersNewEvent)

        fail = false
        flow.reloadEvents()
        awaitEvents(flow)
        assertNull(flow.state.value.eventsError)
        assertEquals(7, flow.state.value.selectedEventId)
    }

    @Test
    fun `an import begun from the form offers no new event`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        flow.beginImport(TelemetryImporter.finish(listOf(clip("pdr-delta.mp4"))), preferredEventId = null, forNewEvent = true)
        assertFalse("begun from the form, the event is the one being typed", flow.state.value.offersNewEvent)
        flow.stageForNewEvent()
        assertFalse(flow.state.value.awaitingNewEvent)
        assertTrue(flow.staged.value.isEmpty())
    }

    @Test
    fun `imports a batch, applies one line to the clip that needs it, and posts what was included`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        // A GoPro clip (needs a line) and a beacon-timed PDR clip (arrives with laps).
        flow.beginImport(TelemetryImporter.finish(listOf(clip("gopro.mp4"), clip("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)

        var state = flow.state.value
        assertTrue(state.isImport)
        assertEquals(2, state.items.size)
        assertTrue("the GoPro trace goes to the picker", state.needsLinePick)
        val gopro = state.items.indexOfFirst { it.file == "gopro.mp4" }
        val pdr = state.items.indexOfFirst { it.file == "pdr-delta.mp4" }
        assertFalse("no laps yet, so not included yet", state.items[gopro].include)
        assertTrue("beacon laps are included from the start", state.items[pdr].include)
        assertEquals(listOf(47124, 47124), state.items[pdr].laps.map { it.timeMs })
        assertEquals("PDR 09:15:00", state.items[pdr].label)
        assertEquals("GoPro 09:15:00", state.items[gopro].label)
        assertEquals(7, state.selectedEventId)

        // The same pick the contract fixture records: a quarter lap in.
        flow.pick(118)
        state = flow.state.value
        assertNull(state.problem)
        assertEquals(listOf(47124, 47124, 47124), state.items[gopro].laps.map { it.timeMs })
        assertTrue("a pick that produced laps includes the clip", state.items[gopro].include)
        assertEquals(2, state.selectedCount)

        // Leave the PDR clip out; the choice is the driver's and sticks.
        flow.setInclude(pdr, false)
        flow.setLabel(gopro, "Morning session")
        flow.pick(118)
        assertFalse(flow.state.value.items[pdr].include)

        flow.save(context)
        awaitSaved(flow)

        assertEquals(1, posted.size)
        assertEquals("/api/events/7/sessions", posted[0].first)
        val draft = body(0)
        assertEquals("Morning session", draft["label"]!!.jsonPrimitive.content)
        assertEquals(
            "Imported from gopro.mp4 — lap times derived from GPS start/finish crossings (~±0.1–0.3s)",
            draft["notes"]!!.jsonPrimitive.content,
        )
        assertEquals(listOf(47124, 47124, 47124), draft["laps"]!!.jsonArray.map { it.jsonPrimitive.content.toInt() })
        assertTrue("the best lap's racing line", draft["trace"]!!.jsonArray.size > 10)
        assertAnchored(draft)
        val channels = draft["channels"]!!.jsonObject
        assertEquals(3, channels["laps"]!!.jsonArray.size)
        assertEquals(20.0, channels["dStepM"]!!.jsonPrimitive.content.toDouble(), 0.0)
        assertEquals(7, flow.savedEventId)
    }

    /**
     * Started from the New Event form (`Route.Import.forNewEvent`): there is no
     * event to post onto, so "save" stages the same drafts the loop would have
     * posted and fetches no event list — the form posts them after `POST /events`.
     */
    @Test
    fun `an import for a new event stages its drafts instead of posting them`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        flow.beginImport(TelemetryImporter.finish(listOf(clip("pdr-delta.mp4"))), preferredEventId = null, forNewEvent = true)
        val state = flow.state.value
        assertTrue(state.forNewEvent)
        assertTrue("no event needed to save", state.canSave)
        assertNull(state.selectedEventId)

        flow.save(context)
        awaitSaved(flow)

        assertEquals("nothing reaches the server from the review", 0, posted.size)
        val staged = flow.staged.value
        assertEquals(1, staged.size)
        assertEquals("PDR 09:15:00", staged[0].label)
        assertEquals(listOf(47124, 47124), staged[0].laps)
        assertEquals("Imported from pdr-delta.mp4", staged[0].notes)
        assertEquals(2, staged[0].channels!!.laps.size)
        assertTrue("the racing line rides along", staged[0].trace!!.size > 10)
        assertNull(flow.savedEventId)

        assertNull("the form's own import leaves its date alone", flow.stagedSpan)
        assertEquals(staged, flow.takeStaged())
        assertEquals("taken once", emptyList<Any>(), flow.staged.value)
    }

    @Test
    fun `a PDR clip with beacons needs no line and posts its car channels`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        flow.beginImport(TelemetryImporter.finish(listOf(clip("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)
        assertFalse("beacon-timed laps skip the picker", flow.state.value.needsLinePick)
        assertTrue(flow.state.value.canSave)

        flow.save(context)
        awaitSaved(flow)

        val draft = body(0)
        val lap = draft["channels"]!!.jsonObject["laps"]!!.jsonArray[0].jsonObject
        for (name in listOf("speed", "rpm", "latG", "throttle", "brake", "steering")) {
            assertTrue("$name is carried", lap[name]!!.jsonArray.size > 80)
        }
        assertEquals("Imported from pdr-delta.mp4", draft["notes"]!!.jsonPrimitive.content)
        // NS-53: a trace goes with where it lies; no trace, no anchor.
        if (draft["trace"] != null && draft["trace"] !is JsonNull) assertAnchored(draft) else assertNull(draft["trace_geo"])
    }

    /**
     * Where the trace lies (NS-53): the origin it was projected from, beside it
     * — every fixture clip is recorded at the same synthetic circuit in Virginia.
     */
    private fun assertAnchored(draft: kotlinx.serialization.json.JsonObject) {
        val geo = draft["trace_geo"]?.jsonObject
        assertNotNull("trace_geo is sent beside the trace", geo)
        assertEquals(36.56, geo!!["lat"]!!.jsonPrimitive.content.toDouble(), 0.01)
        assertEquals(-79.197, geo["lon"]!!.jsonPrimitive.content.toDouble(), 0.01)
    }

    @Test
    fun `a clip that yielded nothing is listed by name and cannot be saved`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        val broken = ImportedClip(file = "dashcam.mp4", parsed = null, error = "No PDR, SmartyCam or GoPro telemetry in this video")
        flow.beginImport(TelemetryImporter.finish(listOf(broken)), preferredEventId = 7)
        val state = flow.state.value
        assertEquals("dashcam.mp4", state.items.single().file)
        assertEquals("No PDR, SmartyCam or GoPro telemetry in this video", state.items.single().error)
        assertFalse(state.canSave)
        assertFalse(state.needsLinePick)
    }

    @Test
    fun `a stationary pick is named rather than silently yielding nothing`() {
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        val gopro = clip("gopro.mp4")
        // Park the car: every fix at the same spot has no heading to build a gate across.
        val parked = gopro.parsed!!.let { p -> p.copy(gps = p.gps!!.map { it.copy(lat = p.gps!![0].lat, lon = p.gps!![0].lon) }) }
        flow.beginImport(listOf(gopro.copy(parsed = parked)), preferredEventId = 7)
        flow.pick(10)
        assertEquals(LineReview.Problem.STATIONARY_PICK, flow.state.value.problem)
        assertFalse(flow.state.value.canSave)
    }

    /**
     * The side effect of sharing one flow: a *recorded* session now stores
     * per-lap channels — speed on the distance grid from the phone's own fixes —
     * where it used to post `channels: null`.
     */
    @Test
    fun `a recording reviewed through the same flow posts per-lap channels`() {
        val gps = clip("gopro.mp4").parsed!!.gps!!
        val recording = RecorderCore.createRecording(eventId = "7", startedAtMs = 1_700_000_000_000.0)
        for (p in gps) {
            recording.addFix(
                LocationFix(timeMs = 1_700_000_000_000.0 + p.t * 1000, lat = p.lat, lon = p.lon, speed = p.v, accuracy = 4.0),
            )
        }
        val flow = RecordingFlow(CoroutineScope(Dispatchers.Default), api())
        flow.begin(recording)
        awaitEvents(flow)

        var state = flow.state.value
        assertFalse(state.isImport)
        assertEquals(ParsedTelemetry.Kind.LIVE, state.items.single().parsed?.kind)
        assertEquals(7, state.selectedEventId)
        assertTrue(state.needsLinePick)

        flow.pick(118)
        flow.setNotes("Damp at first")
        state = flow.state.value
        assertEquals(3, state.items.single().laps.size)

        flow.save(context)
        awaitSaved(flow)

        val draft = body(0)
        assertEquals("Damp at first", draft["notes"]!!.jsonPrimitive.content)
        assertTrue(draft["label"]!!.jsonPrimitive.content.startsWith("Recorded "))
        // The recorder's line is anchored too (NS-53).
        assertAnchored(draft)
        val channels = draft["channels"]
        assertNotNull("a recorded session carries channels now", channels)
        assertTrue(channels !is JsonNull)
        val lap = channels!!.jsonObject["laps"]!!.jsonArray[0].jsonObject
        assertTrue(lap["speed"]!!.jsonArray.size > 80)
        assertNull("the phone's GPS has no RPM", lap["rpm"])
    }

    // ---- Heart rate (NS-63) --------------------------------------------------

    private val heartSaved = CopyOnWriteArrayList<Pair<Int, List<HeartRate.Window>>>()
    private fun heartFlow(api: ApiClient) =
        RecordingFlow(CoroutineScope(Dispatchers.Default), api, heart = { id, windows -> heartSaved += id to windows })

    private fun recorded(startedAtMs: Double) = RecorderCore.createRecording(eventId = "7", startedAtMs = startedAtMs).apply {
        for (p in clip("gopro.mp4").parsed!!.gps!!) {
            addFix(LocationFix(timeMs = startedAtMs + p.t * 1000, lat = p.lat, lon = p.lon, speed = p.v, accuracy = 4.0))
        }
    }

    /** Each lap's window is its own two crossings on the phone's clock. */
    private fun assertClock(windows: List<HeartRate.Window>, startedAtMs: Double, laps: List<Int>) {
        assertEquals(laps, windows.map { it.timeMs })
        assertEquals(laps.indices.map { it + 1 }, windows.map { it.lapNum })
        for (w in windows) {
            assertTrue(w.startMs > startedAtMs)
            assertEquals(w.timeMs.toDouble(), w.endMs - w.startMs, 2.0)
        }
    }

    @Test
    fun `a saved recording hands its laps' clock over with the session's id`() {
        val start = 1_700_000_000_000.0
        val flow = heartFlow(api())
        flow.begin(recorded(start))
        awaitEvents(flow)
        flow.pick(118)
        val laps = flow.state.value.items.single().laps.map { it.timeMs }
        flow.save(context)
        awaitSaved(flow)
        val (id, windows) = heartSaved.single()
        assertEquals(501, id)
        assertClock(windows, start, laps)
    }

    @Test
    fun `a recording saved to a new event waits for the form to post it`() {
        val start = 1_700_000_000_000.0
        val flow = heartFlow(api(events = "[]"))
        flow.begin(recorded(start))
        runBlocking { withTimeout(15_000) { while (!flow.state.value.eventsLoaded) delay(5) } }
        flow.pick(118)
        val laps = flow.state.value.items.single().laps.map { it.timeMs }
        flow.stageForNewEvent()
        val drafts = flow.takeStaged()
        assertTrue("nothing to look for before there is a session", heartSaved.isEmpty())

        flow.sessionsPosted(eventId = 9, posted = drafts, sessionIds = listOf(733))
        flow.newEventCreated(context, drafts)
        val (id, windows) = heartSaved.single()
        assertEquals(733, id)
        assertClock(windows, start, laps)
    }

    @Test
    fun `an import has no clock of this phone's to hand over`() {
        val flow = heartFlow(api())
        flow.beginImport(TelemetryImporter.finish(listOf(clip("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)
        flow.save(context)
        awaitSaved(flow)
        assertEquals(1, posted.size)
        assertTrue(heartSaved.all { it.second.isEmpty() })
    }

    // ---- Best-lap video clips (NS-45) ----------------------------------------

    /** What happened, in order: session posts and clip hand-offs on one timeline. */
    private val timeline = CopyOnWriteArrayList<String>()
    private val requested = CopyOnWriteArrayList<ClipRequest>()

    private fun clipApi(): ApiClient {
        var next = 600
        val engine = MockEngine { request ->
            val path = request.url.encodedPath
            val body = when {
                request.method == HttpMethod.Post && path.matches(Regex(".*/events/\\d+/sessions$")) -> {
                    val id = next++
                    timeline += "post $id"
                    posted.add(path to (request.body as TextContent).text)
                    """{"id":$id}"""
                }
                path.endsWith("/events") -> EVENTS
                else -> """{"ok":true}"""
            }
            respond(body, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }
        return ApiClient(engine, baseUrl = "https://example.test")
    }

    private fun clipFlow() = RecordingFlow(CoroutineScope(Dispatchers.Default), clipApi()) { request ->
        timeline += "clip ${request.sessionId}"
        requested += request
    }

    /** A picked video, as the importer hands it over: with its URI and size. */
    private fun video(name: String): ImportedClip {
        val bytes = fixture(name)
        return clip(name).copy(uri = Uri.parse("content://test/$name"), fileBytes = bytes.size.toLong())
    }

    private val pro = Entitlement(tier = Entitlement.Tier.PRO)
    private val room = ClipStorage(usedBytes = 0, quotaBytes = 20L * 1024 * 1024 * 1024, coachCount = 0)

    @Test
    fun `with the switch on, each session is posted first and then its best lap is handed off`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"), video("pdr25-laps.mp4"))), preferredEventId = 7)
        awaitEvents(flow)

        val state = flow.state.value
        assertTrue("on for every review", state.saveClips)
        val offer = state.clipOffer(pro, room)
        assertEquals(LapClips.ClipOffer.ON, offer)

        flow.save(context, clipOffer = offer)
        awaitSaved(flow)

        assertEquals(2, posted.size)
        assertEquals("one clip per included video session", 2, requested.size)
        assertEquals(
            "a session's clip is asked for only after its POST answered",
            listOf("post 600", "clip 600", "post 601", "clip 601"),
            timeline.toList(),
        )
        for ((i, request) in requested.withIndex()) {
            assertEquals(7, request.eventId)
            val item = state.items.single { it.uri == request.source }
            val candidate = LapClips.clipCandidate(item.parsed)!!
            assertEquals("the lap the server will look up by time", candidate.lap.timeMs, request.timeMs)
            assertEquals(LapClips.clipWindow(candidate.lap, item.parsed!!.durationS), request.window)
            assertTrue("$i: its laps include that time", item.laps.any { it.timeMs == request.timeMs })
        }
    }

    @Test
    fun `with the switch off the sessions save and no clip is asked for — and the next review is on again`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)
        flow.setSaveClips(false)
        flow.save(context, clipOffer = flow.state.value.clipOffer(pro, room))
        awaitSaved(flow)
        assertEquals(1, posted.size)
        assertTrue(requested.isEmpty())

        flow.acknowledgeSaved()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = 7)
        assertTrue("never remembered off", flow.state.value.saveClips)
    }

    @Test
    fun `no clip without the row on - free, full, or nothing to cut`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)
        val state = flow.state.value
        assertEquals(LapClips.ClipOffer.LOCKED, state.clipOffer(Entitlement.FREE, room))
        assertEquals(LapClips.ClipOffer.FULL, state.clipOffer(pro, room.copy(usedBytes = room.quotaBytes)))

        flow.save(context, clipOffer = LapClips.ClipOffer.LOCKED)
        awaitSaved(flow)
        assertEquals(1, posted.size)
        assertTrue("a locked row saves the session and cuts nothing", requested.isEmpty())

        // A recording has no video: no row at all.
        val recording = RecorderCore.createRecording(eventId = "7", startedAtMs = 1_700_000_000_000.0)
        flow.begin(recording)
        assertEquals(LapClips.ClipOffer.NONE, flow.state.value.clipOffer(pro, room))
    }

    /**
     * NS-55: an AiM SmartyCam `.MOV` arrives with the logger's own laps, so the
     * review shows no line picker — and, until the cutters learn its PCM sound
     * (a later ticket), no clip row either: `VIDEO_KINDS` doesn't list it.
     */
    @Test
    fun `a SmartyCam mov saves its laps with no line picker and no clip row`() {
        val name = "smartycam-laps.mov"
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (dir != null && !File(dir, "package.json").isFile) dir = dir.parentFile
        val bytes = File(dir ?: error("repository root not found"), "contracts/logic/smartycam/$name").readBytes()
        val picked = TelemetryImporter.parseOne(name) { ByteArraySource(bytes) }
            .copy(uri = Uri.parse("content://test/$name"), fileBytes = bytes.size.toLong())
        assertNull(picked.error)
        assertEquals(ParsedTelemetry.Kind.SMARTYCAM, picked.parsed?.kind)

        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(picked)), preferredEventId = 7)
        awaitEvents(flow)

        val state = flow.state.value
        assertFalse("the laps are the logger's own: no picker", state.needsLinePick)
        assertTrue(state.canSave)
        assertEquals("no clip row, even for Pro with room", LapClips.ClipOffer.NONE, state.clipOffer(pro, room))
        assertEquals("and no Every lap choice", LapClips.ClipOffer.NONE, state.everyLapOffer(pro, room))

        // Even handed an "on" row, nothing is cut: there is no candidate lap.
        flow.save(context, clipOffer = LapClips.ClipOffer.ON)
        awaitSaved(flow)

        assertEquals(1, posted.size)
        assertTrue("no clip is asked for", requested.isEmpty())
        val draft = body(0)
        assertEquals(listOf(47120, 47120, 47120), draft["laps"]!!.jsonArray.map { it.jsonPrimitive.content.toInt() })
        val lap = draft["channels"]!!.jsonObject["laps"]!!.jsonArray[0].jsonObject
        for (channel in listOf("speed", "rpm", "throttle", "gear")) {
            assertTrue("$channel is carried", lap[channel]!!.jsonArray.size > 80)
        }
        val notes = draft["notes"]!!.jsonPrimitive.content
        assertEquals("Imported from $name", notes)
        assertFalse("nothing personal from the camera's XML", notes.contains("Test Driver") || notes.contains("Test Car"))
        assertAnchored(draft)
    }

    @Test
    fun `a clip for a new event waits for the form to post its session`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = null, forNewEvent = true)
        flow.save(context, clipOffer = flow.state.value.clipOffer(pro, room))
        awaitSaved(flow)
        assertTrue("nothing to attach to yet", requested.isEmpty())

        val drafts = flow.takeStaged()
        flow.sessionsPosted(eventId = 12, posted = drafts, sessionIds = listOf(-4))
        assertEquals("handed off with the session's id — a temp id while it is queued", -4, requested.single().sessionId)
        assertEquals(12, requested.single().eventId)
        flow.sessionsPosted(eventId = 12, posted = drafts, sessionIds = listOf(-4))
        assertEquals("once", 1, requested.size)
    }

    // ---- Every-lap clips (NS-50) ----------------------------------------------

    @Test
    fun `every lap hands each windowed lap over with its number, in lap order, after its session`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"), video("pdr25-laps.mp4"))), preferredEventId = 7)
        awaitEvents(flow)

        val fresh = flow.state.value
        assertEquals("best lap in every review", LapClips.ClipScope.BEST, fresh.clipScope)
        assertEquals(LapClips.ClipOffer.ON, fresh.everyLapOffer(pro, room))
        flow.setClipScope(LapClips.ClipScope.EVERY)
        val state = flow.state.value
        val scope = state.effectiveClipScope(pro, room)
        assertEquals(LapClips.ClipScope.EVERY, scope)

        flow.save(context, clipOffer = state.clipOffer(pro, room), clipScope = scope)
        awaitSaved(flow)

        val want = state.items.filter { it.include && it.hasLaps }.flatMap { item ->
            LapClips.clipCandidates(item.parsed, LapClips.ClipScope.EVERY).map { item.uri to it }
        }
        assertTrue("more than one clip per session", want.size > posted.size)
        assertEquals(state.clipCount(LapClips.ClipScope.EVERY), requested.size)
        assertEquals(want.map { (uri, c) -> Triple(uri, c.lapNum, c.lap.timeMs) }, requested.map { Triple(it.source, it.lapNum, it.timeMs) })
        // Each session's clips follow its own POST.
        assertEquals("post 600", timeline.first())
        val second = timeline.indexOf("post 601")
        assertTrue(timeline.subList(1, second).all { it == "clip 600" })
        assertTrue(timeline.subList(second + 1, timeline.size).all { it == "clip 601" })
    }

    @Test
    fun `best lap sends its lap number too`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)
        val state = flow.state.value
        flow.save(context, clipOffer = state.clipOffer(pro, room), clipScope = state.effectiveClipScope(pro, room))
        awaitSaved(flow)
        val candidate = LapClips.clipCandidate(state.items.single().parsed)!!
        assertEquals(candidate.lapNum, requested.single().lapNum)
    }

    @Test
    fun `every lap falls back to best lap when it would go over, and is never offered locked`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = 7)
        awaitEvents(flow)
        flow.setClipScope(LapClips.ClipScope.EVERY)
        val state = flow.state.value
        val best = state.clipBytes(LapClips.ClipScope.BEST)
        val every = state.clipBytes(LapClips.ClipScope.EVERY)
        assertTrue(every > best)
        // Room for the best lap and not for every lap.
        val tight = room.copy(usedBytes = room.quotaBytes - best)
        assertEquals(LapClips.ClipOffer.ON, state.clipOffer(pro, tight))
        assertEquals(LapClips.ClipOffer.FULL, state.everyLapOffer(pro, tight))
        assertEquals(LapClips.ClipScope.BEST, state.effectiveClipScope(pro, tight))
        // Free: NS-45's locked row, no choice.
        assertEquals(LapClips.ClipOffer.NONE, state.everyLapOffer(Entitlement.FREE, room))
        assertEquals(LapClips.ClipScope.BEST, state.effectiveClipScope(Entitlement.FREE, room))
    }

    @Test
    fun `every lap for a new event waits for the form, then hands every lap over`() {
        val flow = clipFlow()
        flow.beginImport(TelemetryImporter.finish(listOf(video("pdr-delta.mp4"))), preferredEventId = null, forNewEvent = true)
        flow.setClipScope(LapClips.ClipScope.EVERY)
        val state = flow.state.value
        flow.save(context, clipOffer = state.clipOffer(pro, room), clipScope = state.effectiveClipScope(pro, room))
        awaitSaved(flow)
        assertTrue(requested.isEmpty())

        val drafts = flow.takeStaged()
        flow.sessionsPosted(eventId = 12, posted = drafts, sessionIds = listOf(-4))
        val want = LapClips.clipCandidates(state.items.single().parsed, LapClips.ClipScope.EVERY).map { it.lapNum }
        assertTrue(want.size > 1)
        assertEquals(want, requested.map { it.lapNum })
        assertTrue(requested.all { it.sessionId == -4 && it.eventId == 12 })
        flow.sessionsPosted(eventId = 12, posted = drafts, sessionIds = listOf(-4))
        assertEquals("once", want.size, requested.size)
    }

    private companion object {
        const val EVENTS = """
            [{"id":7,"track_id":1,"track_name":"Summit Point (Shenandoah)",
              "start_date":"2026-06-20","days":1,"lap_count":0,"session_count":0,
              "hours":2,"updated_at":1}]
        """
    }
}
