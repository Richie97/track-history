package app.trackevolution.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.ui.semantics.Role
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import app.trackevolution.core.EventDates
import app.trackevolution.core.Comments
import app.trackevolution.core.Garage
import app.trackevolution.core.label
import app.trackevolution.core.LapTime
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.Track
import app.trackevolution.navigation.Route
import app.trackevolution.ui.CARD_GRID_MINIMUM
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.LocalLayoutMetrics
import app.trackevolution.ui.cardGridItems
import app.trackevolution.ui.TEEmpty
import app.trackevolution.ui.fmtCount
import app.trackevolution.ui.TELoadable
import app.trackevolution.ui.TEMeta
import app.trackevolution.ui.TENavCard
import app.trackevolution.ui.TESectionHeader
import app.trackevolution.ui.TEStatRow
import app.trackevolution.ui.charts.ProgressChart
import app.trackevolution.ui.charts.ProgressPoint
import app.trackevolution.ui.theme.BrandMark
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme

/**
 * The logbook's front page (NS-26): what's next, what you've done, and where.
 *
 * A `LazyColumn` rather than a scrolling `Column` so its scroll position
 * survives navigating into an event and back, which the spec asks for by name.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DashboardScreen(
    model: DashboardModel,
    onOpenEvent: (Int) -> Unit,
    onOpenTrack: (Int) -> Unit,
    onOpenVehicle: (Int) -> Unit,
    onNewEvent: () -> Unit,
    onOpenSettings: () -> Unit,
    /** Open the recorder, attached to today's event when there is one (#108). */
    onRecord: (Int?) -> Unit,
    /** Open Season Wrapped for a year — the November banner's door (NS-36). */
    onOpenWrapped: (Int) -> Unit = {},
    /** Open the newcomer's track-day guide — the welcome card's link. */
    onOpenTrackDaysGuide: () -> Unit = {},
    /** Open the sample logbook (NS-64) — the welcome card's third button. */
    onOpenSample: () -> Unit = {},
    /** Say where a spreadsheet of past track days goes (NS-64) — the welcome card's line. */
    onOpenSpreadsheetHelp: () -> Unit = {},
    /**
     * Import laps with no event picked (NS-57): the files are placed by where
     * they were driven and grouped into events in the review.
     */
    onImport: () -> Unit = {},
    /**
     * Whether to draw the recorder's second door at all.
     *
     * Idle-only: a live recording already has the scaffold's always-visible
     * banner and an unsaved one has its card, so a third control here would be a
     * third answer to "what is the recorder doing".
     */
    recorderIdle: Boolean,
    /**
     * The row the detail pane is showing, when this dashboard is a list pane
     * beside one (NS-34). Null below expanded width, where the detail *is* the
     * screen you just left and marking a row you can no longer see would be
     * describing something off-screen.
     */
    selection: Route? = null,
    modifier: Modifier = Modifier,
    /** The unread comments card's single comment (NS-52): its event, in whichever logbook. */
    onOpenCommentEvent: (FeedTarget) -> Unit = {},
    /** The unread card with several: Coaching's *Recent comments*. */
    onOpenCoaching: () -> Unit = {},
) {
    val colors = TrackTheme.colors
    val listState = rememberLazyListState()
    // One column on a phone by construction — a phone is narrower than one
    // card's minimum — so the compact layout is unchanged without a branch.
    val cardColumns = LocalLayoutMetrics.current.columns(CARD_GRID_MINIMUM)

    // Back on the dashboard after reading a thread, the card catches up.
    LaunchedEffect(Unit) { if (model.state == LoadState.Loading) model.load() else model.refreshFeed() }
    val commentFeed by CommentsBadge.feed.collectAsState()

    Column(modifier = modifier) {
        // The one way to add anything — the web's top-bar + and iOS's toolbar
        // menu. Recording is offered only while the recorder is idle (#108).
        DashboardTopBar(
            onOpenSettings = onOpenSettings,
            onNewEvent = onNewEvent,
            onImport = onImport,
            onRecord = if (recorderIdle) {
                { onRecord(model.todaysEvent?.id) }
            } else {
                null
            },
            recordDescription = recordLabel(model.todaysEvent),
        )

        TELoadable(state = model.state, onRetry = model::load, modifier = Modifier.weight(1f)) {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 12.dp),
            ) {
                // First run (#344): no tiles reading 0 / 0 / 0 and no empty
                // Tracks heading — one card saying where a logbook starts.
                if (model.events.isEmpty()) {
                    item("welcome") {
                        WelcomeCard(
                            onNewEvent = onNewEvent,
                            onRecord = if (recorderIdle) {
                                { onRecord(null) }
                            } else {
                                null
                            },
                            onOpenSample = onOpenSample,
                            onOpenSpreadsheetHelp = onOpenSpreadsheetHelp,
                            onOpenGuide = onOpenTrackDaysGuide,
                            onImport = onImport,
                        )
                    }
                    return@LazyColumn
                }

                // Season Wrapped's reveal (NS-36): 1 Nov – 31 Jan, for a year this
                // driver drove, until dismissed for that season.
                model.wrappedYear?.takeIf { !model.wrappedDismissed(it) }?.let { year ->
                    item("wrapped") {
                        WrappedBanner(
                            year = year,
                            onOpen = { onOpenWrapped(year) },
                            onDismiss = { model.dismissWrapped(year) },
                        )
                    }
                }

                model.heroEvent?.let { hero ->
                    item("hero") { HeroCard(hero, selected = selection == Route.Event(hero.id)) { onOpenEvent(hero.id) } }
                    // The garage's one line here now it has its own tab (NS-37):
                    // its own control under the hero, since the hero is one already.
                    model.heroGarage?.let { due ->
                        item("hero-garage") { HeroGarageLine(due) { onOpenVehicle(due.vehicleId) } }
                    }
                }

                // Coach comments waiting to be read (NS-52), above the tracks.
                // Read through the shared badge, so a thread read beside this
                // pane (expanded width) takes the card down at once.
                commentFeed?.takeIf { Comments.unreadLine(it) != null }?.let { feed ->
                    item("unread-comments") {
                        UnreadCommentsCard(feed, onOpenEvent = onOpenCommentEvent, onOpenCoaching = onOpenCoaching)
                    }
                }

                item("totals") {
                    TEStatRow(
                        listOf(
                            "Events" to model.totals.events.toString(),
                            "Track days" to model.totals.trackDays.toString(),
                            "Tracks" to model.tracksWithData.size.toString(),
                        ),
                    )
                }

                if (model.alsoUpcoming.isNotEmpty()) {
                    item("also-header") { TESectionHeader("Also upcoming") }
                    items(model.alsoUpcoming, key = { "up-${it.id}" }) { event ->
                        TENavCard(
                            onClick = { onOpenEvent(event.id) },
                            selected = selection == Route.Event(event.id),
                        ) {
                            Text(event.trackName, style = TrackTheme.typography.bodyStrong, color = colors.textStrong)
                            TEMeta(
                                listOf(
                                    EventDates.fmtCountdown(event.startDate),
                                    EventDates.fmtDate(event.startDate),
                                    event.club,
                                ),
                            )
                        }
                    }
                }

                item("tracks-header") { TESectionHeader("Tracks") }
                if (model.tracksWithData.isEmpty()) {
                    // Only upcoming events so far: a track joins the list once
                    // an event at it has started.
                    item("tracks-empty") {
                        TEEmpty("Your tracks show up here once an event at one has started.")
                    }
                } else {
                    // One card per row on a phone, filling the width above it —
                    // the web's `.cards` grid (NS-34).
                    cardGridItems(model.tracksWithData, cardColumns, key = { "tr-${it.id}" }) { track ->
                        TrackRow(track, selected = selection == Route.Track(track.id)) { onOpenTrack(track.id) }
                    }
                }

            }
        }
    }
}

/**
 * The newcomer's guide — what an HPDE is, what you need, where to find one.
 * Linked from the welcome card and from Settings, as on the web and iOS.
 */
internal const val TRACK_DAYS_GUIDE_URL = "https://docs.trackevolution.app/docs/track-days.html"

/** The welcome card's link to [TRACK_DAYS_GUIDE_URL], in the web's and iOS's words. */
internal const val TRACK_DAYS_GUIDE_LINK = "New to track days? Start here"

/** The welcome card's sentence, in the web's and iOS's words. */
internal const val WELCOME_TEXT =
    "Add a track day, past or coming up. The track and the date are enough to start."

/**
 * The first-run card (#344) — the web's `.panel.welcome`, plus the recorder
 * the web doesn't have. [onRecord] is null while the recorder is busy, for the
 * reason the dashboard's own Record button is idle-only.
 *
 * Three buttons at most (NS-64): add, record — or, with no recorder to offer,
 * import — and look around. What else a new driver may have is a line under
 * them.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WelcomeCard(
    onNewEvent: () -> Unit,
    onRecord: (() -> Unit)?,
    onOpenSample: () -> Unit = {},
    /** The import is on the web (NS-64), so this opens a page that says where. */
    onOpenSpreadsheetHelp: () -> Unit = {},
    onOpenGuide: () -> Unit = {},
    /** Start a logbook from files (NS-57), no event typed first. */
    onImport: () -> Unit = {},
) {
    val colors = TrackTheme.colors
    TrackCard(modifier = Modifier.fillMaxWidth().semantics { testTag = "welcomeCard" }) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            BrandMark(size = 36.dp)
            Text(
                "Welcome to Track Evolution",
                style = TrackTheme.typography.h2,
                color = colors.textStrong,
                modifier = Modifier.semantics { heading() },
            )
            Text(WELCOME_TEXT, style = TrackTheme.typography.sm, color = colors.textMuted)
            // A FlowRow, not a Row: the labels don't fit side by side on a
            // narrow phone or in the list pane, and a Row squeezes each one
            // onto two lines where this drops the next button under the first.
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(top = 4.dp),
            ) {
                Button(
                    onClick = onNewEvent,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.accent,
                        contentColor = colors.accentContrast,
                    ),
                    modifier = Modifier.semantics { testTag = "welcomeAddEvent" },
                ) {
                    Text("Add your first event", style = TrackTheme.typography.bodyStrong)
                }
                if (onRecord != null) {
                    WelcomeButton("Record laps", "welcomeRecord", spoken = recordLabel(null), onClick = onRecord)
                } else {
                    WelcomeButton("Import laps", "welcomeImport", onClick = onImport)
                }
                WelcomeButton("See a sample logbook", "welcomeSample", onClick = onOpenSample)
            }
            Column {
                if (onRecord != null) WelcomeLine("Import laps from a file", "welcomeImport", onImport)
                WelcomeLine("Have past track days in a spreadsheet?", "welcomeSpreadsheet", onOpenSpreadsheetHelp)
                // For a driver who has never been on track — the guide on the
                // docs site, as the web's and iOS's cards link it.
                WelcomeLine(TRACK_DAYS_GUIDE_LINK, "welcomeTrackDaysGuide", onOpenGuide)
            }
        }
    }
}

@Composable
private fun WelcomeButton(text: String, tag: String, spoken: String? = null, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    OutlinedButton(
        onClick = onClick,
        border = BorderStroke(1.dp, colors.borderHairline),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = colors.surfaceCard,
            contentColor = colors.textStrong,
        ),
        modifier = Modifier.semantics {
            testTag = tag
            if (spoken != null) contentDescription = spoken
        },
    ) {
        Text(text, style = TrackTheme.typography.bodyStrong)
    }
}

/** `›`, not `↗`: each opens in the app. */
@Composable
private fun WelcomeLine(text: String, tag: String, onClick: () -> Unit) {
    Text(
        "$text ›",
        style = TrackTheme.typography.sm,
        color = TrackTheme.colors.accentInk,
        modifier = Modifier
            .clickable(onClick = onClick)
            .padding(vertical = 8.dp)
            .semantics { testTag = tag },
    )
}

/**
 * Where the laps are going to land, said out loud (#108).
 *
 * The visible label can't carry a subtitle without pushing the fold down on
 * every day that isn't a track day, but a screen reader can have the whole
 * sentence for free. The wording is iOS's `recordLabel`, verbatim — the same
 * button on two platforms should not describe itself two ways.
 */
internal fun recordLabel(event: Event?): String =
    if (event == null) {
        "Record laps. No event today — the recording is saved to one afterwards."
    } else {
        "Record laps at ${event.trackName}"
    }

/**
 * The brand bar: the mark and the wordmark, with Settings on the far side —
 * the port of the web topbar's `.brand` (`appLogoHtml()` + "Track Evolution"
 * in `shell()`), at the web header's 26px mark size. Only the dashboard draws
 * it: inner screens lead with their own title and a back affordance, and a
 * second identity row there would just push content down.
 *
 * Outside the loadable on purpose, so the app says who it is even while the
 * first fetch is still in flight or has failed.
 */
@Composable
private fun DashboardTopBar(
    onOpenSettings: () -> Unit,
    onNewEvent: () -> Unit,
    onImport: () -> Unit,
    /** Null while the recorder is busy: the item is not drawn. */
    onRecord: (() -> Unit)?,
    /** Where a recording will be filed — the screen reader's only route to it. */
    recordDescription: String,
) {
    val colors = TrackTheme.colors
    var adding by rememberSaveable { mutableStateOf(false) }
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BrandMark(size = 26.dp)
            Text(
                "Track Evolution",
                style = TrackTheme.typography.h3,
                color = colors.textStrong,
                modifier = Modifier
                    .padding(start = 10.dp)
                    .weight(1f)
                    .semantics { heading() },
            )
            Box {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(48.dp)
                        .clip(CircleShape)
                        .clickable(role = Role.Button) { adding = true }
                        .semantics {
                            testTag = "addMenu"
                            contentDescription = "Add"
                        },
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier.size(32.dp).clip(CircleShape).background(colors.accent),
                    ) {
                        Text("+", style = TrackTheme.typography.h3, color = colors.accentContrast)
                    }
                }
                DropdownMenu(
                    expanded = adding,
                    onDismissRequest = { adding = false },
                    containerColor = colors.surfaceRaised,
                ) {
                    @Composable
                    fun item(label: String, tag: String, description: String? = null, onClick: () -> Unit) {
                        DropdownMenuItem(
                            text = { Text(label, style = TrackTheme.typography.body, color = colors.textStrong) },
                            onClick = {
                                adding = false
                                onClick()
                            },
                            modifier = Modifier.semantics {
                                testTag = tag
                                description?.let { contentDescription = it }
                            },
                        )
                    }
                    item("Add event", "addMenuEvent", onClick = onNewEvent)
                    item("Import laps", "dashboardImport", onClick = onImport)
                    onRecord?.let { item("Record laps", "dashboardRecord", recordDescription, it) }
                }
            }
            TextButton(onClick = onOpenSettings) {
                Text("Settings", style = TrackTheme.typography.sm, color = colors.textMuted)
            }
        }
        // The topbar's hairline, same as the web's `border-bottom`.
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.borderHairline))
    }
}

/**
 * The next event's car has a part due or nearly so (NS-37, Pro): one line that
 * opens the car in the Garage tab.
 */
@Composable
private fun HeroGarageLine(due: HeroGarage, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    Text(
        "${due.line} →",
        style = TrackTheme.typography.sm,
        color = colors.danger,
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 2.dp)
            .semantics { testTag = "heroGarage" },
    )
}

/** The nearest upcoming event, with its countdown and checklist progress. */
@Composable
private fun HeroCard(event: Event, selected: Boolean = false, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    val done = event.checklist?.count { it.done } ?: 0
    val total = event.checklist?.size ?: 0

    TENavCard(onClick = onClick, selected = selected) {
        Text("Next event", style = TrackTheme.typography.eyebrow, color = colors.accentInk)
        Text(event.trackName, style = TrackTheme.typography.h2, color = colors.textStrong)
        TEMeta(listOf(EventDates.fmtDate(event.startDate), event.club, event.runGroup))
        Text(
            EventDates.fmtCountdown(event.startDate),
            style = TrackTheme.typography.bodyStrong,
            color = colors.accentInk,
            modifier = Modifier.padding(top = 6.dp),
        )
        if (total > 0) {
            Text(
                if (done == total) "Prep checklist — all done ✓" else "Prep checklist — $done/$total",
                style = TrackTheme.typography.xs,
                color = if (done == total) colors.positive else colors.textMuted,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

/** A track with its best time and how much of it you have driven. */
@Composable
private fun TrackRow(track: Track, selected: Boolean = false, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    TENavCard(onClick = onClick, selected = selected) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.weight(1f)) {
                Text(track.name, style = TrackTheme.typography.bodyStrong, color = colors.textStrong)
                TEMeta(
                    listOf(
                        fmtCount(track.eventCount, "event"),
                        fmtCount(track.trackDays, "day"),
                        EventDates.fmtDate(track.lastDate),
                    ),
                )
            }
            Text(
                LapTime.fmtMs(track.bestMs),
                style = TrackTheme.typography.lapTime,
                color = colors.textStrong,
            )
        }
    }
}

/** The November reveal — the web's `wrappedHeroHtml`, lime on lime. */
@Composable
private fun WrappedBanner(year: Int, onOpen: () -> Unit, onDismiss: () -> Unit) {
    val colors = TrackTheme.colors
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .clip(androidx.compose.foundation.shape.RoundedCornerShape(14.dp))
            .background(colors.accent)
            .padding(start = 20.dp, end = 8.dp, top = 14.dp, bottom = 14.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .clickable(onClick = onOpen)
                .semantics { testTag = "dashboardWrapped" },
        ) {
            Text("SEASON WRAPPED", style = TrackTheme.typography.eyebrow, color = colors.accentContrast.copy(alpha = 0.75f))
            Text(
                "Your $year Wrapped is ready →",
                style = TrackTheme.typography.h3,
                color = colors.accentContrast,
            )
        }
        androidx.compose.material3.IconButton(
            onClick = onDismiss,
            modifier = Modifier.semantics { contentDescription = "Hide the $year Wrapped reminder" },
        ) {
            Text("✕", style = TrackTheme.typography.bodyStrong, color = colors.accentContrast)
        }
    }
}
