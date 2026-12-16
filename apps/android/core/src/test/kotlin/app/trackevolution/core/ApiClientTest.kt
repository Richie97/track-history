package app.trackevolution.core

import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.api.StaticToken
import app.trackevolution.core.model.EventDraft
import app.trackevolution.core.model.EventPatch
import app.trackevolution.core.model.GarageVehicle
import app.trackevolution.core.model.Patch
import app.trackevolution.core.model.SessionPatch
import app.trackevolution.core.model.AxleValues
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.core.model.SessionDraft
import app.trackevolution.core.model.TrackPatch
import app.trackevolution.core.model.TracePoint
import app.trackevolution.core.api.NoToken
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.content.TextContent
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import java.io.IOException

/**
 * The client's own behavior — headers, URLs, request bodies and error mapping.
 * What it decodes is [GoldenContractTest]'s job; these fixtures are only as real
 * as they need to be to exercise the plumbing.
 */
class ApiClientTest {

    private val recorded = mutableListOf<HttpRequestData>()

    private fun client(
        token: String? = "tok",
        baseUrl: String = "https://example.test",
        handler: MockRequestHandleScope.(HttpRequestData) -> HttpResponseData,
    ): ApiClient {
        val engine = MockEngine { request ->
            recorded += request
            handler(request)
        }
        return ApiClient(
            engine,
            baseUrl = baseUrl,
            tokens = token?.let { StaticToken(it) } ?: NoToken,
        )
    }

    private fun bodyOf(request: HttpRequestData): JsonObject =
        Json.parseToJsonElement((request.body as TextContent).text).jsonObject

    /**
     * A field the server added after this build shipped is ignored, not fatal:
     * #192's `odometer` on `/garage` took down every screen that read it on the
     * builds already installed. The strict check is [GoldenContractTest]'s.
     */
    @Test
    fun `a field added after this build shipped does not break a decode`() = runTest {
        val body = Goldens.bodyText("garage")
            .replace("\"parts_cost_cents\":", "\"added_later\":{\"km\":1},\"parts_cost_cents\":")
        assertTrue(body.contains("added_later"), "the fixture moved; re-anchor the injected key")
        val api = client { respondJson(body) }
        val garage = api.garage()
        assertEquals(Goldens.decode("garage", ListSerializer(GarageVehicle.serializer())), garage)
    }

    @Test
    fun `sends the bearer token on api requests`() = runTest {
        val api = client { respondJson(Goldens.bodyText("me")) }
        api.me()
        assertEquals("Bearer tok", recorded.single().headers[HttpHeaders.Authorization])
        assertEquals("https://example.test/api/me", recorded.single().url.toString())
    }

    @Test
    fun `never sends the token to the public share endpoint`() = runTest {
        val api = client { respondJson(Goldens.bodyText("share-public")) }
        api.sharedLogbook("eric")
        assertNull(recorded.single().headers[HttpHeaders.Authorization])
        assertEquals("https://example.test/api/share/eric", recorded.single().url.toString())
    }

    @Test
    fun `trims a trailing slash off the base URL`() = runTest {
        val api = client(baseUrl = "http://10.0.2.2:8787/") { respondJson(Goldens.bodyText("me")) }
        api.me()
        assertEquals("http://10.0.2.2:8787/api/me", recorded.single().url.toString())
    }

    @Test
    fun `points at another server at runtime`() = runTest {
        val api = client { respondJson(Goldens.bodyText("me")) }
        api.serverUrl = "http://192.168.1.5:8787/"
        api.me()
        assertEquals("http://192.168.1.5:8787/api/me", recorded.single().url.toString())
    }

    @Test
    fun `filters events by track`() = runTest {
        val api = client { respondJson("[]") }
        api.events(trackId = 7)
        assertEquals("https://example.test/api/events?track_id=7", recorded.single().url.toString())
    }

    @Test
    fun `fetches a season's Wrapped, and a year with no track days is a 404`() = runTest {
        val api = client { request ->
            if (request.url.encodedPath.endsWith("/2026")) respondJson(Goldens.bodyText("wrapped"))
            else respondJson("""{"error":"no events in 1999"}""", HttpStatusCode.NotFound)
        }
        val season = api.wrapped(2026)
        assertEquals("https://example.test/api/wrapped/2026", recorded.single().url.toString())
        assertEquals(2026, season.year)
        val empty = assertThrows<ApiException> { api.wrapped(1999) }
        assertEquals(404, empty.status)
        assertEquals("no events in 1999", empty.message)
    }

    @Test
    fun `sends the season's link-preview image as a JPEG, past the offline layer`() = runTest {
        val api = client { request ->
            if (request.url.encodedPath.endsWith("/2026/image")) respondJson("""{"ok":true}""")
            else respondJson("""{"error":"no events in 1999"}""", HttpStatusCode.NotFound)
        }
        val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 1, 2, 3)
        api.putWrappedImage(2026, jpeg)
        val sent = recorded.single()
        assertEquals("PUT", sent.method.value)
        assertEquals("https://example.test/api/wrapped/2026/image", sent.url.toString())
        assertEquals("image/jpeg", sent.body.contentType.toString())
        assertEquals("Bearer tok", sent.headers["Authorization"])
        assertTrue(jpeg.contentEquals((sent.body as io.ktor.http.content.ByteArrayContent).bytes()))
        assertEquals(404, assertThrows<ApiException> { api.putWrappedImage(1999, jpeg) }.status)
    }

    // ---- Error mapping ----------------------------------------------------

    @Test
    fun `maps 401 to Unauthorized, keeping the server's message`() = runTest {
        val api = client { respondJson("""{"error":"unauthorized"}""", HttpStatusCode.Unauthorized) }
        val error = assertThrows<ApiException> { api.me() }
        assertTrue(error.isUnauthorized)
        assertEquals(401, error.status)
        assertEquals("unauthorized", error.message)
    }

    @Test
    fun `surfaces the server's message on any other failure`() = runTest {
        val api = client {
            respondJson("""{"error":"start_date required"}""", HttpStatusCode.BadRequest)
        }
        val error = assertThrows<ApiException> { api.createEvent(EventDraft(startDate = "")) }
        assertFalse(error.isUnauthorized)
        assertEquals(400, error.status)
        assertEquals("start_date required", error.message)
    }

    @Test
    fun `falls back when the failure body is not the expected shape`() = runTest {
        val api = client { respondJson("<html>502</html>", HttpStatusCode.BadGateway) }
        val error = assertThrows<ApiException> { api.me() }
        assertEquals("Request failed (502)", error.message)
    }

    @Test
    fun `a dead network is a transport failure, not a server error`() = runTest {
        val api = client { throw IOException("Unable to resolve host") }
        val error = assertThrows<ApiException> { api.me() }
        assertTrue(error is ApiException.Transport)
        assertNull(error.status)
        assertEquals("Unable to resolve host", error.message)
    }

    /**
     * A closed client fails every request with a `CancellationException`
     * ("Parent job is Completed"). Mapped to [ApiException.Transport] it read
     * as an offline device: reads fell back to the cache and a garage write
     * showed the message as its error, which is how the activity closing the
     * process-wide client on a rotation surfaced.
     */
    @Test
    fun `a cancellation is not reported as a transport failure`() = runTest {
        val api = client { throw kotlinx.coroutines.CancellationException("Parent job is Completed") }
        val error = assertThrows<Exception> { api.me() }
        assertFalse(error is ApiException)
        assertTrue(error is kotlinx.coroutines.CancellationException)
    }

    @Test
    fun `a body that does not match its model is a decoding failure`() = runTest {
        val api = client { respondJson("""{"user":{"id":"one"}}""") }
        val error = assertThrows<ApiException> { api.me() }
        assertTrue(error is ApiException.Decoding)
    }

    // ---- Request bodies ---------------------------------------------------

    @Test
    fun `a draft omits the fields the user left blank`() = runTest {
        val api = client { respondJson("""{"id":12}""", HttpStatusCode.Created) }
        val id = api.createEvent(EventDraft(startDate = "2026-05-01", trackName = "Road Atlanta"))
        assertEquals(12, id)

        val body = bodyOf(recorded.single())
        assertEquals(
            setOf("start_date", "track_name"),
            body.keys,
            "a create request must not send nulls for every untouched column",
        )
    }

    @Test
    fun `a patch distinguishes leave-alone from clear-it`() = runTest {
        val api = client { respondJson("""{"ok":true}""") }
        api.updateEvent(
            3,
            EventPatch(
                club = Patch.Set("Chin"),
                // Explicitly cleared — the server must see a null, not silence.
                notes = Patch.Set(null),
                // Untouched: the key must not appear at all.
                car = Patch.Unchanged,
            ),
        )

        val body = bodyOf(recorded.single())
        assertEquals(setOf("club", "notes"), body.keys)
        assertEquals(JsonPrimitive("Chin"), body["club"])
        assertEquals(JsonNull, body["notes"])
    }

    /** NS-40: a day's prefill is a query, and a sheet is written whole with no nulls. */
    @Test
    fun `setup sheets read the prefill by day and write the sheet without nulls`() = runTest {
        val api = client { request ->
            if (request.method.value == "GET") respondJson("""{"data":{"fuel":10,"tires_f_id":3}}""")
            else respondJson("""{"ok":true}""")
        }
        val prefill = api.setupPrefill(3, 2)
        assertEquals(10.0, prefill?.fuel)
        assertEquals(3, prefill?.tiresFId)
        assertEquals("/api/events/3/setups/prefill", recorded[0].url.encodedPath)
        assertEquals("2", recorded[0].url.parameters["day"])

        api.putSetup(3, 2, SetupSheet(fuel = 12.5, tiresRId = 4))
        val body = bodyOf(recorded[1])
        assertEquals(setOf("fuel", "tires_r_id"), body.keys)
        assertEquals("PUT", recorded[1].method.value)
        assertEquals("/api/events/3/setups/2", recorded[1].url.encodedPath)

        api.deleteSetup(3, 2)
        assertEquals("DELETE", recorded[2].method.value)
    }

    /** NS-61: the car's own setup is prefilled, upserted by date (with its note) and deleted. */
    @Test
    fun `the car's setup is prefilled, put by date and deleted`() = runTest {
        val api = client { request ->
            if (request.method.value == "GET") respondJson("""{"data":{"camber":{"f":-3.5,"r":-2.1}}}""")
            else respondJson("""{"ok":true}""")
        }
        val prefill = api.vehicleSetupPrefill(3)
        assertEquals(-3.5, prefill?.camber?.f)
        assertEquals("/api/vehicles/3/setups/prefill", recorded[0].url.encodedPath)

        api.putVehicleSetup(3, "2026-04-12", SetupSheet(camber = AxleValues(f = -3.2)), "Alignment")
        val body = bodyOf(recorded[1])
        assertEquals("PUT", recorded[1].method.value)
        assertEquals("/api/vehicles/3/setups/2026-04-12", recorded[1].url.encodedPath)
        assertEquals(JsonPrimitive("Alignment"), body["note"])
        assertEquals(setOf("camber"), (body["data"] as JsonObject).keys)

        api.deleteVehicleSetup(3, "2026-04-12")
        assertEquals("DELETE", recorded[2].method.value)
        assertEquals("/api/vehicles/3/setups/2026-04-12", recorded[2].url.encodedPath)
    }

    /** NS-40: the server writes only the keys present, so the patch must say which. */
    @Test
    fun `a session patch sends only what changed, and a clear as a null`() = runTest {
        val api = client { respondJson("""{"ok":true}""") }
        api.updateSession(7, SessionPatch(notes = Patch.Set("Brake later into T5")))
        api.updateSession(7, SessionPatch(label = Patch.Set(null), notes = Patch.Set(null)))

        val notesOnly = bodyOf(recorded[0])
        assertEquals(setOf("notes"), notesOnly.keys)
        assertEquals(JsonPrimitive("Brake later into T5"), notesOnly["notes"])
        val cleared = bodyOf(recorded[1])
        assertEquals(setOf("label", "notes"), cleared.keys)
        assertEquals(JsonNull, cleared["label"])
        assertEquals(JsonNull, cleared["notes"])
    }

    @Test
    fun `a track patch omits the name rather than nulling it`() = runTest {
        val api = client { respondJson("""{"ok":true}""") }
        api.updateTrack(4, TrackPatch(goalMs = Patch.Set(121_000)))
        assertEquals(setOf("goal_ms"), bodyOf(recorded.single()).keys)

        recorded.clear()
        api.updateTrack(4, TrackPatch(name = "Road Atlanta", notes = Patch.Set(null)))
        val body = bodyOf(recorded.single())
        assertEquals(setOf("name", "notes"), body.keys)
        assertEquals(JsonNull, body["notes"])
    }

    @Test
    fun `a recorded session posts its laps and trace together`() = runTest {
        val api = client { respondJson("""{"id":9}""", HttpStatusCode.Created) }
        api.createSession(
            eventId = 2,
            SessionDraft(
                label = "Session 1",
                laps = listOf(121_240, 120_980),
                trace = listOf(TracePoint(1.0, 2.0, 30.5)),
            ),
        )
        val body = bodyOf(recorded.single())
        assertEquals(setOf("label", "laps", "trace"), body.keys)
        // The trace is a bare array per point, exactly as `sanitizeTrace` stores it.
        assertEquals("[[1.0,2.0,30.5]]", body["trace"].toString())
        assertEquals("https://example.test/api/events/2/sessions", recorded.single().url.toString())
    }

    @Test
    fun `clearing the checklist template sends an explicit null`() = runTest {
        val api = client { respondJson("""{"ok":true}""") }
        api.updateChecklistTemplate(emptyList())
        assertEquals(JsonNull, bodyOf(recorded.single())["checklist_template"])
    }
}

/** JSON responses, with the content type a real server would set. */
private fun MockRequestHandleScope.respondJson(
    body: String,
    status: HttpStatusCode = HttpStatusCode.OK,
): HttpResponseData = respond(body, status, headersOf(HttpHeaders.ContentType, "application/json"))
