package app.trackevolution.heartrate

import app.trackevolution.core.HeartRate
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.heartrate.HeartRatePending
import app.trackevolution.core.heartrate.HeartRatePendingFile
import app.trackevolution.core.heartrate.HeartRateReadout
import app.trackevolution.core.model.Entitlement
import app.trackevolution.core.model.User
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The app's half of heart rate (NS-63): whose switch and whose permission decide,
 * and what each of Settings' buttons does to the server and to what waits here.
 * The rules of the looking are `:core`'s (`HeartRateSyncTest`). Every reading is
 * made up.
 */
@RunWith(RobolectricTestRunner::class)
class HeartRateControllerTest {

    @get:Rule
    val folder = TemporaryFolder()

    private val requests = CopyOnWriteArrayList<String>()
    private var status = HttpStatusCode.OK

    /** A phone whose health store has a reading every five seconds, once allowed. */
    private class Phone(var store: HealthStore = HealthStore.READY, var allowed: Boolean = true) : HealthReading {
        var asked = 0
        var reads = 0
        override fun store() = store
        override suspend fun isAllowed(): Boolean {
            asked++
            return allowed
        }

        override suspend fun heartRate(startMs: Double, endMs: Double): HeartRateReadout {
            reads++
            val samples = generateSequence(startMs) { it + 5000 }.takeWhile { it < endMs }
                .map { HeartRate.Sample(it, it, 150.0, "app watch") }
            return HeartRateReadout(samples.toList(), mapOf("app watch" to "Fitbit"))
        }
    }

    private fun controller(phone: HealthReading): HeartRateController {
        val engine = MockEngine { request ->
            val path = request.url.encodedPath.removePrefix("/api")
            requests += "${request.method.value} $path ${String(request.body.toByteArray())}".trim()
            val body = if (status == HttpStatusCode.OK) """{"ok":true,"laps":1}""" else """{"error":"no"}"""
            respond(body, status, headersOf(HttpHeaders.ContentType, "application/json"))
        }
        return HeartRateController(
            api = ApiClient(engine, baseUrl = "https://example.test"),
            health = phone,
            file = HeartRatePendingFile(File(folder.root, "heart-rate")),
            // One thread, as the main one is in the app.
            scope = CoroutineScope(SupervisorJob() + Dispatchers.Default.limitedParallelism(1)),
        )
    }

    private fun user(on: Boolean) = User(id = 1, email = "driver@example.test", heartRate = on)
    private val pro = Entitlement(Entitlement.Tier.PRO)
    private val windows = listOf(HeartRate.Window(1, 60_000, System.currentTimeMillis() - 90_000.0, System.currentTimeMillis() - 30_000.0))

    private fun HeartRateController.wait(until: (HeartRateState) -> Boolean): HeartRateState =
        runBlocking { withTimeout(10_000) { state.first(until) } }

    @Test
    fun `with the switch off the store is never asked and nothing is kept`() {
        val phone = Phone()
        val heart = controller(phone)
        heart.accountIs(user(on = false), pro)
        heart.wait { it.store == HealthStore.READY }
        heart.sessionSaved(7, windows)
        runBlocking { heart.refreshPhone() }
        assertEquals(0, phone.asked)
        assertEquals(0, phone.reads)
        assertTrue(heart.state.value.pending.isEmpty())
        assertFalse(File(folder.root, "heart-rate").exists())
        assertTrue(requests.isEmpty())
        assertFalse(heart.state.value.shows)
    }

    @Test
    fun `a saved session is matched and sent, and an open page is told`() {
        val heart = controller(Phone())
        heart.accountIs(user(on = true), pro)
        heart.wait { it.allowed == true }
        heart.sessionSaved(7, windows)
        val state = heart.wait { it.revision == 1 }
        val sent = requests.single { it.startsWith("PUT /sessions/7/heart-rate") }
        assertTrue(sent, sent.contains("\"source\":\"Fitbit\"") && sent.contains("\"lap_num\":1"))
        assertEquals(listOf(7), state.pending.map { it.sessionId })
        assertTrue(state.shows)
        assertNull(state.note(7))
    }

    @Test
    fun `a phone that isn't allowed keeps nothing, and a refusal is seen`() {
        val phone = Phone(allowed = false)
        val heart = controller(phone)
        heart.accountIs(user(on = true), pro)
        heart.wait { it.allowed == false }
        heart.sessionSaved(7, windows)
        runBlocking { heart.refreshPhone() }
        assertEquals(0, phone.reads)
        assertTrue(heart.state.value.pending.isEmpty())
    }

    @Test
    fun `an account that hasn't loaded throws nothing away`() {
        val file = HeartRatePendingFile(File(folder.root, "heart-rate"))
        file.save(listOf(HeartRatePending(7, System.currentTimeMillis().toDouble(), windows)))
        val phone = Phone()
        val heart = controller(phone)
        heart.accountIs(null, null)
        runBlocking { heart.refreshPhone() }
        assertEquals(0, phone.reads)
        assertEquals(1, file.load().size)
    }

    @Test
    fun `turning it off tells the server and forgets what waits`() {
        val phone = Phone(store = HealthStore.READY)
        val heart = controller(phone)
        heart.accountIs(user(on = true), pro)
        heart.wait { it.allowed == true }
        heart.sessionSaved(7, windows)
        heart.wait { it.revision == 1 }
        runBlocking { heart.turnOff() }
        val body = requests.single { it.startsWith("PUT /me/heart-rate") }
        assertTrue(body, body.contains("false"))
        assertEquals(false, heart.state.value.on)
        assertTrue(heart.state.value.pending.isEmpty())
        assertTrue(HeartRatePendingFile(File(folder.root, "heart-rate")).load().isEmpty())
    }

    @Test
    fun `a switch the server refused stays as it was`() {
        val heart = controller(Phone())
        heart.accountIs(user(on = false), pro)
        status = HttpStatusCode.InternalServerError
        try {
            runBlocking { heart.turnOn() }
            fail("the refusal should reach the caller")
        } catch (e: ApiException) {
            assertEquals("no", heartRateFailure(e))
        }
        assertEquals(false, heart.state.value.on)
    }

    @Test
    fun `without Pro nothing shows, and the reading is still added`() {
        val heart = controller(Phone())
        heart.accountIs(user(on = true), Entitlement.FREE)
        heart.wait { it.allowed == true }
        heart.sessionSaved(7, windows)
        assertFalse(heart.wait { it.revision == 1 }.shows)
    }

    // ---- what a page says --------------------------------------------------

    @Test
    fun `an empty answer says to wait, and then what to check`() {
        val saved = 1_750_000_000_000.0
        assertTrue(HeartRateState.emptyNote(saved, saved + 60_000).startsWith("No heart rate yet."))
        assertTrue(HeartRateState.emptyNote(saved, saved + HeartRate.LOOK_EVERY_MS).contains("Health Connect"))
    }

    @Test
    fun `the setting is absent with no health store, unless there is a switch to turn off`() {
        assertTrue(showsHeartRateSettings(HeartRateState(on = false, store = HealthStore.READY)))
        assertTrue(showsHeartRateSettings(HeartRateState(on = false, store = HealthStore.NEEDS_INSTALL)))
        assertFalse(showsHeartRateSettings(HeartRateState(on = false, store = HealthStore.NONE)))
        assertTrue(showsHeartRateSettings(HeartRateState(on = true, store = HealthStore.NONE)))
        assertFalse(showsHeartRateSettings(HeartRateState(on = null, store = HealthStore.READY)))
    }

    @Test
    fun `a lost connection is said in words a driver can act on`() {
        assertEquals(
            "Changing heart rate needs a connection. Nothing has changed.",
            heartRateFailure(ApiException.Transport("reset")),
        )
    }
}
