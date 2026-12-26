package app.trackevolution.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import app.trackevolution.core.EventDates
import app.trackevolution.core.SampleLogbook
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.core.model.Entitlement
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.Track
import app.trackevolution.core.model.Vehicle
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.LocalLogbookOwner
import app.trackevolution.ui.LocalSampleProNote
import app.trackevolution.ui.TELoadable
import app.trackevolution.ui.TENavCard
import app.trackevolution.ui.TESectionHeader
import app.trackevolution.ui.TEStatRow
import app.trackevolution.ui.fmtCount
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * One page of the sample logbook (NS-64) — `routeSample` in `public/app.js`.
 *
 * A made-up driver's two seasons, answered by `/api/sample` from files with no
 * account behind them and drawn by the logbook's own screens under
 * [LogbookOwner.Sample], the way a student's are. Two things are simpler here:
 * there is no grant to ask about first, so a wrong address is an ordinary *Not
 * found*, and nothing of it is ever the viewer's, so there is nothing to purge.
 */
@Composable
internal fun SampleLogbookScope(
    /** The viewer's own client — whether they have events is asked of it. */
    api: ApiClient,
    viewer: Entitlement?,
    onLeave: (hasEvents: Boolean) -> Unit,
    content: @Composable (api: ApiClient) -> Unit,
) {
    // Null until it is known, and then there is no button to change under a thumb.
    var viewerHasEvents by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(api) {
        viewerHasEvents = try {
            api.events().isNotEmpty()
        } catch (_: ApiException) {
            false
        }
    }
    Column(Modifier.fillMaxSize()) {
        SampleBanner(viewerHasEvents, onLeave)
        Box(Modifier.weight(1f)) {
            CompositionLocalProvider(
                LocalLogbookOwner provides LogbookOwner.Sample,
                LocalSampleProNote provides LogbookOwner.Sample.sampleProNote(viewer),
            ) {
                content(remember(api) { api.forOwner(LogbookOwner.Sample) })
            }
        }
    }
}

/**
 * What this is, and the one way out, on every page of it — the web's
 * `sampleBannerHtml`.
 */
@Composable
internal fun SampleBanner(viewerHasEvents: Boolean?, onLeave: (hasEvents: Boolean) -> Unit) {
    val colors = TrackTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.accentTint)
            .padding(start = 16.dp, end = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append("Sample logbook.") }
                append(" This driver is made up.")
            },
            style = TrackTheme.typography.xs,
            color = colors.textBody,
            modifier = Modifier.weight(1f).padding(vertical = 10.dp).testTag("sampleBanner"),
        )
        if (viewerHasEvents != null) {
            TextButton(onClick = { onLeave(viewerHasEvents) }, modifier = Modifier.testTag("sampleExit")) {
                Text(
                    if (viewerHasEvents) "Back to your logbook" else "Add your first event",
                    style = TrackTheme.typography.xs,
                    color = colors.accentInk,
                )
            }
        }
    }
}

/** The sample's front page: its lists, and which of its pages to open first. */
class SampleHomeModel(
    private val scope: CoroutineScope,
    /** Already scoped to the sample. */
    private val api: ApiClient,
) {
    var state by mutableStateOf<LoadState>(LoadState.Loading)
        private set
    var driver by mutableStateOf("The driver")
        private set
    var tracks by mutableStateOf<List<Track>>(emptyList())
        private set
    var events by mutableStateOf<List<Event>>(emptyList())
        private set
    var vehicles by mutableStateOf<List<Vehicle>>(emptyList())
        private set

    /**
     * The session whose laps the third door compares: the last with channels on
     * the day the second one opens. Null is a front page with two doors.
     */
    var compareSessionId by mutableStateOf<Int?>(null)
        private set

    fun load() {
        scope.launch {
            try {
                // A scope of its own, so a failed fetch reaches the catch below.
                coroutineScope {
                    val t = async { api.tracks() }
                    val e = async { api.events() }
                    val v = async { api.vehicles() }
                    val who = async { api.profile() }
                    tracks = t.await()
                    events = e.await()
                    vehicles = v.await()
                    driver = who.await().name ?: "The driver"
                }
                state = LoadState.Ready
            } catch (err: ApiException) {
                if (state != LoadState.Ready) state = LoadState.Failed(err.message)
                return@launch
            }
            val event = start.event ?: return@launch
            compareSessionId = try {
                api.event(event.id).sessions.lastOrNull { (it.channels?.laps?.size ?: 0) > 1 }?.id
            } catch (_: ApiException) {
                null
            }
        }
    }

    val past: List<Event> get() = events.filter { !EventDates.isUpcoming(it.startDate) }
    val upcoming: List<Event>
        get() = events.filter { EventDates.isUpcoming(it.startDate) }.sortedBy { it.startDate }
    val tracksWithData: List<Track>
        get() = tracks.filter { it.eventCount > 0 }.sortedByDescending { it.lastDate.orEmpty() }
    val start: SampleLogbook.Starts get() = SampleLogbook.sampleStarts(tracks, past)
}

/**
 * The sample's front page — `viewSampleHome` in `public/app.js`: three places
 * to start, then the logbook. Not a student's home, which opens with a driver
 * profile a new driver has no use for.
 */
@Composable
fun SampleHomeScreen(
    model: SampleHomeModel,
    onOpenEvent: (Int) -> Unit,
    onOpenTrack: (Int) -> Unit,
    onOpenVehicle: (Int) -> Unit,
    onOpenCompare: (eventId: Int, sessionId: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = TrackTheme.colors
    LaunchedEffect(Unit) { if (model.state == LoadState.Loading) model.load() }

    TELoadable(state = model.state, onRetry = model::load, modifier = modifier) {
        val past = model.past
        val tracks = model.tracksWithData
        val start = model.start
        val today = EventDates.todayIso()
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp).testTag("sampleHome"),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(vertical = 12.dp),
        ) {
            item("head") {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        "${model.driver}'s logbook",
                        style = TrackTheme.typography.h1,
                        color = colors.textStrong,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(
                        "What yours could look like after two seasons. Open anything.",
                        style = TrackTheme.typography.sm,
                        color = colors.textMuted,
                    )
                }
            }
            val startTrack = start.track
            val startEvent = start.event
            if (startTrack != null && startEvent != null) {
                item("start-header") { TESectionHeader("Start here") }
                item("start-track") {
                    SampleDoor(
                        "How the times came down at ${startTrack.name}",
                        "${fmtCount(startTrack.eventCount, "visit")} on one chart",
                        "sampleStartTrack",
                    ) { onOpenTrack(startTrack.id) }
                }
                item("start-event") {
                    SampleDoor(
                        "A session with telemetry",
                        "The racing line, speed, throttle and brakes, lap by lap",
                        "sampleStartEvent",
                    ) { onOpenEvent(startEvent.id) }
                }
                model.compareSessionId?.let { sessionId ->
                    item("start-compare") {
                        SampleDoor(
                            "Two laps compared",
                            "Where the quicker lap found its time",
                            "sampleStartCompare",
                        ) { onOpenCompare(startEvent.id, sessionId) }
                    }
                }
            }
            item("tiles") {
                TEStatRow(
                    listOf(
                        "Events" to past.size.toString(),
                        "Track days" to fmtTrackDays(past.sumOf { it.days }),
                        "Tracks" to tracks.size.toString(),
                    ),
                )
            }
            item("tracks-header") { TESectionHeader("Tracks") }
            items(tracks, key = { "tr-${it.id}" }) { track ->
                ReadOnlyTrackCard(track) { onOpenTrack(track.id) }
            }
            item("latest-header") { TESectionHeader("Latest events") }
            items(past.take(8), key = { "ev-${it.id}" }) { event ->
                ReadOnlyEventCard(event) { onOpenEvent(event.id) }
            }
            if (model.upcoming.isNotEmpty()) {
                item("upcoming-header") { TESectionHeader("Coming up") }
                items(model.upcoming, key = { "up-${it.id}" }) { event ->
                    ReadOnlyUpcomingCard(event) { onOpenEvent(event.id) }
                }
            }
            item("cars-header") { TESectionHeader("Cars") }
            items(model.vehicles, key = { "car-${it.id}" }) { vehicle ->
                ReadOnlyCarCard(vehicle, model.events, today, Modifier.testTag("sampleCar-${vehicle.id}")) {
                    onOpenVehicle(vehicle.id)
                }
            }
        }
    }
}

@Composable
private fun SampleDoor(title: String, detail: String, tag: String, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    TENavCard(onClick = onClick, modifier = Modifier.testTag(tag)) {
        Text(title, style = TrackTheme.typography.bodyStrong, color = colors.textStrong)
        Text(detail, style = TrackTheme.typography.xs, color = colors.textMuted)
    }
}

// ---- Past track days from a spreadsheet --------------------------------------

/** The steps, in iOS's words. */
internal val SPREADSHEET_STEPS = listOf(
    "On a computer, sign in at trackevolution.app with the account you use here.",
    "Open the + menu and choose Bring in past track days.",
    "Copy the cells from your spreadsheet and paste them in. You check every line before anything is added.",
)

/**
 * Where to bring in a spreadsheet of past track days (NS-64), from the
 * dashboard's first-run card. Words only: the import is desk work and lives on
 * the web, and there is deliberately no link to it, because the site also sells
 * Pro and the app doesn't point there for that (NS-49).
 */
@Composable
fun SpreadsheetHelpScreen(modifier: Modifier = Modifier) {
    val colors = TrackTheme.colors
    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("spreadsheetHelp"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            "Past track days from a spreadsheet",
            style = TrackTheme.typography.h1,
            color = colors.textStrong,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            "If you've kept a list of dates, tracks and best laps, you can add it all at once on a computer. " +
                "It shows up here when it's done.",
            style = TrackTheme.typography.sm,
            color = colors.textBody,
        )
        TrackCard(Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                SPREADSHEET_STEPS.forEachIndexed { index, step ->
                    Row(
                        modifier = Modifier.semantics(mergeDescendants = true) {},
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text("${index + 1}.", style = TrackTheme.typography.bodyStrong, color = colors.accentInk)
                        Text(step, style = TrackTheme.typography.sm, color = colors.textBody)
                    }
                }
            }
        }
        Text(
            "Only have a few? Add each one here with the + button.",
            style = TrackTheme.typography.sm,
            color = colors.textMuted,
        )
    }
}
