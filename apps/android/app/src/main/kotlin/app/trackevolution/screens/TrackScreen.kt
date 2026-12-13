package app.trackevolution.screens

import androidx.compose.ui.platform.testTag
import app.trackevolution.core.Costs
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.trackevolution.core.EventDates
import app.trackevolution.core.LapTime
import app.trackevolution.core.model.Event
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.TEEmpty
import app.trackevolution.ui.TEErrorBanner
import app.trackevolution.ui.TEField
import app.trackevolution.ui.TELoadable
import app.trackevolution.ui.TEMeta
import app.trackevolution.ui.TENavCard
import app.trackevolution.ui.TESectionHeader
import app.trackevolution.ui.fmtCount
import app.trackevolution.ui.charts.ProgressChart
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme

/**
 * One circuit: how the times have moved, the goal, the notes, the events (NS-26).
 *
 * See [TrackModel] for what is deliberately not here — the setup-vs-lap-times
 * table and the two-event lap overlay are web-only, so there is no dead link to
 * either. The leaderboard is not a section of this page any more either — it is
 * [LeaderboardScreen], behind a button, for the reason stated there. The
 * Corners card (NS-59) is [CornersCard].
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TrackScreen(
    model: TrackModel,
    onOpenEvent: (Int) -> Unit,
    onAddEvent: (String) -> Unit,
    onCompareLaps: () -> Unit,
    onLeaderboard: () -> Unit,
    onShare: (String) -> Unit,
    serverUrl: String,
    modifier: Modifier = Modifier,
    /**
     * A student's track, read by their coach (NS-38): the chart, the goal as
     * text, the compare and the events — no add, share, leaderboard (other
     * drivers consented to drivers, not to coaches) or course notes, which are
     * not shared.
     */
    readOnly: Boolean = false,
    /**
     * What this track has cost across its past events (#147, NS-40) — a roll-up,
     * so Pro (`Entitlement.canViewSpend`); each event's own total stays free.
     */
    canViewSpend: Boolean = false,
    /**
     * Corner trends (NS-59) — Pro (`Entitlement.canViewCornerTrends`). False
     * draws the offer in the card's place and asks the server nothing. Never
     * drawn at all under [readOnly]: corner trends are not shared with a coach.
     */
    canViewCornerTrends: Boolean = false,
    onSubscribe: () -> Unit = {},
    /** *Compare these laps* on a Corners row: the two-lap compare, on these two lap ids. */
    onCompareCornerLaps: (lapA: Int, lapB: Int) -> Unit = { _, _ -> },
) {
    val colors = TrackTheme.colors
    val listState = rememberLazyListState()

    LaunchedEffect(Unit) { if (model.state == LoadState.Loading) model.load() }

    TELoadable(state = model.state, onRetry = model::load, modifier = modifier) {
        val track = model.track ?: return@TELoadable

        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(vertical = 12.dp),
        ) {
            item("head") {
                Column {
                    Text(track.name, style = TrackTheme.typography.h1, color = colors.textStrong)
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            "Personal best ",
                            style = TrackTheme.typography.sm,
                            color = colors.textMuted,
                        )
                        Text(
                            LapTime.fmtMs(model.personalBest),
                            style = TrackTheme.typography.lapTime,
                            color = colors.textStrong,
                        )
                        Text(
                            (if (model.dryOnly) " (dry)" else "") +
                                " · " + fmtCount(model.events.size, "event"),
                            style = TrackTheme.typography.sm,
                            color = colors.textMuted,
                        )
                    }
                    // Every past event here, dry-only filter or not — a rain
                    // weekend still cost the entry fee.
                    if (canViewSpend) {
                        spentLine(model.allEvents)?.let {
                            Text(
                                it,
                                style = TrackTheme.typography.sm,
                                color = colors.textMuted,
                                modifier = Modifier.testTag("trackSpent"),
                            )
                        }
                    }
                }
            }

            // Always the slot, even before there is a line to draw: the card
            // says when the chart starts, and carries the dry-only switch that
            // may be the reason it is empty.
            item("chart") { ChartCard(model, goalMs = track.goalMs) }

            // Under the best-lap chart, where the web's panel is: the chart
            // says the lap fell, this says in which corners.
            if (!readOnly) {
                item("corners") {
                    CornersCard(
                        model = model,
                        canView = canViewCornerTrends,
                        onSubscribe = onSubscribe,
                        onCompare = onCompareCornerLaps,
                    )
                }
            }

            if (!readOnly) {
                item("goal") { GoalCard(model, hasGoal = track.goalMs != null) }
            } else if (track.goalMs != null) {
                item("goal") {
                    TrackCard(Modifier.fillMaxWidth()) {
                        Text(
                            "Goal lap ${LapTime.fmtMs(track.goalMs)}",
                            style = TrackTheme.typography.bodyStrong,
                            color = colors.textStrong,
                        )
                        model.goalStatus?.let { status ->
                            Text(
                                status.text,
                                style = TrackTheme.typography.sm,
                                color = if (status.met) colors.positive else colors.textMuted,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            }

            item("actions") {
                // Wraps rather than clips: four controls will not fit one phone
                // line once the leaderboard joined the row.
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    if (!readOnly) Button(
                        onClick = { onAddEvent(track.name) },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = colors.accent,
                            contentColor = colors.accentContrast,
                        ),
                    ) {
                        // The heading above already says which track — a circuit
                        // name with a layout suffix wraps to three lines here.
                        Text("+ Add event here", style = TrackTheme.typography.bodyStrong)
                    }
                    // Web parity (#165): offered whenever any event here has laps —
                    // the compare screen explains itself when none of them stored
                    // telemetry channels.
                    if (model.hasComparableLaps) {
                        TextButton(
                            onClick = onCompareLaps,
                            modifier = Modifier.semantics {
                                contentDescription = "Compare two laps: pick two laps with telemetry " +
                                    "and see where the time is gained or lost"
                            },
                        ) {
                            Text("Compare laps", style = TrackTheme.typography.sm, color = colors.accentInk)
                        }
                    }
                    // The leaderboard is its own destination rather than a section
                    // here: this page is the driver's own history, and a board they
                    // may not care about was costing it a screen of space. Offered
                    // for every catalog track — before the driver is on it, and
                    // before they have been here at all.
                    if (track.catalogId != null && !readOnly) {
                        TextButton(
                            onClick = onLeaderboard,
                            modifier = Modifier.semantics {
                                contentDescription = "Leaderboard: best device-timed laps by other drivers " +
                                    "at this track, opt-in only"
                            },
                        ) {
                            Text("Leaderboard", style = TrackTheme.typography.sm, color = colors.accentInk)
                        }
                    }
                    model.shareUrl(serverUrl)?.takeIf { !readOnly }?.let { url ->
                        TextButton(onClick = { onShare(url) }) {
                            Text("Share", style = TrackTheme.typography.sm, color = colors.accentInk)
                        }
                    }
                }
            }

            model.writeError?.let { message ->
                item("write-error") {
                    Column {
                        TEErrorBanner(message)
                        TextButton(onClick = model::dismissWriteError) {
                            Text("Dismiss", style = TrackTheme.typography.xs, color = colors.textMuted)
                        }
                    }
                }
            }

            if (!readOnly) item("notes") { NotesCard(model) }

            item("events-header") {
                TESectionHeader("Events", detail = if (model.dryOnly) "dry only" else null)
            }
            if (model.events.isEmpty()) {
                item("events-empty") {
                    TEEmpty(
                        if (model.dryOnly) {
                            "No dry events logged here."
                        } else {
                            "No events at this track yet."
                        },
                    )
                }
            } else {
                items(model.events, key = { "ev-${it.id}" }) { event ->
                    EventRow(event) { onOpenEvent(event.id) }
                }
            }
        }
    }
}

@Composable
private fun ChartCard(model: TrackModel, goalMs: Int?) {
    val colors = TrackTheme.colors
    TrackCard(Modifier.fillMaxWidth()) {
        if (model.chartPoints.size < 2) {
            // One point is a dot, not progress — say when the line starts.
            TEEmpty("The chart starts once two events here have a lap time.")
        } else {
            Text(
                "Best lap per event — down is faster",
                style = TrackTheme.typography.xs,
                color = colors.textFaint,
                modifier = Modifier.padding(bottom = 10.dp),
            )
            ProgressChart(points = model.chartPoints, goalMs = goalMs)
        }
        if (model.hasWetData) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Switch(
                    checked = model.dryOnly,
                    onCheckedChange = { model.dryOnly = it },
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = colors.accentInk,
                        checkedTrackColor = colors.accentTint,
                    ),
                )
                Text("Dry only", style = TrackTheme.typography.sm, color = colors.textBody)
            }
        }
    }
}

@Composable
private fun GoalCard(model: TrackModel, hasGoal: Boolean) {
    val colors = TrackTheme.colors
    TrackCard(Modifier.fillMaxWidth()) {
        TEField("Goal lap", hint = "The time you're chasing here — drawn on the chart above") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = model.goalText,
                    onValueChange = { model.goalText = it },
                    placeholder = { Text("e.g. 1:59.0", style = TrackTheme.typography.sm) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = model::saveGoal) {
                    Text("Save", style = TrackTheme.typography.bodyStrong, color = colors.accentInk)
                }
                if (hasGoal) {
                    TextButton(onClick = model::clearGoal) {
                        Text("Clear", style = TrackTheme.typography.sm, color = colors.textMuted)
                    }
                }
            }
        }
        model.goalStatus?.let { status ->
            Text(
                status.text,
                style = TrackTheme.typography.sm,
                color = if (status.met) colors.positive else colors.textMuted,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

@Composable
private fun NotesCard(model: TrackModel) {
    val colors = TrackTheme.colors
    TrackCard(Modifier.fillMaxWidth()) {
        TESectionHeader("Course notes")
        TEField("Notes to reread the night before", modifier = Modifier.padding(top = 8.dp)) {
            OutlinedTextField(
                value = model.notes,
                onValueChange = { model.notes = it },
                placeholder = {
                    Text(
                        "T1: brake at the 300 board, 4th gear\n" +
                            "T5a: patience — late apex, track out over the curb…",
                        style = TrackTheme.typography.sm,
                    )
                },
                minLines = 4,
                maxLines = 12,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Row(
            modifier = Modifier.padding(top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TextButton(
                onClick = model::saveNotes,
                enabled = !model.savingNotes && model.notesChanged,
            ) {
                Text(
                    if (model.savingNotes) "Saving…" else "Save notes",
                    style = TrackTheme.typography.bodyStrong,
                    color = colors.accentInk,
                )
            }
            if (model.notesSaved && !model.notesChanged) {
                Text("Saved.", style = TrackTheme.typography.xs, color = colors.textMuted)
            }
        }
    }
}

@Composable
private fun EventRow(event: Event, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    TENavCard(onClick = onClick) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Column(Modifier.weight(1f)) {
                Text(
                    EventDates.fmtDate(event.startDate),
                    style = TrackTheme.typography.bodyStrong,
                    color = colors.textStrong,
                )
                TEMeta(
                    listOf(
                        EventDates.fmtDays(event.days),
                        event.club,
                        event.runGroup,
                        event.conditions?.rawValue,
                    ),
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    LapTime.fmtMs(event.bestMs),
                    style = TrackTheme.typography.lapTime,
                    color = colors.textStrong,
                )
                Text(
                    LapTime.fmtConsistency(event.consistency),
                    style = TrackTheme.typography.xxs,
                    color = colors.textFaint,
                    // A bare percentage beside a lap time is ambiguous read
                    // aloud, and the visual cue — small, faint, under the time —
                    // is exactly what a screen-reader user does not get.
                    modifier = Modifier.semantics {
                        contentDescription = "Consistency ${LapTime.fmtConsistency(event.consistency)}"
                    },
                )
            }
        }
    }
}

/**
 * What a set of events cost, as the web's track page says it: "$1,960 spent",
 * or "… spent (2 of 3 events costed)" when some weren't. Past events only — an
 * upcoming one isn't spent yet — and null when none was costed, so a track
 * nobody costed says nothing rather than "$0" (#147).
 */
internal fun spentLine(events: List<Event>): String? {
    val past = events.filter { !EventDates.isUpcoming(it.startDate) }
    val costed = past.mapNotNull { it.costCents }
    if (costed.isEmpty()) return null
    val total = Costs.fmtSpend(costed.sum())
    return if (costed.size < past.size) "$total spent (${costed.size} of ${past.size} events costed)" else "$total spent"
}
