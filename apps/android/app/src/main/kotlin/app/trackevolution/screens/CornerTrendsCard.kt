package app.trackevolution.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.trackevolution.core.EventDates
import app.trackevolution.core.TraceSample
import app.trackevolution.core.Units
import app.trackevolution.core.model.CornerTrends
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.ui.LapSparkline
import app.trackevolution.ui.LocalUnitSystem
import app.trackevolution.ui.TEEmpty
import app.trackevolution.ui.TEErrorBanner
import app.trackevolution.ui.TEProLocked
import app.trackevolution.ui.TERetryButton
import app.trackevolution.ui.TESectionHeader
import app.trackevolution.ui.charts.TrackMap
import app.trackevolution.ui.fmtCount
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme

/**
 * The words and the picks behind the Corners card (NS-59), kept apart from the
 * drawing so they are tested without a composition.
 *
 * Nothing here is ported logic: the server computes the trend
 * (`public/js/corner-trends.js`) and this only says it. Stored units in
 * (km/h, milliseconds), the account's units out.
 *
 * **A row's two figures are its first and latest dry visits**, because the
 * server's `gained_ms`, `left_ms` and `best_time_ms` count dry visits only: a
 * row reading "wet lap → dry lap" beside a gap worked out from two dry laps
 * would be two different sums on one line. A corner with no dry visit at all
 * falls back to every visit. Wet, damp and mixed visits are in the opened row,
 * marked.
 */
internal object CornerTrendsText {

    const val TITLE = "Corners"
    const val COMPARE = "Compare these laps"
    const val NUMBERS_NOTE = "Corner numbers are the app's own for this track."
    const val WET_NOTE = "Wet, damp and mixed events are listed under each corner and left out of the figures."
    const val PRO_TITLE = "Corner trends"
    const val PRO_BLURB = "Follow every corner across your events here: the minimum speed and the time through each, " +
        "where you have gained the most and where there is time left."
    const val NO_CAR_NAME = "No car linked"
    const val SHOW = "Show the corners"
    const val HIDE = "Hide the corners"
    const val NO_TREND = "no trend yet"

    fun label(corner: CornerTrends.Corner): String = "T${corner.n}"

    fun carName(vehicle: CornerTrends.TrendVehicle): String = vehicle.name ?: NO_CAR_NAME

    /** The name of the car the trend is for, or null when the list does not hold it. */
    fun shownCar(trends: CornerTrends): String? =
        trends.vehicles.firstOrNull { it.vehicleId == trends.vehicleId }?.let(::carName)

    /**
     * What the closed card says is inside, the web's summary line:
     * "GR86 · 12 corners · 5 events", or that there is no trend yet.
     */
    fun summary(trends: CornerTrends): String = listOfNotNull(
        shownCar(trends),
        if (trends.corners.isEmpty()) {
            NO_TREND
        } else {
            "${fmtCount(trends.corners.size, "corner")} · ${fmtCount(trends.events.size, "event")}"
        },
    ).joinToString(" · ")

    /** The closed card for TalkBack: its title and what is inside. */
    fun spokenClosed(trends: CornerTrends): String = "$TITLE. ${sayable(summary(trends))}."

    /** Milliseconds as seconds to the hundredth: "6.21". */
    fun secs(ms: Int): String = Units.toFixed(ms / 1000.0, 2)

    private fun speed(kph: Double, units: UnitSystem): String = Units.toFixed(Units.convSpeedKph(kph, units), 0)

    /**
     * Which visits a row's figures and trend line are drawn from, as indexes
     * into `events`: the dry ones the lap covered, or every one it covered when
     * none was dry.
     */
    fun trendIndexes(trends: CornerTrends, corner: CornerTrends.Corner): List<Int> {
        val covered = corner.visits.indices.filter { corner.visits[it] != null && it < trends.events.size }
        val dry = covered.filter { CornerTrends.isDry(trends.events[it].conditions) }
        return dry.ifEmpty { covered }
    }

    private fun ends(trends: CornerTrends, corner: CornerTrends.Corner): Pair<CornerTrends.Visit, CornerTrends.Visit>? {
        val indexes = trendIndexes(trends, corner)
        val first = corner.visits[indexes.firstOrNull() ?: return null] ?: return null
        val latest = corner.visits[indexes.last()] ?: return null
        return first to latest
    }

    /** "49 → 54 mph", or "54 mph" for a corner seen once. */
    fun speedLine(trends: CornerTrends, corner: CornerTrends.Corner, units: UnitSystem): String {
        val (first, latest) = ends(trends, corner) ?: return "—"
        val unit = Units.speedUnit(units)
        if (trendIndexes(trends, corner).size < 2) return "${speed(latest.minSpeedKph, units)} $unit"
        return "${speed(first.minSpeedKph, units)} → ${speed(latest.minSpeedKph, units)} $unit"
    }

    /** "13.82 → 12.86 s". */
    fun timeLine(trends: CornerTrends, corner: CornerTrends.Corner): String {
        val (first, latest) = ends(trends, corner) ?: return "—"
        if (trendIndexes(trends, corner).size < 2) return "${secs(latest.timeMs)} s"
        return "${secs(first.timeMs)} → ${secs(latest.timeMs)} s"
    }

    /** The row's times in visit order, for its trend line. */
    fun trendTimes(trends: CornerTrends, corner: CornerTrends.Corner): List<Int> =
        trendIndexes(trends, corner).mapNotNull { corner.visits[it]?.timeMs }

    /** Latest against the driver's own best: "best", "+0.31 s", or "—" with too few dry visits. */
    fun gapText(corner: CornerTrends.Corner): String {
        val left = corner.leftMs ?: return "—"
        return if (left <= 0) "best" else "+${secs(left)} s"
    }

    /** "T5 · −0.42 s since Mar 8, 2025", or null with no corner gained. */
    fun gainedLine(trends: CornerTrends): String? {
        val corner = trends.corners.firstOrNull { it.n == trends.headline.mostGained } ?: return null
        val gained = corner.gainedMs ?: return null
        val since = trendIndexes(trends, corner).firstOrNull()?.let { trends.events[it].startDate }
        return "${label(corner)} · −${secs(gained)} s" + (since?.let { " since ${EventDates.fmtDate(it)}" } ?: "")
    }

    /** "T10 · +0.31 s off your own best", or null when the latest visit is the best everywhere. */
    fun leftLine(trends: CornerTrends): String? {
        val corner = trends.corners.firstOrNull { it.n == trends.headline.mostLeft } ?: return null
        val left = corner.leftMs ?: return null
        return "${label(corner)} · +${secs(left)} s off your own best"
    }

    /** One visit in an opened row: "Mar 7, 2026 · wet · 42 mph · 15.69 s". */
    fun visitLine(event: CornerTrends.TrendEvent, visit: CornerTrends.Visit?, units: UnitSystem): String {
        val parts = mutableListOf(EventDates.fmtDate(event.startDate))
        if (!CornerTrends.isDry(event.conditions)) event.conditions?.let { parts.add(it) }
        if (visit == null) {
            parts.add("this lap doesn't cover the corner")
        } else {
            parts.add("${speed(visit.minSpeedKph, units)} ${Units.speedUnit(units)}")
            parts.add("${secs(visit.timeMs)} s")
        }
        return parts.joinToString(" · ")
    }

    /** Why an event was left out. An unknown reason gets no words rather than wrong ones. */
    fun reasonText(reason: String): String? = when (reason) {
        "length" -> "lap length didn't match"
        "no_direction" -> "no steering or yaw data"
        "alignment" -> "couldn't be lined up with the others"
        "no_data" -> "no speed or cornering data"
        else -> null
    }

    /** "5 events · 1 left out (lap length didn't match)". */
    fun footer(trends: CornerTrends): String {
        val head = fmtCount(trends.events.size, "event")
        if (trends.excluded.isEmpty()) return head
        val reasons = trends.excluded.mapNotNull { reasonText(it.reason) }.distinct()
        return "$head · ${trends.excluded.size} left out" +
            (if (reasons.isEmpty()) "" else " (${reasons.joinToString(", ")})")
    }

    fun hasWet(trends: CornerTrends): Boolean = trends.events.any { !CornerTrends.isDry(it.conditions) }

    /** What the card says under two usable events, naming what is missing. */
    fun emptyText(trends: CornerTrends): String {
        val usable = trends.events.size
        val have = when {
            trends.vehicles.isEmpty() -> "None here has one yet."
            usable == 0 && trends.excluded.isEmpty() -> "This car has none here yet."
            else -> "This car has $usable here" +
                (if (trends.excluded.isEmpty()) "." else ", and ${footer(trends).substringAfter(" · ")}.")
        }
        return "Corner trends need two events with a telemetry lap in the same car. $have"
    }

    /**
     * The two laps *Compare these laps* opens: the corner's best visit against
     * the latest. When the latest *is* the best, the first visit against it —
     * the pair that shows where the time was found. Null with fewer than two
     * dry visits.
     */
    fun comparePair(
        trends: CornerTrends,
        corner: CornerTrends.Corner,
    ): Pair<CornerTrends.TrendEvent, CornerTrends.TrendEvent>? {
        // Dry visits only, as on the web: with fewer than two there is no compare.
        val indexes = trendIndexes(trends, corner).filter { CornerTrends.isDry(trends.events[it].conditions) }
        if (indexes.size < 2) return null
        val latest = indexes.last()
        val best = indexes.firstOrNull { corner.visits[it]?.timeMs == corner.bestTimeMs }
            ?: indexes.minByOrNull { corner.visits[it]?.timeMs ?: Int.MAX_VALUE }
            ?: return null
        val other = if (best == latest) indexes.first() else best
        return trends.events[other] to trends.events[latest]
    }

    /** "Feb 14, 2026 against Mar 28, 2026". */
    fun compareCaption(pair: Pair<CornerTrends.TrendEvent, CornerTrends.TrendEvent>): String =
        "${EventDates.fmtDate(pair.first.startDate)} against ${EventDates.fmtDate(pair.second.startDate)}"

    /** The reference line as the map's samples; null when it is missing or malformed. */
    fun lineSamples(line: CornerTrends.Line?): List<TraceSample>? {
        if (line == null || line.points.size != line.distanceM.size) return null
        if (line.points.any { it.size < 2 }) return null
        // No speed on this line: geometry only, so the map draws it without the ramp.
        return line.points.map { TraceSample(it[0], it[1], 0.0) }
    }

    /**
     * A corner's `start_m`–`end_m` as indexes into the line: from the last
     * point at or before the entry to the first at or after the exit, so the
     * mark never falls short of the corner on a sparse line.
     */
    fun spanIndexes(line: CornerTrends.Line, corner: CornerTrends.Corner): IntRange? {
        val d = line.distanceM
        if (d.isEmpty()) return null
        val from = d.indexOfLast { it <= corner.startM }.coerceAtLeast(0)
        val to = d.indexOfFirst { it >= corner.endM }.let { if (it < 0) d.size - 1 else it }
        return if (to < from) null else from..to
    }

    /** The whole card for TalkBack, which gets it as one element. */
    fun spoken(trends: CornerTrends, units: UnitSystem, openCorner: Int?): String = buildString {
        append(TITLE)
        shownCar(trends)?.let { append(", $it") }
        append(". ")
        if (trends.corners.isEmpty()) {
            append(emptyText(trends))
            return@buildString
        }
        gainedLine(trends)?.let { append("Most gained: ${sayable(it)}. ") }
        leftLine(trends)?.let { append("Most left: ${sayable(it)}. ") }
        for (corner in trends.corners) {
            append("${label(corner)}: minimum speed ${sayable(speedLine(trends, corner, units))}, ")
            append("time ${sayable(timeLine(trends, corner))}, ")
            append(
                when (val gap = gapText(corner)) {
                    "best" -> "the latest is your best"
                    "—" -> "no gap to a best yet"
                    else -> "${sayable(gap)} off your best"
                },
            )
            append(". ")
            if (corner.n == openCorner) {
                trends.events.forEachIndexed { i, event ->
                    append(sayable(visitLine(event, corner.visits.getOrNull(i), units)))
                    append(". ")
                }
            }
        }
        append(sayable(footer(trends)))
        append(". ")
        if (hasWet(trends)) append("$WET_NOTE ")
        append(NUMBERS_NOTE)
    }

    private fun sayable(text: String): String = text
        .replace(" → ", " to ")
        .replace(" · ", ", ")
        .replace("−", "minus ")
        .replace("+", "plus ")
        .replace(Regex("(\\d) s\\b"), "\$1 seconds")
}

/**
 * **Corners** on the track page (NS-59): the server's corner trend for one car
 * — the headline pair, a row per corner with its first and latest minimum speed
 * and time and a trend line, the car picker, and a row's visits with *Compare
 * these laps* — in the web panel's place, under the best-lap chart.
 *
 * **Collapsed by default**, as the web's `<details>` is and as the setup
 * notebook is on the event page: a dozen rows of figures would otherwise sit
 * between the chart and the events on every visit. Closed, it is its title and
 * one line saying what is inside ([CornerTrendsText.summary]). Whether it is
 * open is [TrackModel.cornersExpanded], so picking a car or coming back from
 * the compare finds it as it was left, and a fresh visit finds it closed.
 *
 * A free account, or a 402, gets [TEProLocked] in place and no request; under
 * two usable events it is [TEEmpty]. The caller leaves the card out of a
 * coach's read-only view altogether: corner trends are not shared.
 *
 * The card is **one accessibility element** (the NS-34 rule): its rows would be
 * dozens of bare numbers to swipe through, so it reads as one description and
 * each row, each car and the compare are named custom actions.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CornersCard(
    model: TrackModel,
    canView: Boolean,
    onSubscribe: () -> Unit,
    /** Opens the two-lap compare on these two laps, by lap id. */
    onCompare: (lapA: Int, lapB: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = TrackTheme.colors
    val units = LocalUnitSystem.current

    if (!canView || model.cornersLocked) {
        TEProLocked(
            title = CornerTrendsText.PRO_TITLE,
            blurb = CornerTrendsText.PRO_BLURB,
            onSubscribe = onSubscribe,
            modifier = modifier,
        )
        return
    }

    // Asked once, when the card first appears for an account that may see it.
    // An error stays an error until *Try again*: scrolling the card off and
    // back is not a retry.
    LaunchedEffect(canView) {
        if (model.cornerTrends == null && !model.cornersLoading && model.cornersError == null) model.loadCorners()
    }

    val trends = model.cornerTrends
    if (trends == null) {
        TrackCard(modifier.fillMaxWidth().semantics { testTag = "cornersCard" }) {
            TESectionHeader(CornerTrendsText.TITLE)
            val error = model.cornersError
            if (error != null) {
                TEErrorBanner(error, Modifier.padding(top = 8.dp))
                TERetryButton(onClick = model::loadCorners, modifier = Modifier.padding(top = 8.dp))
            } else {
                Text(
                    "Loading corner trends…",
                    style = TrackTheme.typography.sm,
                    color = colors.textMuted,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
        return
    }

    val expanded = model.cornersExpanded
    val open = trends.corners.firstOrNull { it.n == model.openCorner }.takeIf { expanded }
    val pair = open?.let { CornerTrendsText.comparePair(trends, it) }
    val otherCars = if (trends.vehicles.size > 1) trends.vehicles.filter { it.vehicleId != trends.vehicleId } else emptyList()

    TrackCard(
        modifier
            .fillMaxWidth()
            .clearAndSetSemantics {
                testTag = "cornersCard"
                stateDescription = if (expanded) "Expanded" else "Collapsed"
                if (!expanded) {
                    contentDescription = CornerTrendsText.spokenClosed(trends)
                    customActions = listOf(
                        CustomAccessibilityAction(CornerTrendsText.SHOW) { model.toggleCorners(); true },
                    )
                    return@clearAndSetSemantics
                }
                contentDescription = CornerTrendsText.spoken(trends, units, model.openCorner) +
                    (model.cornersError?.let { " $it" } ?: "")
                customActions = buildList {
                    add(CustomAccessibilityAction(CornerTrendsText.HIDE) { model.toggleCorners(); true })
                    for (corner in trends.corners) {
                        val name = CornerTrendsText.label(corner)
                        val verb = if (corner.n == model.openCorner) "Hide" else "Show"
                        add(CustomAccessibilityAction("$verb $name by event") { model.toggleCorner(corner.n); true })
                    }
                    if (pair != null) {
                        add(
                            CustomAccessibilityAction(
                                "${CornerTrendsText.COMPARE}: ${CornerTrendsText.compareCaption(pair)}",
                            ) {
                                onCompare(pair.first.lapId, pair.second.lapId)
                                true
                            },
                        )
                    }
                    for (vehicle in otherCars) {
                        add(
                            CustomAccessibilityAction("Show ${CornerTrendsText.carName(vehicle)}") {
                                model.pickCornerCar(vehicle)
                                true
                            },
                        )
                    }
                    if (model.cornersError != null) {
                        add(CustomAccessibilityAction("Try again") { model.loadCorners(); true })
                    }
                }
            },
    ) {
        CornersToggle(CornerTrendsText.summary(trends), expanded, model::toggleCorners)
        if (!expanded) return@TrackCard

        if (trends.vehicles.size > 1) {
            FlowRow(
                modifier = Modifier.padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (vehicle in trends.vehicles) {
                    FilterChip(
                        selected = vehicle.vehicleId == trends.vehicleId,
                        onClick = { model.pickCornerCar(vehicle) },
                        label = { Text(CornerTrendsText.carName(vehicle), style = TrackTheme.typography.xs) },
                    )
                }
            }
        }

        // Another car's trend that would not load: the one on show is still
        // true, so it stays, with the reason and the one way to retry.
        model.cornersError?.let { error ->
            TEErrorBanner(error, Modifier.padding(top = 8.dp))
            TERetryButton(onClick = model::loadCorners, modifier = Modifier.padding(top = 8.dp))
        }

        if (trends.corners.isEmpty()) {
            TEEmpty(CornerTrendsText.emptyText(trends), modifier = Modifier.padding(top = 4.dp))
            return@TrackCard
        }

        CornerTrendsText.gainedLine(trends)?.let { HeadlineRow("Most gained", it, colors.positive) }
        CornerTrendsText.leftLine(trends)?.let { HeadlineRow("Most left", it, colors.textStrong) }

        val samples = remember(trends.line) { CornerTrendsText.lineSamples(trends.line) }
        val line = trends.line
        if (samples != null && line != null) {
            TrackMap(
                trace = samples,
                modifier = Modifier.padding(top = 10.dp),
                height = 160.dp,
                span = open?.let { CornerTrendsText.spanIndexes(line, it) },
                ramp = false,
            )
        }

        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            for (corner in trends.corners) {
                val isOpen = corner.n == model.openCorner
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { model.toggleCorner(corner.n) }
                        .padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        CornerTrendsText.label(corner),
                        style = TrackTheme.typography.bodyStrong,
                        color = if (isOpen) colors.accentInk else colors.textStrong,
                        modifier = Modifier.width(36.dp),
                    )
                    Column(Modifier.weight(1f)) {
                        Text(
                            CornerTrendsText.speedLine(trends, corner, units),
                            style = TrackTheme.typography.sm,
                            color = colors.textBody,
                        )
                        Text(
                            CornerTrendsText.timeLine(trends, corner),
                            style = TrackTheme.typography.xs,
                            color = colors.textMuted,
                        )
                    }
                    // Slower plotted higher and the best visit dotted — the
                    // session strip's rule, which is this chart's too.
                    LapSparkline(CornerTrendsText.trendTimes(trends, corner), Modifier.size(width = 56.dp, height = 24.dp))
                    val gap = CornerTrendsText.gapText(corner)
                    Text(
                        gap,
                        style = TrackTheme.typography.sm,
                        color = if (gap == "best") colors.positive else colors.textMuted,
                        textAlign = TextAlign.End,
                        modifier = Modifier.width(64.dp),
                    )
                }
                if (isOpen) {
                    Column(Modifier.padding(start = 44.dp, bottom = 6.dp)) {
                        trends.events.forEachIndexed { i, event ->
                            Text(
                                CornerTrendsText.visitLine(event, corner.visits.getOrNull(i), units),
                                style = TrackTheme.typography.xs,
                                color = colors.textMuted,
                                modifier = Modifier.padding(vertical = 1.dp),
                            )
                        }
                        if (pair != null) {
                            TextButton(onClick = { onCompare(pair.first.lapId, pair.second.lapId) }) {
                                Column {
                                    Text(
                                        CornerTrendsText.COMPARE,
                                        style = TrackTheme.typography.sm,
                                        color = colors.accentInk,
                                    )
                                    Text(
                                        CornerTrendsText.compareCaption(pair),
                                        style = TrackTheme.typography.xxs,
                                        color = colors.textFaint,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        Text(
            CornerTrendsText.footer(trends),
            style = TrackTheme.typography.xs,
            color = colors.textMuted,
            modifier = Modifier.padding(top = 8.dp),
        )
        if (CornerTrendsText.hasWet(trends)) {
            Text(CornerTrendsText.WET_NOTE, style = TrackTheme.typography.xs, color = colors.textFaint)
        }
        Text(CornerTrendsText.NUMBERS_NOTE, style = TrackTheme.typography.xs, color = colors.textFaint)
    }
}

/**
 * The header the card collapses to: the title, what is inside, and Show / Hide
 * — the setup notebook's toggle. The card speaks for it to TalkBack (it is one
 * element, with Show / Hide as a named action), so this is the touch target.
 */
@Composable
private fun CornersToggle(summary: String, expanded: Boolean, onToggle: () -> Unit) {
    val colors = TrackTheme.colors
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(
                role = Role.Button,
                onClickLabel = if (expanded) CornerTrendsText.HIDE else CornerTrendsText.SHOW,
            ) { onToggle() },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            TESectionHeader(CornerTrendsText.TITLE)
            Text(summary, style = TrackTheme.typography.xs, color = colors.textMuted)
        }
        Text(
            if (expanded) "Hide ▴" else "Show ▾",
            style = TrackTheme.typography.sm,
            color = colors.accentInk,
            modifier = Modifier.padding(start = 8.dp),
        )
    }
}

@Composable
private fun HeadlineRow(label: String, value: String, valueColor: androidx.compose.ui.graphics.Color) {
    Row(
        modifier = Modifier.padding(top = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        Text(label, style = TrackTheme.typography.sm, color = TrackTheme.colors.textMuted)
        Text(value, style = TrackTheme.typography.bodyStrong, color = valueColor)
    }
}
