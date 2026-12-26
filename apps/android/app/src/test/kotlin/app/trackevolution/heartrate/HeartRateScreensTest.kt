package app.trackevolution.heartrate

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.EventHeartRate
import app.trackevolution.core.model.HeartRateSettings
import app.trackevolution.core.model.HeartReading
import app.trackevolution.core.model.Lap
import app.trackevolution.core.model.Session
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.screens.LapRow
import app.trackevolution.screens.statItems
import app.trackevolution.ui.theme.TrackTheme
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Settings' card, the page that turns heart rate on, and what a session says of it (NS-63). */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class HeartRateScreensTest {

    @get:Rule
    val compose = createComposeRule()

    private class Fake(state: HeartRateState, private val last: HeartRateSettings.Last? = null) :
        HeartRateControl by HeartRateControl.NONE {
        override val state = MutableStateFlow(state)
        val calls = mutableListOf<String>()
        var refuse: ApiException? = null

        override suspend fun turnOff() {
            calls += "off"
            refuse?.let { throw it }
            state.value = state.value.copy(on = false)
        }

        override suspend fun deleteAll() {
            calls += "delete"
        }

        override suspend fun settings() = HeartRateSettings(on = true, last = last)
    }

    private fun show(fake: Fake, content: @Composable () -> Unit) = compose.setContent {
        TrackTheme { CompositionLocalProvider(LocalHeartRate provides fake) { content() } }
    }

    private val on = HeartRateState(on = true, pro = true, store = HealthStore.READY, allowed = true)
    private val last = HeartRateSettings.Last(1, 2, null, "Summit Point", "2026-06-20", "Oura")

    @Test
    fun `off, the card is one door`() {
        show(Fake(on.copy(on = false, allowed = null))) { HeartRateSettingsCard {} }
        compose.onNodeWithTag("heartRateSetUp").assertIsDisplayed()
        compose.onNodeWithTag("heartRateOff").assertDoesNotExist()
    }

    @Test
    fun `without Health Connect it offers to get it`() {
        show(Fake(on.copy(on = false, allowed = null, store = HealthStore.NEEDS_INSTALL))) { HeartRateSettingsCard {} }
        compose.onNodeWithTag("heartRateInstall").assertIsDisplayed()
        compose.onNodeWithTag("heartRateSetUp").assertDoesNotExist()
    }

    @Test
    fun `turning it off asks first, and says that it deletes`() {
        val fake = Fake(on, last)
        show(fake) { HeartRateSettingsCard {} }
        compose.onNodeWithText("from Oura.", substring = true).assertExists()
        compose.onNodeWithTag("heartRateOff").performClick()
        assertTrue(fake.calls.isEmpty())
        compose.onNodeWithText("deletes every heart rate reading", substring = true).assertExists()
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithTag("heartRateDelete").performClick()
        compose.onNodeWithText("Delete").performClick()
        compose.waitForIdle()
        assertEquals(listOf("delete"), fake.calls)
    }

    @Test
    fun `a failure is said and the switch stays`() {
        val fake = Fake(on, last).apply { refuse = ApiException.Transport("reset") }
        show(fake) { HeartRateSettingsCard {} }
        compose.onNodeWithTag("heartRateOff").performClick()
        // The dialog's button, not the card's that opened it.
        compose.onNode(hasText("Turn off and delete") and !hasTestTag("heartRateOff")).performClick()
        compose.waitForIdle()
        assertEquals(listOf("off"), fake.calls)
        compose.onNodeWithText("needs a connection", substring = true).assertExists()
        compose.onNodeWithTag("heartRateOn").assertExists()
    }

    @Test
    fun `a phone that isn't allowed yet says so`() {
        show(Fake(on.copy(allowed = false))) { HeartRateSettingsCard {} }
        compose.onNodeWithTag("heartRateAllow").assertIsDisplayed()
    }

    @Test
    fun `the page says what is read, where it goes and who sees it before the button`() {
        var turnedOn = 0
        show(Fake(on.copy(on = false))) {
            HeartRatePageBody(pro = false, working = false, error = null, onTurnOn = { turnedOn++ }, onOpenPrivacy = {}, onDismiss = {})
        }
        compose.onNodeWithText("Privacy policy").assertExists()
        compose.onNodeWithText("It shows on your laps while you have Pro.").assertExists()
        assertEquals(0, turnedOn)
        compose.onNodeWithTag("heartRateTurnOn").performScrollTo().performClick()
        assertEquals(1, turnedOn)
    }

    // ---- on the event page -------------------------------------------------

    @Test
    fun `a lap row says its heart rate with the lap`() {
        val lap = Lap(id = 11, sessionId = 1, lapNum = 6, timeMs = 121_240)
        show(Fake(on)) { LapRow(lap = lap, isBest = false, onOpen = {}, onDelete = null, heart = "158 avg · 171 peak") }
        compose.onNodeWithContentDescription("Lap 6 · 2:01.240, heart rate 158 avg · 171 peak").assertExists()
    }

    @Test
    fun `the session's average closes its stats, with where it came from`() {
        val session = Session(
            id = 1, label = null, sort = 1,
            laps = listOf(
                Lap(id = 11, sessionId = 1, lapNum = 1, timeMs = 120_000),
                Lap(id = 12, sessionId = 1, lapNum = 2, timeMs = 121_000),
            ),
        )
        val heart = listOf(11 to 150, 12 to 156).associate { (id, bpm) ->
            id to EventHeartRate.Lap(id, "Oura", bpm, bpm, listOf(HeartReading(30.0, bpm)))
        }
        val stat = session.statItems(UnitSystem.IMPERIAL, heart).last()
        assertEquals("Heart rate, 153 avg, Oura", stat.spoken)
        assertNull(session.statItems(UnitSystem.IMPERIAL).firstOrNull { it.key == "heart" })
    }
}
