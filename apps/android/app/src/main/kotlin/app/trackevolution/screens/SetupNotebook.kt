package app.trackevolution.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.trackevolution.core.EventDates
import app.trackevolution.core.Garage
import app.trackevolution.core.Health
import app.trackevolution.core.Units
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.Part
import app.trackevolution.core.model.Session
import app.trackevolution.core.model.Setup
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.model.VehicleSetup
import app.trackevolution.ui.TESectionHeader
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme
import java.time.LocalDate
import kotlin.math.ceil

/**
 * The per-day setup notebook on the event page (NS-40) — the port of the web's
 * `setupNotebookHtml`, brought to the phone because a sheet is filled in at the
 * car, between sessions, with a gauge in one hand.
 *
 * Each day of the event is a row: its sheet in the driver's units, the values
 * that changed since the previous day's sheet marked (`Garage.diffSetups`
 * against `Garage.previousSheet`, so in stored units), and a door to the form —
 * *Log day N setup*, which copies the day before forward, or *Edit*. Under the
 * days, when a session recorded tire pressures, the pressure loop.
 *
 * **Collapsed by default**, as the web's `<details>` is: a weekend's sheets are a
 * screen of numbers, and the sessions under the card are what the page is mostly
 * read for. Closed, it is its header and one line saying what is inside —
 * [setupNotebookSummary], the web's summary line. Whether it is open is the
 * caller's to hold (`rememberSaveable`), so coming back from the setup form
 * finds it as it was left.
 *
 * Pro: a free account sees the card locked in place, never missing.
 */
@Composable
internal fun SetupNotebookCard(
    event: Event,
    setups: List<Setup>,
    /** The car's setup the days were resolved against (NS-61), or null. */
    baseline: VehicleSetup?,
    sessions: List<Session>,
    parts: List<Part>,
    targetHotPsi: Double?,
    units: UnitSystem,
    pro: Boolean,
    expanded: Boolean,
    onToggle: () -> Unit,
    onSubscribe: () -> Unit,
    onOpenDay: (Int) -> Unit,
    /** Opens the event's car, where the baseline is kept. Null without a car. */
    onOpenCar: (() -> Unit)? = null,
    onRecordHots: (Int, SetupSheet) -> Unit,
    onSetNextCold: (Int, SetupSheet) -> Unit,
) {
    val colors = TrackTheme.colors
    TrackCard(Modifier.fillMaxWidth().testTag("setupNotebook")) {
        NotebookToggle(
            setupNotebookSummary(pro, ownSheetCount(setups), baseline != null),
            expanded,
            onToggle,
        )
        if (expanded && !pro) {
            Text(
                "Log each day's pressures, alignment, dampers and fuel, and see what changed.",
                style = TrackTheme.typography.sm,
                color = colors.textMuted,
                modifier = Modifier.padding(top = 8.dp),
            )
            TextButton(onClick = onSubscribe, modifier = Modifier.testTag("proLocked")) {
                Text("See Track Evolution Pro", style = TrackTheme.typography.bodyStrong, color = colors.accentInk)
            }
        }
        if (expanded && pro) NotebookDays(
            event, setups, baseline, sessions, parts, targetHotPsi, units, onOpenDay, onOpenCar, onRecordHots, onSetNextCold,
        )
    }
}

/** The open card's days and, under them, the pressure loop. */
@Composable
private fun NotebookDays(
    event: Event,
    setups: List<Setup>,
    baseline: VehicleSetup?,
    sessions: List<Session>,
    parts: List<Part>,
    targetHotPsi: Double?,
    units: UnitSystem,
    onOpenDay: (Int) -> Unit,
    onOpenCar: (() -> Unit)?,
    onRecordHots: (Int, SetupSheet) -> Unit,
    onSetNextCold: (Int, SetupSheet) -> Unit,
) {
    val colors = TrackTheme.colors
    Column {
        val days = setupDays(event, setups)
        val byDay = setups.associate { it.day to it.data }
        val inherited = inheritedDays(setups)
        HorizontalDivider(color = colors.borderHairline, modifier = Modifier.padding(top = 8.dp, bottom = 10.dp))
        if (baseline != null) BaselineLine(baseline, onOpenCar)
        if ((baseline != null || setups.any { !it.inherited }) && days.size > 1) {
            Text(
                if (baseline != null) {
                    "Values marked • changed from the car's setup or the day before."
                } else {
                    "Values marked • changed from the previous day."
                },
                style = TrackTheme.typography.xs,
                color = colors.textFaint,
                modifier = Modifier.padding(bottom = 6.dp),
            )
        }
        days.forEachIndexed { index, day ->
            if (index > 0) HorizontalDivider(color = colors.borderHairline, modifier = Modifier.padding(vertical = 10.dp))
            SetupDayRow(
                day = day,
                date = if (days.size > 1 || byDay[day] != null) dayDate(event.startDate, day) else null,
                sheet = byDay[day],
                inheritedFrom = if (day in inherited) {
                    if (Garage.previousSheet(setups, day) != null) "same as the day before" else "the car's setup"
                } else {
                    null
                },
                previous = Garage.comparisonSheet(setups, baseline?.data, day),
                parts = parts,
                units = units,
                onOpen = { onOpenDay(day) },
            )
        }

        loopSession(sessions)?.let { session ->
            HorizontalDivider(color = colors.borderHairline, modifier = Modifier.padding(vertical = 12.dp))
            val day = defaultLoopDay(days, byDay)
            val sheet = byDay[day]
            val loop = Health.pressureLoop(session.channels, sheet, targetHotPsi) ?: return@let
            val nextDay = days.firstOrNull { it == day + 1 }
            PressureLoopSection(
                session = session,
                day = day,
                loop = loop,
                units = units,
                hasTarget = targetHotPsi != null,
                nextDay = nextDay,
                onRecord = { onRecordHots(day, Health.recordHotSheet(sheet, loop)) },
                onSetNext = nextDay?.let { next ->
                    // An inherited day has no notes of its own, and the *next time* line
                    // rides in today's — so it is passed as no sheet at all (NS-61).
                    { onSetNextCold(next, Health.nextDaySheet(if (next in inherited) null else byDay[next], sheet, loop)) }
                },
            )
        }
    }
}

/** "Starts from the car's setup of 12 Apr 2026 — Alignment." with its door to the car. */
@Composable
private fun BaselineLine(baseline: VehicleSetup, onOpenCar: (() -> Unit)?) {
    val colors = TrackTheme.colors
    val tail = baseline.note?.takeIf { it.isNotBlank() }?.let { " — $it" }.orEmpty()
    Column(Modifier.fillMaxWidth().padding(bottom = 6.dp).testTag("setupBaseline")) {
        Text(
            "Starts from the car's setup of ${EventDates.fmtDate(baseline.effectiveOn)}$tail. " +
                "Adjust a day for what you changed at the track.",
            style = TrackTheme.typography.xs,
            color = colors.textMuted,
        )
        if (onOpenCar != null) {
            TextButton(onClick = onOpenCar, modifier = Modifier.testTag("setupBaselineCar")) {
                Text("Open the car's setup", style = TrackTheme.typography.xs, color = colors.accentInk)
            }
        }
    }
}

/**
 * The header the card collapses to: the title, what is inside, and Show / Hide.
 * One click target, a button to TalkBack, with its state said.
 */
@Composable
private fun NotebookToggle(summary: String, expanded: Boolean, onToggle: () -> Unit) {
    val colors = TrackTheme.colors
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = if (expanded) "Hide the day sheets" else "Show the day sheets") {
                onToggle()
            }
            .semantics { stateDescription = if (expanded) "Expanded" else "Collapsed" }
            .testTag("setupNotebookToggle"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            TESectionHeader("Setup notebook")
            Text(summary, style = TrackTheme.typography.xs, color = colors.textMuted)
        }
        Text(
            (if (expanded) "Hide ▴" else "Show ▾"),
            style = TrackTheme.typography.sm,
            color = colors.accentInk,
            modifier = Modifier.padding(start = 8.dp),
        )
    }
}

@Composable
private fun SetupDayRow(
    day: Int,
    date: String?,
    sheet: SetupSheet?,
    /** "same as the day before" / "the car's setup" for a day with no sheet of its own (NS-61). */
    inheritedFrom: String?,
    previous: SetupSheet?,
    parts: List<Part>,
    units: UnitSystem,
    onOpen: () -> Unit,
) {
    val colors = TrackTheme.colors
    val changed = changedKeys(sheet, previous)
    Column(Modifier.fillMaxWidth().testTag("setupDay-$day")) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Day $day", style = TrackTheme.typography.bodyStrong, color = colors.textStrong)
            date?.let {
                Text(it, style = TrackTheme.typography.xs, color = colors.textMuted, modifier = Modifier.padding(start = 8.dp))
            }
            Text("", Modifier.weight(1f))
            TextButton(onClick = onOpen, modifier = Modifier.testTag("setupOpen-$day")) {
                Text(
                    if (sheet == null) "Log day $day setup" else if (inheritedFrom != null) "Adjust" else "Edit",
                    style = TrackTheme.typography.sm,
                    color = colors.accentInk,
                )
            }
        }
        // On a line of its own: the header row is already day, date and a button.
        if (sheet != null && inheritedFrom != null) {
            Text(inheritedFrom, style = TrackTheme.typography.xs, color = colors.textFaint)
        }
        if (sheet == null) {
            Text(
                if (previous != null) "Logging copies day ${day - 1}'s sheet forward." else "No sheet yet.",
                style = TrackTheme.typography.xs,
                color = colors.textFaint,
            )
            return@Column
        }
        for (field in Garage.SETUP_FIELDS) {
            val keys = Garage.flatKeys(field).filter { Garage.sheetValue(sheet, it) != null }
            if (keys.isEmpty()) continue
            SetupValueLine(field.label, keys, sheet, previous, changed, units)
        }
        for (ref in Garage.PART_REFS) {
            val id = Garage.partRefValue(sheet, ref.key) ?: continue
            val name = parts.firstOrNull { it.id == id }?.let { Garage.partTitle(it) } ?: "Part #$id"
            val isChanged = ref.key in changed
            Text(
                "${ref.label}: $name",
                style = TrackTheme.typography.sm,
                color = if (isChanged) colors.accentInk else colors.textStrong,
                fontWeight = if (isChanged) FontWeight.SemiBold else null,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
        sheet.notes?.takeIf { it.isNotBlank() }?.let {
            Text(it, style = TrackTheme.typography.sm, color = colors.textMuted, modifier = Modifier.padding(top = 4.dp))
        }
    }
}

/**
 * One field of a sheet on one line — "Cold  FL 26 · FR 26 · RL 24 · RR 24" — with
 * a changed value set in the accent and said as "changed from …", so the mark is
 * never colour alone.
 */
@Composable
internal fun SetupValueLine(
    label: String,
    keys: List<String>,
    sheet: SetupSheet,
    previous: SetupSheet?,
    changed: Set<String>,
    units: UnitSystem,
) {
    val colors = TrackTheme.colors
    val spoken = keys.joinToString(", ") { key ->
        val text = Garage.fmtSetupValue(key, Garage.sheetValue(sheet, key), units)
        val sub = Garage.flatLabel(key).removePrefix(label).trim()
        val was = if (key in changed) {
            " (changed from ${Garage.fmtSetupValue(key, Garage.sheetValue(previous, key), units)})"
        } else {
            ""
        }
        "$sub $text$was".trim()
    }
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = 2.dp)
            .semantics(mergeDescendants = true) { contentDescription = "$label: $spoken" },
        verticalAlignment = Alignment.Top,
    ) {
        Text(label, style = TrackTheme.typography.xs, color = colors.textMuted, modifier = Modifier.width(120.dp))
        Text(
            buildString {
                keys.forEachIndexed { i, key ->
                    if (i > 0) append(" · ")
                    val sub = Garage.flatLabel(key).removePrefix(label).trim()
                    if (sub.isNotEmpty()) append("$sub ")
                    append(Garage.fmtSetupValue(key, Garage.sheetValue(sheet, key), units))
                    if (key in changed) append(" •")
                }
            },
            style = TrackTheme.typography.sm,
            color = if (keys.any { it in changed }) colors.accentInk else colors.textStrong,
            modifier = Modifier.weight(1f),
        )
    }
}

/**
 * The tire-pressure loop (NS-40, the web's `pressureLoopHtml`): per corner the
 * sheet's cold, the session's hot, the target and the cold to start from next
 * time, with the two writes it offers — record the hots on the day's sheet, and
 * open the next day's form with the suggested colds. One accessibility element
 * whose two buttons are also named actions, the NS-34 rule for a card of
 * numbers.
 */
@Composable
private fun PressureLoopSection(
    session: Session,
    day: Int,
    loop: Health.PressureLoop,
    units: UnitSystem,
    hasTarget: Boolean,
    nextDay: Int?,
    onRecord: () -> Unit,
    onSetNext: (() -> Unit)?,
) {
    val colors = TrackTheme.colors
    val metric = Units.isMetric(units)
    val pressureField = Garage.SETUP_FIELDS.first { it.key == "tp_cold" }
    fun psi(v: Double?): String =
        if (v == null) "—" else Units.toFixed(Garage.setupToDisplay(pressureField, v, units) ?: v, if (metric) 2 else 1)
    val unit = Garage.setupUnit(pressureField, units)
    val actions = buildList {
        add(CustomAccessibilityAction("Record hot pressures on day $day") { onRecord(); true })
        if (onSetNext != null && nextDay != null) {
            add(CustomAccessibilityAction("Set day $nextDay cold pressures") { onSetNext(); true })
        }
    }
    Column(
        Modifier
            .fillMaxWidth()
            .testTag("pressureLoop")
            .semantics { customActions = actions },
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            "Tire pressures — ${session.label ?: "Session"} vs day $day",
            style = TrackTheme.typography.bodyStrong,
            color = colors.textStrong,
        )
        Text(
            "Cold from the sheet, hot from the session, and the cold to start from next time. $unit.",
            style = TrackTheme.typography.xs,
            color = colors.textMuted,
        )
        LoopRowLine("", "Cold", "Hot", "Target", "Next cold", header = true)
        loop.rows.forEach { row ->
            LoopRowLine(
                row.corner,
                psi(row.coldPsi),
                psi(row.hotPsi),
                psi(row.targetPsi),
                psi(row.suggestion?.suggestedPsi),
            )
        }
        if (!hasTarget) {
            Text(
                "Set a target hot pressure on the car's page to get a suggestion.",
                style = TrackTheme.typography.xs,
                color = colors.textFaint,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = onRecord, modifier = Modifier.testTag("loopRecord")) {
                Text("Record hot pressures", style = TrackTheme.typography.sm, color = colors.accentInk)
            }
            if (onSetNext != null && nextDay != null && loop.coldSheet != null) {
                TextButton(onClick = onSetNext, modifier = Modifier.testTag("loopNext")) {
                    Text("Set day $nextDay cold", style = TrackTheme.typography.sm, color = colors.accentInk)
                }
            }
        }
    }
}

@Composable
private fun LoopRowLine(corner: String, cold: String, hot: String, target: String, next: String, header: Boolean = false) {
    val colors = TrackTheme.colors
    val style = if (header) TrackTheme.typography.xxs else TrackTheme.typography.sm
    val color = if (header) colors.textMuted else colors.textStrong
    Row(Modifier.fillMaxWidth()) {
        Text(corner, style = style, color = colors.textMuted, modifier = Modifier.width(36.dp))
        listOf(cold, hot, target).forEach {
            Text(it, style = style, color = color, modifier = Modifier.weight(1f))
        }
        Text(next, style = style, color = if (header) color else colors.accentInk, modifier = Modifier.weight(1f))
    }
}

/**
 * What the collapsed card says it holds — the web's `<summary>` line: "Pro" for
 * a free account, else the sheet count, else what a sheet is for. iOS's
 * `SetupNotebook.summary`.
 */
internal fun setupNotebookSummary(pro: Boolean, sheetCount: Int, hasBaseline: Boolean = false): String = when {
    !pro -> "Pro"
    sheetCount > 0 -> "$sheetCount day sheet${if (sheetCount == 1) "" else "s"}"
    hasBaseline -> "the car's setup"
    else -> "pressures, alignment, dampers…"
}

/**
 * The days that arrived with no sheet of their own (NS-61): resolved by the
 * server from the car's setup or the day before. iOS's `SetupNotebook.inheritedDays`.
 */
internal fun inheritedDays(setups: List<Setup>): Set<Int> = setups.filter { it.inherited }.map { it.day }.toSet()

/**
 * How many days have a sheet of their own — what the summary counts, so a
 * weekend that only inherits does not read as two logged sheets.
 */
internal fun ownSheetCount(setups: List<Setup>): Int = setups.count { !it.inherited }

/**
 * The keys a day's sheet marks as changed: what differs from the previous day's
 * sheet, and nothing when there is no previous sheet — a first sheet is the
 * baseline, not a change, as the web's `setupSheetHtml` renders it. iOS's
 * `SetupNotebook.changedKeys`.
 */
internal fun changedKeys(sheet: SetupSheet?, previous: SetupSheet?): Set<String> =
    if (sheet == null || previous == null) emptySet()
    else Garage.diffSetups(previous, sheet).map { it.key }.toSet()

/**
 * The days a notebook has a row for: every day of the event (a fractional day
 * count rounds up, as `setupDays` does on the web), plus any day a sheet was
 * logged on beyond them.
 */
internal fun setupDays(event: Event, setups: List<Setup>): List<Int> {
    val span = maxOf(1, ceil(event.days).toInt())
    return ((1..span) + setups.map { it.day }).distinct().sorted()
}

/** A day's own date, "Sat 13 Jun". */
private fun dayDate(startDate: String, day: Int): String? =
    runCatching { EventDates.fmtDate(LocalDate.parse(startDate).plusDays((day - 1).toLong()).toString()) }.getOrNull()

/**
 * The session the loop reads: the latest one that recorded tire pressures. The
 * web lets the driver pick among sessions on the channel panel; on the phone the
 * loop sits with the notebook, and the last session out is the one the next
 * cold pressures are for.
 */
internal fun loopSession(sessions: List<Session>): Session? =
    sessions.lastOrNull { Health.hotPressures(it.channels) != null }

/**
 * The day the loop compares against: the latest day whose sheet has cold
 * pressures, else the latest day with a sheet, else day 1 — the web's
 * `defaultHealthDay`.
 */
internal fun defaultLoopDay(days: List<Int>, byDay: Map<Int, SetupSheet>): Int =
    days.lastOrNull { byDay[it]?.tpCold != null } ?: days.lastOrNull { byDay[it] != null } ?: 1
