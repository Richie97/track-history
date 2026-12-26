package app.trackevolution.navigation

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import app.trackevolution.auth.ChecklistTemplateStore
import app.trackevolution.auth.UnitsStore
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.StaticToken
import app.trackevolution.core.model.Entitlement
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.offline.InMemoryOfflinePersistence
import app.trackevolution.core.offline.OfflineStore
import app.trackevolution.recording.RecorderState
import app.trackevolution.ui.ProvideLayoutMetrics
import app.trackevolution.ui.theme.ThemeChoice
import app.trackevolution.ui.theme.TrackTheme
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The sample logbook (NS-64), composed as the app composes it: the real graph
 * over a mock server that answers `/api/sample/…` with the repo's own files.
 *
 * What a student's logbook has and this must not is pinned here: no comments,
 * no map, no write, and no purge on a 404 — and that its pages lead to each
 * other rather than out into the viewer's own logbook.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class SampleLogbookNavTest {

    @get:Rule
    val compose = createComposeRule()

    private val sent = CopyOnWriteArrayList<HttpRequestData>()
    private val store = OfflineStore(InMemoryOfflinePersistence())
    private lateinit var nav: NavHostController

    private object NoTemplate : ChecklistTemplateStore {
        override val items: List<String> = emptyList()
        override suspend fun set(items: List<String>) = Unit
    }

    private object NoUnits : UnitsStore {
        override val units: UnitSystem = UnitSystem.IMPERIAL
        override suspend fun set(units: UnitSystem) = Unit
    }

    @Test
    fun `the front page opens its three places to start, inside the sample`() {
        show(Route.Sample)
        await("sampleStartCompare")
        compose.onNodeWithText("Start here").assertIsDisplayed()
        compose.onNodeWithTag("sampleStartCompare").performClick()
        await("channelTabs")
        // The one line about Pro, for a viewer without it — and nothing to buy.
        await("sampleProNote")
        assertTrue(compose.onAllNodesWithTag("channelProCard").fetchSemanticsNodes().isEmpty())
        compose.onNodeWithTag("sampleBanner").assertIsDisplayed()
        assertTrue(sent.any { it.url.encodedPath.startsWith("/api/sample/events/") })
    }

    @Test
    fun `an event in it offers no write, no comment and no map`() {
        show(Route.Event(10, sample = true), viewer = PRO)
        await("sampleBanner")
        awaitText("Sample Raceway")
        for (text in listOf("Edit event", "Delete event", "Add a session", "Prep checklist", "Debrief this session")) {
            assertTrue(text, compose.onAllNodesWithText(text).fetchSemanticsNodes().isEmpty())
        }
        assertTrue(compose.onAllNodesWithTag("eventImportVideo").fetchSemanticsNodes().isEmpty())
        assertTrue(compose.onAllNodesWithTag("sampleProNote").fetchSemanticsNodes().isEmpty())
        assertTrue(sent.none { "comments" in it.url.encodedPath && "events/10" in it.url.encodedPath })
        assertTrue(sent.none { it.method.value != "GET" })
    }

    @Test
    fun `an address it hasn't got is not found, and purges nothing`() {
        runBlocking { store.cachePut("/students/7/events", "[]") }
        show(Route.Event(999, sample = true))
        awaitText("Try again", "Not found")
        assertTrue(compose.onAllNodesWithTag("studentGone").fetchSemanticsNodes().isEmpty())
        assertEquals("[]", runBlocking { store.cachedGet("/students/7/events") })
    }

    @Test
    fun `leaving it with nothing logged lands on a first event`() {
        show(Route.Sample)
        await("sampleExit")
        compose.onNodeWithTag("sampleExit").performClick()
        compose.waitForIdle()
        assertTrue(nav.currentDestination!!.hasRoute(Route.EventForm::class))
        compose.runOnIdle { nav.popBackStack() }
        compose.waitForIdle()
        assertTrue(nav.currentDestination!!.hasRoute(Route.Dashboard::class))
    }

    @Test
    fun `leaving it with a logbook goes back to it, however deep`() {
        show(Route.Sample, hasEvents = true)
        await("sampleStartTrack")
        compose.onNodeWithTag("sampleStartTrack").performClick()
        await("sampleExit")
        compose.runOnIdle { nav.navigate(Route.Event(10, sample = true)) }
        awaitText("Back to your logbook")
        compose.onNodeWithTag("sampleExit").performClick()
        compose.waitForIdle()
        assertTrue(nav.currentDestination!!.hasRoute(Route.Dashboard::class))
    }

    @Test
    fun `its car opens from the front page and reads no garage`() {
        show(Route.Sample)
        await("sampleHome")
        compose.onNodeWithTag("sampleHome").performScrollToNode(hasTestTag("sampleCar-1"))
        compose.onNodeWithTag("sampleCar-1").performClick()
        await("studentCarSpecs")
        assertTrue(sent.none { it.url.encodedPath == "/api/sample/garage" })
    }

    private fun await(tag: String) = until { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

    private fun awaitText(vararg any: String) =
        until { any.any { compose.onAllNodesWithText(it).fetchSemanticsNodes().isNotEmpty() } }

    /** Loads resume on the main looper — `CoachingNavTest.await`'s note. */
    private fun until(done: () -> Boolean) {
        repeat(400) {
            if (done()) return
            Thread.sleep(25)
            compose.waitForIdle()
        }
        throw AssertionError("never appeared")
    }

    private fun show(start: Route, viewer: Entitlement = Entitlement.FREE, hasEvents: Boolean = false) {
        val engine = MockEngine { request ->
            sent += request
            val path = request.url.encodedPath
            val sample = File(
                repoRoot,
                "public/sample/" + path.removePrefix("/api/sample/")
                    .replace("me/profile", "profile").replace("events/", "event-") + ".json",
            )
            when {
                path.startsWith("/api/sample/") && sample.isFile -> respond(sample.readText(), HttpStatusCode.OK, JSON)
                path == "/api/events" -> respond(if (hasEvents) EVENTS else "[]", HttpStatusCode.OK, JSON)
                path == "/api/tracks" || path == "/api/vehicles" -> respond("[]", HttpStatusCode.OK, JSON)
                path == "/api/me" -> respond(ME, HttpStatusCode.OK, JSON)
                path == "/api/garage" -> respond("""{"error":"pro required"}""", HttpStatusCode.PaymentRequired, JSON)
                else -> respond("""{"error":"not found"}""", HttpStatusCode.NotFound, JSON)
            }
        }
        val api = ApiClient(engine, baseUrl = "https://example.test", tokens = StaticToken("tok"), offline = store)
        compose.setContent {
            ProvideLayoutMetrics {
                TrackTheme {
                    nav = rememberNavController()
                    AppNavHost(
                        nav = nav,
                        api = api,
                        auth = NoTemplate,
                        unitsStore = NoUnits,
                        checklistTemplate = emptyList(),
                        hasCustomChecklistTemplate = false,
                        themeChoice = ThemeChoice.System,
                        onThemeChange = {},
                        serverUrl = "https://example.test",
                        recorderState = RecorderState(),
                        recorderIdle = true,
                        onStartRecording = {},
                        onStopRecording = {},
                        onSignOut = {},
                        entitlement = viewer,
                    )
                }
            }
        }
        compose.runOnIdle { nav.navigate(start) }
    }

    private companion object {
        val JSON = headersOf(HttpHeaders.ContentType, "application/json")
        val PRO = Entitlement(tier = Entitlement.Tier.PRO)

        val repoRoot: File = run {
            var candidate: File? = File(System.getProperty("user.dir")).absoluteFile
            while (candidate != null) {
                if (File(candidate, "package.json").isFile) return@run candidate
                candidate = candidate.parentFile
            }
            error("repository root not found above ${System.getProperty("user.dir")}")
        }

        const val ME = """
            {"user":{"id":1,"email":"n@example.test","name":"New driver","share_slug":null},
             "totals":{"events":0,"track_days":0}}
        """

        const val EVENTS = """
            [{"id":5,"track_id":100,"track_name":"VIR","start_date":"2026-04-11","days":1,
              "vehicle_id":null,"updated_at":1,"lap_count":2,"session_count":1,"best_ms":120400,"hours":1}]
        """
    }
}
