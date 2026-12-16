package app.trackevolution.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import app.trackevolution.core.model.AxleValues
import app.trackevolution.core.model.CornerValues
import app.trackevolution.core.model.EventDetail
import app.trackevolution.core.model.Setup
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.ui.theme.TrackTheme
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

/**
 * The setup notebook starts collapsed, as the web's `<details>` does: one header
 * saying what is inside, the day sheets behind a tap — for Pro and free alike.
 * Drawn over the golden contract's event detail, which carries sheets.
 */
@RunWith(RobolectricTestRunner::class)
class SetupNotebookCardTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `the collapsed card says what is inside as the web does`() {
        assertEquals("Pro", setupNotebookSummary(pro = false, sheetCount = 2))
        assertEquals("pressures, alignment, dampers…", setupNotebookSummary(pro = true, sheetCount = 0))
        assertEquals("1 day sheet", setupNotebookSummary(pro = true, sheetCount = 1))
        assertEquals("3 day sheets", setupNotebookSummary(pro = true, sheetCount = 3))
    }

    @Test
    fun `a card with only the car's setup says so, and only own sheets are counted`() {
        assertEquals("the car's setup", setupNotebookSummary(pro = true, sheetCount = 0, hasBaseline = true))
        assertEquals("2 day sheets", setupNotebookSummary(pro = true, sheetCount = 2, hasBaseline = true))
        assertEquals("Pro", setupNotebookSummary(pro = false, sheetCount = 0, hasBaseline = true))
        val own = SetupSheet(camber = AxleValues(f = -3.0))
        val setups = listOf(Setup(1, own), Setup(2, own, inherited = true), Setup(3, own, inherited = true))
        assertEquals(1, ownSheetCount(setups))
        assertEquals(setOf(2, 3), inheritedDays(setups))
    }

    @Test
    fun `an inherited day is named, offers Adjust, and the card names the car's setup`() {
        var openedCar = 0
        val setups = detail.setups.map { if (it.day == 2) it.copy(inherited = true) else it }
        show(pro = true, setups = setups, onOpenCar = { openedCar++ })
        compose.onNodeWithTag("setupNotebookToggle").performClick()
        compose.onNodeWithTag("setupBaseline").assertIsDisplayed()
        compose.onNodeWithText("Starts from the car's setup of", substring = true).assertIsDisplayed()
        compose.onNodeWithText("same as the day before").assertExists()
        compose.onNodeWithTag("setupOpen-2").assertTextContains("Adjust")
        compose.onNodeWithTag("setupOpen-1").assertTextContains("Edit")
        compose.onNodeWithTag("setupBaselineCar").performClick()
        assertEquals(1, openedCar)
    }

    @Test
    fun `a first sheet marks nothing and a later one marks only what changed`() {
        val first = SetupSheet(tpCold = CornerValues(fl = 26.0, fr = 26.0), fuel = 12.0)
        val second = SetupSheet(tpCold = CornerValues(fl = 26.0, fr = 25.5), fuel = 12.0)
        assertEquals(emptySet<String>(), changedKeys(first, previous = null))
        assertEquals(setOf("tp_cold.fr"), changedKeys(second, previous = first))
        assertEquals(emptySet<String>(), changedKeys(null, previous = first))
    }

    @Test
    fun `the notebook opens collapsed and a tap shows and hides the days`() {
        show(pro = true)
        compose.onNodeWithText(setupNotebookSummary(true, ownSheetCount(detail.setups), hasBaseline = true)).assertIsDisplayed()
        assertTrue(compose.onAllNodesWithTag("setupDay-1").fetchSemanticsNodes().isEmpty())

        compose.onNodeWithTag("setupNotebookToggle").performClick()
        compose.onNodeWithTag("setupDay-1").assertIsDisplayed()

        compose.onNodeWithTag("setupNotebookToggle").performClick()
        assertTrue(compose.onAllNodesWithTag("setupDay-1").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun `a free account's card is collapsed too and opens onto the offer`() {
        var subscribed = 0
        show(pro = false, onSubscribe = { subscribed++ })
        compose.onNodeWithText("Pro").assertIsDisplayed()
        assertTrue(compose.onAllNodesWithText("See Track Evolution Pro").fetchSemanticsNodes().isEmpty())

        compose.onNodeWithTag("setupNotebookToggle").performClick()
        compose.onNodeWithText("See Track Evolution Pro").performClick()
        assertEquals(1, subscribed)
        assertTrue(compose.onAllNodesWithTag("setupDay-1").fetchSemanticsNodes().isEmpty())
    }

    private fun show(
        pro: Boolean,
        onSubscribe: () -> Unit = {},
        setups: List<Setup> = detail.setups,
        onOpenCar: (() -> Unit)? = null,
    ) {
        compose.setContent {
            TrackTheme {
                var open by remember { mutableStateOf(false) }
                SetupNotebookCard(
                    event = detail.event,
                    setups = setups,
                    baseline = detail.setupBaseline,
                    sessions = detail.sessions,
                    parts = emptyList(),
                    targetHotPsi = null,
                    units = UnitSystem.IMPERIAL,
                    pro = pro,
                    expanded = open,
                    onToggle = { open = !open },
                    onSubscribe = onSubscribe,
                    onOpenDay = {},
                    onOpenCar = onOpenCar,
                    onRecordHots = { _, _ -> },
                    onSetNextCold = { _, _ -> },
                )
            }
        }
    }

    private companion object {
        private val repoRoot: File = run {
            var candidate: File? = File(System.getProperty("user.dir")).absoluteFile
            while (candidate != null) {
                if (File(candidate, "package.json").isFile) return@run candidate
                candidate = candidate.parentFile
            }
            error("repository root not found above ${System.getProperty("user.dir")}")
        }

        val detail: EventDetail = Json.decodeFromString(
            Json.parseToJsonElement(File(repoRoot, "contracts/golden/event-detail.json").readText())
                .jsonObject["body"]!!.toString(),
        )
    }
}
