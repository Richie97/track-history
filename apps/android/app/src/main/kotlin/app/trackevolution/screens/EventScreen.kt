package app.trackevolution.screens

import app.trackevolution.ai.AICoachAccess
import app.trackevolution.ai.AICoachButton
import app.trackevolution.ai.AICoachChat
import app.trackevolution.ai.AICoachHost
import app.trackevolution.core.AICoach

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.VerticalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import app.trackevolution.core.ChannelGraphs
import app.trackevolution.core.Costs
import app.trackevolution.core.EventDates
import app.trackevolution.core.Comments
import app.trackevolution.core.LapTime
import app.trackevolution.core.Limits
import app.trackevolution.core.SessionConditions
import app.trackevolution.core.Units
import app.trackevolution.core.heartrate.HeartTraces
import app.trackevolution.core.model.ChecklistItem
import app.trackevolution.core.model.EventHeartRate
import app.trackevolution.core.model.ItemShareKind
import app.trackevolution.core.model.Lap
import app.trackevolution.core.model.Session
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.heartrate.HeartRateLine
import app.trackevolution.heartrate.HeartRateNote
import app.trackevolution.heartrate.LoadsHeartRate
import app.trackevolution.heartrate.LocalHeartRate
import app.trackevolution.core.TraceSample
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.LocalLayoutMetrics
import app.trackevolution.ui.LocalUnitSystem
import app.trackevolution.ui.PaneWidth
import app.trackevolution.ui.fmtCount
import app.trackevolution.ui.TEConfirmDialog
import app.trackevolution.ui.SessionStatsStrip
import app.trackevolution.ui.TEEmpty
import app.trackevolution.ui.TEErrorBanner
import app.trackevolution.ui.TELoadable
import app.trackevolution.ui.TEMeta
import app.trackevolution.ui.TESectionHeader
import app.trackevolution.ui.TEStatRow
import app.trackevolution.ui.charts.LimitLegend
import app.trackevolution.ui.charts.TrackMap
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme

/**
 * One event: its sessions, laps, prep checklist and best-lap trace (NS-26).
 *
 * The per-day **setup notebook** is here since NS-40 (`SetupNotebookCard`): a
 * sheet is filled in at the car, between sessions, so it belongs on the phone,
 * with the tire-pressure loop under it. **Video** and
 * `.vbo` import are here, though: a PDR or GoPro clip is already on the phone
 * that shot or received it, which is the argument NS-30 made for iOS, and
 * Porsche's Track Precision app exports its `.vbo` and `.csv` on the phone too. The card
 * below opens the chooser; the review that follows is the recorder's.
 */
@Composable
fun EventScreen(
    model: EventModel,
    checklistTemplate: List<String>,
    onEdit: (Int) -> Unit,
    onOpenTrack: (Int) -> Unit,
    onRecord: (Int) -> Unit,
    onImport: (Int) -> Unit,
    onDeleted: () -> Unit,
    recorderAvailable: Boolean,
    modifier: Modifier = Modifier,
    /**
     * Whether the account gets the Pro half of the channel panel (#264). The
     * server has already stripped what a free account may not see; this only
     * decides whether the panel draws its derived views and its upsell.
     */
    canViewChannels: Boolean = true,
    onSubscribe: () -> Unit = {},
    /** A lap row was tapped (#268): `(sessionId, lapId)`. */
    onOpenLap: (Int, Int) -> Unit = { _, _ -> },
    /** A session's *Compare laps* below expanded width — the overlay as a destination. */
    onCompareLaps: (Int) -> Unit = {},
    /**
     * A student's event, read by their coach (NS-38): no write control, no
     * recorder or import door, no checklist (it is not shared). The page is
     * otherwise the owner's own, which is the point of reusing it.
     */
    readOnly: Boolean = false,
    /** Whether the account gets the setup notebook (`Entitlement.canUseSetups`, NS-40). */
    canUseSetups: Boolean = false,
    /**
     * A day's setup form (NS-40): `(day, startFrom)` — [SetupSheet] null opens
     * the day's own sheet or the copy-forward prefill; non-null is the pressure
     * loop's next-day sheet with its suggested colds.
     */
    onOpenSetup: (Int, SetupSheet?) -> Unit = { _, _ -> },
    /** The event's car, where its baseline setup is kept (NS-61). */
    onOpenCar: (Int) -> Unit = {},
    /**
     * Coach comments on this event's sessions (NS-52) — the one thing a coach
     * writes in a student's logbook, so it is shown whatever [readOnly] says.
     * Null shows none (a shared item, a test that doesn't care).
     */
    comments: CommentsModel? = null,
    /** A coach who stops coaching from a comment leaves the logbook. */
    onCommentsGone: () -> Unit = {},
    /** The student's name, for a coach's "Only you and … see what you write here." */
    studentName: String? = null,
    /**
     * Opens a session's best-lap trace on a real map (NS-53), by session id.
     * Null draws no expand control — the shared-item page has none.
     */
    onOpenMap: ((Int) -> Unit)? = null,
    /**
     * The AI Coach (#320): a session's *Debrief*, the event's *Next time*, and
     * the conversation — a sheet, or the analysis column's place at expanded
     * width. Null offers none of it: a read-only page, a shared item, a live
     * recording.
     */
    aiCoach: AICoachAccess? = null,
    /** The last request failed at the network level: the AI Coach's doors say "needs a connection". */
    offline: Boolean = false,
) {
    val colors = TrackTheme.colors
    val listState = rememberLazyListState()
    LaunchedEffect(comments) { comments?.load() }
    // Once a thread is on screen, it has been read.
    LaunchedEffect(comments?.data) { if (comments?.data != null) comments.markSeen() }
    var confirmDeleteEvent by remember { mutableStateOf(false) }
    var confirmDeleteSession by remember { mutableStateOf<Int?>(null) }
    // The session whose heart rate is about to be deleted (NS-63).
    var confirmDeleteHeartRate by remember { mutableStateOf<Int?>(null) }
    // Which item's share dialog is open (NS-48) — by id, saveable, so a
    // rotation reopens the same dialog (which re-asks, and gets the same link).
    var sharingEvent by rememberSaveable { mutableStateOf(false) }
    var sharingSession by rememberSaveable { mutableStateOf<Int?>(null) }

    // Two columns, and which session the right one is showing (NS-34 ticket 3).
    //
    // Just under half, with a floor and a ceiling — the floor is what a track map
    // over a stack of channel charts needs before it stops being readable, the
    // ceiling stops the page being squeezed on a very wide window. Measured
    // against this page's own column rather than the window's class: a tablet in
    // portrait is an expanded window whose detail pane has no room for two.
    val analysisWidth = LocalLayoutMetrics.current.sideColumnWidth(0.46f, 380.dp, 620.dp)
    val twoColumn = analysisWidth != null
    var selectedSessionId by rememberSaveable { mutableStateOf<Int?>(null) }

    // Read on every arrival, not only the first: back from a pushed page that
    // wrote to this event (a day's setup form, NS-61) it shows what was saved.
    // A refresh that fails over real content leaves the content.
    LaunchedEffect(Unit) { model.load() }
    LoadsHeartRate(model)
    val heartRate = LocalHeartRate.current
    // The notebook names its part references from the garage, and the loop
    // reads the car's target hot pressure there.
    LaunchedEffect(canUseSetups, readOnly) { if (canUseSetups && !readOnly) model.loadGarage() }
    LaunchedEffect(model.isDeleted) { if (model.isDeleted) onDeleted() }

    TELoadable(state = model.state, onRetry = model::load, modifier = modifier) {
        val detail = model.detail ?: return@TELoadable
        val event = detail.event

        // The best lap's session, ready to read: analysis is there the moment the
        // page opens rather than an empty column asking to be filled.
        LaunchedEffect(detail.sessions.map { it.id }) {
            if (selectedSessionId == null) {
                selectedSessionId = defaultChannelSession(detail.sessions)?.id
            }
        }

        val page = @Composable {
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(vertical = 12.dp),
        ) {
            item("head") {
                Column {
                    Text(
                        event.trackName,
                        style = TrackTheme.typography.h1,
                        color = colors.textStrong,
                        modifier = Modifier.clickable { onOpenTrack(event.trackId) },
                    )
                    TEMeta(
                        listOf(
                            EventDates.fmtDate(event.startDate),
                            event.club,
                            event.runGroup,
                            event.car,
                            event.conditions?.rawValue,
                        ),
                    )
                    if (EventDates.isUpcoming(event.startDate)) {
                        Text(
                            "${EventDates.fmtCountdown(event.startDate)} — " + if (readOnly) {
                                "sessions show up here once they're logged."
                            } else {
                                "log sessions here once you're back from the track."
                            },
                            style = TrackTheme.typography.sm,
                            color = colors.accentInk,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                    }
                }
            }

            item("tiles") {
                Column {
                    TEStatRow(
                        listOfNotNull(
                            "Best time" to LapTime.fmtMs(event.bestMs),
                            "Days" to EventDates.fmtDays(event.days),
                            "Laps" to event.lapCount.toString(),
                            "Consistency" to LapTime.fmtConsistency(event.consistency),
                            // What the day cost (#147, NS-40) — one event's own
                            // total is free; the roll-ups across events are Pro.
                            // Hidden for a coach, whose view sends the items null.
                            event.costCents?.let { "Cost" to (Costs.fmtSpend(it) ?: "") },
                        ),
                    )
                    costBreakdown(event)?.let {
                        Text(
                            it,
                            style = TrackTheme.typography.xs,
                            color = colors.textMuted,
                            modifier = Modifier.padding(top = 6.dp).testTag("costBreakdown"),
                        )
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

            event.notes?.takeIf { it.isNotBlank() }?.let { notes ->
                item("notes") {
                    TrackCard(Modifier.fillMaxWidth()) {
                        Text(notes, style = TrackTheme.typography.sm, color = colors.textStrong)
                    }
                }
            }

            if (!readOnly) item("actions") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = { onEdit(model.eventId) }) {
                        Text("Edit event", style = TrackTheme.typography.sm, color = colors.accentInk)
                    }
                    // Share one track day as a public link (NS-48). Free.
                    TextButton(onClick = { sharingEvent = true }, modifier = Modifier.testTag("shareEvent")) {
                        Text("Share…", style = TrackTheme.typography.sm, color = colors.accentInk)
                    }
                    TextButton(onClick = { confirmDeleteEvent = true }) {
                        Text("Delete event", style = TrackTheme.typography.sm, color = colors.danger)
                    }
                }
            }

            // The AI Coach's *What should I work on next time?* (#320): an event
            // with laps that the server knows by id.
            val nextTime = aiCoach?.takeIf { event.lapCount > 0 }
                ?.let { AICoach.coachContext("event", eventId = event.id, trackId = event.trackId) }
            if (aiCoach != null && nextTime != null && !readOnly) item("ai-coach-event") {
                AICoachButton("event", offline, onClick = {
                    aiCoach.start(
                        AICoachChat.Opening(
                            entry = "event",
                            context = nextTime,
                            subtitle = "${event.trackName} — next time",
                            save = { reply -> model.keepCoachReply(null, reply) },
                        ),
                    )
                })
            }

            // The checklist is for prep, so it appears while there is still prep
            // to do — or once one exists, however far past the event is.
            if (!readOnly && (EventDates.isUpcoming(event.startDate) || !event.checklist.isNullOrEmpty())) {
                item("checklist") {
                    ChecklistCard(
                        items = event.checklist.orEmpty(),
                        template = checklistTemplate,
                        onChange = model::setChecklist,
                    )
                }
            }

            // At expanded width the trace moves to the analysis column, so the map
            // and the charts of the session being read are in one eyeline — which
            // is the whole point of that column.
            bestLapTrace(detail.sessions).takeIf { !twoColumn }?.let { traced ->
                item("trace") {
                    Column {
                        TESectionHeader("Best lap trace", detail = "brighter is faster")
                        Text(
                            LapTime.fmtMs(traced.lapMs),
                            style = TrackTheme.typography.lapTime,
                            color = colors.textStrong,
                            modifier = Modifier.padding(vertical = 4.dp),
                        )
                        TrackMap(
                            trace = traced.trace,
                            markers = traced.markers,
                            pins = sessionCommentPins(comments, traced.session),
                            onExpand = traced.session?.let { s -> onOpenMap?.let { open -> { open(s.id) } } },
                        )
                        LimitLegend(traced.markers, Modifier.padding(top = 6.dp))
                    }
                }
            }

            // The setup notebook (NS-40), above the sessions as on the web. Not
            // shared with a coach (NS-38), so a read-only page has none.
            if (!readOnly) item("setups") {
                val vehicle = model.garage?.firstOrNull { it.id == event.vehicleId }
                // Collapsed by default, as on the web; saveable so the round
                // trip to the setup form, a rotation or a fold keeps it open.
                var notebookOpen by rememberSaveable { mutableStateOf(false) }
                SetupNotebookCard(
                    event = event,
                    setups = detail.setups,
                    baseline = detail.setupBaseline,
                    sessions = detail.sessions,
                    parts = vehicle?.parts.orEmpty(),
                    targetHotPsi = vehicle?.targetHotPsi,
                    units = LocalUnitSystem.current,
                    pro = canUseSetups,
                    expanded = notebookOpen,
                    onToggle = { notebookOpen = !notebookOpen },
                    onSubscribe = onSubscribe,
                    onOpenDay = { day -> onOpenSetup(day, null) },
                    onOpenCar = event.vehicleId?.let { id -> { onOpenCar(id) } },
                    onRecordHots = { day, sheet -> model.saveSetup(day, sheet) },
                    onSetNextCold = { day, sheet -> onOpenSetup(day, sheet) },
                )
            }

            item("sessions-header") { TESectionHeader("Sessions") }

            if (detail.sessions.isEmpty()) {
                item("sessions-empty") { TEEmpty("No sessions recorded yet.") }
            } else {
                detail.sessions.forEach { session ->
                    item("session-${session.id}") {
                        SessionCard(
                            session = session,
                            onDelete = { confirmDeleteSession = session.id },
                            onAddLaps = { model.appendLaps(session.id, it) },
                            onDeleteLap = model::deleteLap,
                            // At expanded width the panel is the column beside
                            // this, so the card offers a way to *select* it
                            // rather than drawing a second copy inline.
                            channelsInColumn = twoColumn,
                            selected = twoColumn && selectedSessionId == session.id,
                            onSelect = { selectedSessionId = session.id },
                            pro = canViewChannels,
                            onSubscribe = onSubscribe,
                            onOpenLap = { lapId -> onOpenLap(session.id, lapId) },
                            onCompare = { onCompareLaps(session.id) },
                            onSave = { label, notes -> model.updateSession(session.id, label, notes) },
                            onShare = { sharingSession = session.id },
                            heart = model.heart,
                            onDeleteHeartRate = { confirmDeleteHeartRate = session.id },
                            readOnly = readOnly,
                            // The AI Coach's session debrief (#320): a session
                            // with laps that the server knows by id.
                            onDebrief = aiCoach?.takeIf { session.laps.isNotEmpty() }?.let { access ->
                                AICoach.coachContext("session", eventId = event.id, sessionId = session.id)?.let { ctx ->
                                    {
                                        access.start(
                                            AICoachChat.Opening(
                                                entry = "session",
                                                context = ctx,
                                                subtitle = session.label ?: "Session debrief",
                                                save = { reply -> model.keepCoachReply(session.id, reply) },
                                            ),
                                        )
                                    }
                                }
                            },
                            aiOffline = offline,
                            lapComments = comments?.counts?.byLap.orEmpty(),
                            commentsSlot = comments?.let { c ->
                                {
                                    SessionComments(
                                        session = session,
                                        model = c,
                                        onGone = onCommentsGone,
                                        studentName = studentName,
                                    )
                                }
                            },
                        )
                    }
                }
            }

            if (!readOnly) item("add-session") {
                AddSessionCard(
                    recorderAvailable = recorderAvailable,
                    onRecord = { onRecord(model.eventId) },
                    onImport = { onImport(model.eventId) },
                    onAdd = { label, notes, laps -> model.addSession(label, notes, laps) },
                )
            }
        }
        }

        // At expanded width an open AI Coach takes the analysis column's place
        // (#320) — the page it talks about stays beside it; below, a sheet.
        if (analysisWidth != null && aiCoach?.chat?.opening != null) {
            AICoachHost(aiCoach, sideWidth = analysisWidth) { page() }
        } else if (analysisWidth != null) {
            Row(Modifier.fillMaxSize()) {
                PaneWidth(Modifier.weight(1f)) { page() }
                VerticalDivider(color = colors.borderHairline)
                PaneWidth(Modifier.width(analysisWidth)) {
                    AnalysisColumn(
                        sessions = detail.sessions,
                        selectedSessionId = selectedSessionId,
                        pro = canViewChannels,
                        onSubscribe = onSubscribe,
                        comments = comments,
                        onOpenMap = onOpenMap,
                        heart = model.heart,
                    )
                }
            }
        } else {
            AICoachHost(aiCoach, sideWidth = null) { page() }
        }
    }

    if (confirmDeleteEvent) {
        TEConfirmDialog(
            text = "Delete this event and all its sessions/laps?",
            confirm = "Delete",
            onConfirm = { confirmDeleteEvent = false; model.deleteEvent() },
            onDismiss = { confirmDeleteEvent = false },
        )
    }

    // The open dialog follows the saveable choice, so a recreate reopens it.
    val shareTarget = when {
        readOnly -> null
        sharingEvent -> ItemShareTarget(ItemShareKind.EVENT, model.eventId)
        else -> sharingSession?.let { ItemShareTarget(ItemShareKind.SESSION, it) }
    }
    ItemShareHost(model.sharing, shareTarget, onDismiss = { sharingEvent = false; sharingSession = null })

    confirmDeleteSession?.let { id ->
        TEConfirmDialog(
            text = "Delete this session and its laps?",
            confirm = "Delete",
            onConfirm = { confirmDeleteSession = null; model.deleteSession(id) },
            onDismiss = { confirmDeleteSession = null },
        )
    }

    confirmDeleteHeartRate?.let { id ->
        TEConfirmDialog(
            text = "Delete this session's heart rate? Your phone won't add it again. The originals stay in " +
                "Apple Health or Health Connect.",
            confirm = "Delete heart rate",
            onConfirm = { confirmDeleteHeartRate = null; model.deleteHeartRate(id, heartRate::delete) },
            onDismiss = { confirmDeleteHeartRate = null },
        )
    }
}

/**
 * The session the analysis column opens on: the one holding the event's best lap,
 * among those that actually stored channels (NS-34 ticket 3).
 *
 * Channels only ever come from an import or a phone recording, so most sessions
 * have none and are not candidates at all. Null is an ordinary answer — an event
 * of hand-entered laps has nothing to analyse — and the column says so rather
 * than sitting empty.
 */
internal fun defaultChannelSession(sessions: List<Session>): Session? =
    sessions
        .filter { it.channels != null && it.bestLapMs != null }
        .minByOrNull { it.bestLapMs ?: Int.MAX_VALUE }

/**
 * The cost line items that were entered, "Entry fee $495 · Fuel $145" — null
 * when none was, so an uncosted day says nothing rather than "$0" (#147).
 */
internal fun costBreakdown(event: app.trackevolution.core.model.Event): String? {
    val values = listOf(event.costEntryCents, event.costFuelCents, event.costTravelCents, event.costMiscCents)
    val parts = Costs.COST_FIELDS.zip(values).mapNotNull { (field, cents) ->
        cents?.let { "${field.label} ${Costs.fmtSpend(it)}" }
    }
    return parts.takeIf { it.isNotEmpty() }?.joinToString(" · ")
}

/**
 * The session holding the event's fastest lap, and its trace.
 *
 * Ten points is `TrackMap`'s floor — below that it is a GPS glitch rather than a
 * lap, and drawing it would claim more than we know.
 */
internal fun bestLapTrace(sessions: List<Session>): TracedLap? {
    val candidate = sessions
        .filter { (it.trace?.size ?: 0) >= 10 && it.laps.isNotEmpty() }
        .minByOrNull { it.bestLapMs ?: Int.MAX_VALUE }
        ?: return null
    val best = candidate.bestLapMs ?: return null
    val trace = candidate.trace.orEmpty().map { TraceSample(x = it.x, y = it.y, v = it.v) }
    return TracedLap(trace, best, limitMarkers(candidate, trace), candidate)
}

/** The trace to draw, its lap time, and where that lap hit its limit (#188). */
internal data class TracedLap(
    val trace: List<TraceSample>,
    val lapMs: Int,
    val markers: List<Limits.Marker>,
    /** The session the trace is from — whose comments' places it pins (NS-52). */
    val session: Session? = null,
)

/**
 * Where the best lap hit its limit (#188), for the trace map.
 *
 * The stored trace is the **best lap only**, so the runs come from that lap's
 * channel entry: placing another lap's runs on it would put marks where that lap
 * never was. Other laps get the shaded bands on the channel panel's distance
 * axis instead, which is the same constraint the web works under.
 */
internal fun limitMarkers(session: Session, trace: List<TraceSample>): List<Limits.Marker> {
    val channels = session.channels?.takeIf { it.laps.isNotEmpty() } ?: return emptyList()
    val best = ChannelGraphs.matchLapsToChannels(session.laps, channels.laps)
        .filter { it.hasChannels }
        .minByOrNull { it.lap.timeMs }
        ?: return emptyList()
    return Limits.limitMarkers(channels.laps[best.chIdx], channels.dStepM, trace)
}

@Composable
private fun ChecklistCard(
    items: List<ChecklistItem>,
    template: List<String>,
    onChange: (List<ChecklistItem>) -> Unit,
) {
    val colors = TrackTheme.colors
    var draft by rememberSaveable { mutableStateOf("") }

    TrackCard(Modifier.fillMaxWidth()) {
        TESectionHeader(
            "Prep checklist",
            detail = if (items.isEmpty()) null else "${items.count { it.done }}/${items.size}",
        )

        if (items.isEmpty()) {
            // The button alone, as on the web and iOS: the add field below
            // already says the list is there to fill. Quiet — the outlined
            // secondary style — like iOS's.
            OutlinedButton(
                onClick = { onChange(template.map { ChecklistItem(text = it, done = false) }) },
                border = BorderStroke(1.dp, colors.borderHairline),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = colors.surfaceCard,
                    contentColor = colors.textStrong,
                ),
                modifier = Modifier.padding(vertical = 6.dp).testTag("useChecklistTemplate"),
            ) {
                Text(
                    // The wording follows whose list it is: a user who edited
                    // the template in Settings is starting from *theirs*.
                    if (template == app.trackevolution.core.EventDates.DEFAULT_CHECKLIST) {
                        "Use default list"
                    } else {
                        "Use my list"
                    },
                    style = TrackTheme.typography.bodyStrong,
                )
            }
        } else {
            items.forEachIndexed { index, item ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(
                        checked = item.done,
                        onCheckedChange = { checked ->
                            onChange(items.toMutableList().also { it[index] = item.copy(done = checked) })
                        },
                        colors = CheckboxDefaults.colors(
                            checkedColor = colors.accent,
                            checkmarkColor = colors.accentInk,
                        ),
                    )
                    Text(
                        item.text,
                        style = TrackTheme.typography.sm,
                        color = if (item.done) colors.textMuted else colors.textStrong,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = { onChange(items.filterIndexed { i, _ -> i != index }) }) {
                        Text("✕", style = TrackTheme.typography.sm, color = colors.textFaint)
                    }
                }
            }
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = draft,
                onValueChange = { if (it.length <= 200) draft = it },
                placeholder = { Text("Add item…", style = TrackTheme.typography.sm) },
                singleLine = true,
                modifier = Modifier.weight(1f),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            )
            TextButton(
                enabled = draft.isNotBlank(),
                onClick = {
                    onChange(items + ChecklistItem(text = draft.trim(), done = false))
                    draft = ""
                },
            ) {
                Text("Add", style = TrackTheme.typography.sm, color = colors.accentInk)
            }
        }
    }
}

@Composable
private fun SessionCard(
    session: Session,
    onDelete: () -> Unit,
    onAddLaps: (List<Int>) -> Unit,
    onDeleteLap: (Int) -> Unit,
    /** Whether the channel panel lives in the analysis column rather than here. */
    channelsInColumn: Boolean = false,
    selected: Boolean = false,
    onSelect: () -> Unit = {},
    pro: Boolean = true,
    onSubscribe: () -> Unit = {},
    onOpenLap: (Int) -> Unit = {},
    onCompare: () -> Unit = {},
    /** A session's label and notes edited after the fact (NS-40): `(label, notes)`. */
    onSave: (String?, String?) -> Unit = { _, _ -> },
    /** *Share…* (NS-48): opens the session's share dialog. */
    onShare: () -> Unit = {},
    readOnly: Boolean = false,
    /** Each lap's coach-comment count (NS-52), by lap id. */
    lapComments: Map<Int, Comments.Count> = emptyMap(),
    /** The session's comments block (NS-52), under its laps. */
    commentsSlot: (@Composable () -> Unit)? = null,
    /** The AI Coach's *Debrief this session* (#320); null offers none. */
    onDebrief: (() -> Unit)? = null,
    aiOffline: Boolean = false,
    /** The driver's heart rate by lap id (NS-63). Empty wherever it isn't shown. */
    heart: Map<Int, EventHeartRate.Lap> = emptyMap(),
    onDeleteHeartRate: () -> Unit = {},
) {
    val colors = TrackTheme.colors
    var lapDraft by rememberSaveable(session.id) { mutableStateOf("") }
    // The edit form's typing is saveable, so a rotation or the system killing
    // the app in the background keeps it.
    var editing by rememberSaveable(session.id) { mutableStateOf(false) }
    var labelDraft by rememberSaveable(session.id) { mutableStateOf(session.label.orEmpty()) }
    var notesDraft by rememberSaveable(session.id) { mutableStateOf(session.notes.orEmpty()) }
    val best = session.bestLapMs

    TrackCard(
        Modifier.fillMaxWidth(),
        // Marked the same way a list-pane row is (NS-34): a tint *and* a border,
        // never colour alone.
        color = if (selected) colors.accentTint else null,
        border = if (selected) colors.accent else null,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    session.label ?: "Session",
                    style = TrackTheme.typography.bodyStrong,
                    color = colors.textStrong,
                )
                Text(
                    if (session.laps.isEmpty()) {
                        "No laps"
                    } else {
                        "best ${LapTime.fmtMs(best)} · ${fmtCount(session.laps.size, "lap")}"
                    },
                    style = TrackTheme.typography.xs,
                    color = colors.textMuted,
                )
            }
            // The air this session was driven in (#191) — context for the times
            // under it, so it rides in the header as a tag rather than joining
            // the stats line. Only what this session's own recording measured:
            // the event's typed figure is on the event header and is not
            // repeated down the page.
            SessionConditions.sessionAmbientC(session)?.let { ambientC ->
                val text = SessionConditions.tempText(ambientC, Units.usUnits(LocalUnitSystem.current))
                Text(
                    text,
                    style = TrackTheme.typography.xxs,
                    color = colors.textMuted,
                    modifier = Modifier
                        .padding(end = 4.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(colors.heat.copy(alpha = 0.14f))
                        .padding(horizontal = 8.dp, vertical = 2.dp)
                        .semantics { contentDescription = "Ambient $text" },
                )
            }
            if (!readOnly) {
                TextButton(
                    onClick = {
                        if (!editing) {
                            labelDraft = session.label.orEmpty()
                            notesDraft = session.notes.orEmpty()
                        }
                        editing = !editing
                    },
                    modifier = Modifier.testTag("editSession-${session.id}"),
                ) {
                    Text("Edit", style = TrackTheme.typography.xs, color = colors.accentInk)
                }
                TextButton(onClick = onShare, modifier = Modifier.testTag("shareSession-${session.id}")) {
                    Text("Share…", style = TrackTheme.typography.xs, color = colors.accentInk)
                }
                TextButton(onClick = onDelete) {
                    Text("Delete", style = TrackTheme.typography.xs, color = colors.danger)
                }
            }
        }

        if (editing && !readOnly) {
            OutlinedTextField(
                value = labelDraft,
                onValueChange = { if (it.length <= 200) labelDraft = it },
                label = { Text("Label", style = TrackTheme.typography.xs) },
                placeholder = { Text("Session", style = TrackTheme.typography.sm) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp).testTag("sessionLabelField"),
            )
            OutlinedTextField(
                value = notesDraft,
                onValueChange = { notesDraft = it },
                label = { Text("Notes", style = TrackTheme.typography.xs) },
                placeholder = {
                    Text("What to change next session — brake later into T5…", style = TrackTheme.typography.sm)
                },
                minLines = 2,
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp).testTag("sessionNotesField"),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                Button(
                    onClick = {
                        onSave(labelDraft, notesDraft)
                        editing = false
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.accent,
                        contentColor = colors.accentContrast,
                    ),
                    modifier = Modifier.testTag("saveSession"),
                ) {
                    Text("Save", style = TrackTheme.typography.bodyStrong)
                }
                TextButton(onClick = { editing = false }) {
                    Text("Cancel", style = TrackTheme.typography.sm, color = colors.textMuted)
                }
                if (session.laps.any { it.id in heart }) {
                    TextButton(
                        onClick = onDeleteHeartRate,
                        modifier = Modifier.testTag("deleteHeartRate-${session.id}"),
                    ) {
                        Text("Delete heart rate", style = TrackTheme.typography.sm, color = colors.danger)
                    }
                }
            }
        }

        SessionStatsStrip(
            items = session.statItems(LocalUnitSystem.current, heart),
            laps = session.lapTimesMs,
            modifier = Modifier.padding(top = 8.dp),
        )
        HeartRateNote(session.id, Modifier.padding(top = 6.dp))

        session.notes?.takeIf { it.isNotBlank() }?.let {
            Text(
                it,
                style = TrackTheme.typography.sm,
                color = colors.textStrong,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        // Every lap is a row and a door (#268): its detail is where the racing
        // line and the traces live. Under the rows, an imported session offers
        // the multi-lap overlay — the analysis column at expanded width, a
        // destination of its own otherwise — rather than inlining it here,
        // which used to put the panel's chips in place of the lap list.
        session.laps.forEach { lap ->
            LapRow(
                lap = lap,
                isBest = best != null && lap.timeMs == best,
                onOpen = { onOpenLap(lap.id) },
                onDelete = if (readOnly) null else ({ onDeleteLap(lap.id) }),
                comments = lapComments[lap.id],
                heart = HeartTraces.heartText(lap, heart),
            )
        }
        val channels = session.channels
        if (channels != null && channels.laps.isNotEmpty()) {
            // At expanded width this *selects* the session the analysis column
            // shows — selecting rather than expanding is what keeps the map and
            // the charts together on the right (NS-34 ticket 3).
            TextButton(
                onClick = if (channelsInColumn) onSelect else onCompare,
                modifier = Modifier.padding(top = 4.dp).testTag("compareLaps"),
            ) {
                Text(
                    if (channelsInColumn && selected) "Comparing laps →" else "Compare laps →",
                    style = TrackTheme.typography.sm,
                    color = if (channelsInColumn && selected) colors.accentInk else colors.textMuted,
                )
            }
        }

        if (onDebrief != null && !readOnly) {
            AICoachButton("session", aiOffline, onClick = onDebrief, tag = "aiCoach-session-${session.id}")
        }

        commentsSlot?.invoke()

        if (!readOnly) Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 6.dp)) {
            OutlinedTextField(
                value = lapDraft,
                onValueChange = { lapDraft = it },
                placeholder = { Text("Add laps: 2:01.24, 2:03.1 …", style = TrackTheme.typography.xs) },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
            TextButton(
                enabled = LapTime.parseLapList(lapDraft).isNotEmpty(),
                onClick = {
                    onAddLaps(LapTime.parseLapList(lapDraft))
                    lapDraft = ""
                },
            ) {
                Text("Add", style = TrackTheme.typography.sm, color = colors.accentInk)
            }
        }
    }
}

/**
 * A lap as a row: number, time, ★ for the session's best, and a way in (#268).
 * A shared item's page (NS-48) passes no [onOpen]: its laps are rows, not doors
 * into anyone's logbook.
 */
@Composable
internal fun LapRow(
    lap: Lap,
    isBest: Boolean,
    onOpen: (() -> Unit)?,
    onDelete: (() -> Unit)?,
    /** Its coach comments (NS-52): a 💬 seen, "2 comments, 1 unread" heard. */
    comments: Comments.Count? = null,
    /** Its heart rate as worded (NS-63), "158 avg · 171 peak". */
    heart: String? = null,
) {
    val colors = TrackTheme.colors
    val label = "Lap ${lap.lapNum} · ${LapTime.fmtMs(lap.timeMs)}" + if (isBest) " ★" else ""
    // A lap with a best-lap video (NS-45) says so: a ▶ seen, "has video" heard.
    val commentText = Comments.commentCountText(comments)
    val spoken = label + (if (lap.clip != null) ", has video" else "") +
        (if (commentText.isNotEmpty()) ", $commentText" else "") +
        if (heart != null) ", heart rate $heart" else ""
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(TrackTheme.radii.sm))
            .then(if (onOpen != null) Modifier.clickable(onClick = onOpen) else Modifier)
            .padding(top = 2.dp)
            .testTag("lap-${lap.id}"),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = TrackTheme.typography.sm,
                color = colors.textStrong,
                modifier = Modifier.semantics { contentDescription = spoken },
            )
            // Already said with the lap, so only drawn here.
            heart?.let { HeartRateLine(it, Modifier.clearAndSetSemantics { }) }
        }
        if (commentText.isNotEmpty() && comments != null) {
            Text(
                "💬 ${comments.count}",
                style = TrackTheme.typography.xs,
                color = if (comments.unread > 0) colors.accentInk else colors.textFaint,
                modifier = Modifier
                    .padding(end = 6.dp)
                    .testTag("lapComments-${lap.id}")
                    .semantics { stateDescription = commentText },
            )
        }
        if (lap.clip != null) {
            Text(
                "▶",
                style = TrackTheme.typography.xs,
                color = colors.accentInk,
                modifier = Modifier.padding(end = 6.dp).testTag("lapVideo-${lap.id}").clearAndSetSemantics { },
            )
        }
        if (onOpen != null) Text("›", style = TrackTheme.typography.sm, color = colors.textFaint)
        if (onDelete != null) {
            TextButton(onClick = onDelete) {
                Text("✕", style = TrackTheme.typography.xs, color = colors.textFaint)
            }
        }
    }
}

/**
 * The one place laps get into an event, with the three ways side by side: record
 * them, pull them out of a video, or type them in.
 *
 * These used to be three stacked cards, which made "how do I add a session" a
 * question with three separate-looking answers spread down the page. Hand entry is
 * collapsed because it is the fallback of the three — and because an always-open
 * three-field form pushed the other two out of one screenful.
 */
@Composable
private fun AddSessionCard(
    recorderAvailable: Boolean,
    onRecord: () -> Unit,
    onImport: () -> Unit,
    onAdd: (String?, String?, List<Int>) -> Unit,
) {
    val colors = TrackTheme.colors
    var label by rememberSaveable { mutableStateOf("") }
    var laps by rememberSaveable { mutableStateOf("") }
    var notes by rememberSaveable { mutableStateOf("") }
    var manual by rememberSaveable { mutableStateOf(false) }
    val parsed = LapTime.parseLapList(laps)

    TrackCard(Modifier.fillMaxWidth()) {
        TESectionHeader("Add a session")

        if (recorderAvailable) {
            Text(
                "Record laps with your phone",
                style = TrackTheme.typography.bodyStrong,
                color = colors.textStrong,
                modifier = Modifier.padding(top = 8.dp),
            )
            Text(
                "Start before heading out, stow the phone, stop back in the paddock — laps are timed from GPS.",
                style = TrackTheme.typography.xs,
                color = colors.textMuted,
                modifier = Modifier.padding(vertical = 6.dp),
            )
            Button(
                onClick = onRecord,
                colors = ButtonDefaults.buttonColors(
                    containerColor = colors.accent,
                    contentColor = colors.accentContrast,
                ),
            ) {
                Text("Start recording", style = TrackTheme.typography.bodyStrong)
            }
            HorizontalDivider(
                color = colors.borderHairline,
                modifier = Modifier.padding(vertical = 14.dp),
            )
        }

        Text(
            "Import a video or VBO",
            style = TrackTheme.typography.bodyStrong,
            color = colors.textStrong,
        )
        Text(
            "PDR, GoPro and SmartyCam video, .vbo logs and Track Precision .csv. The file stays on this device.",
            style = TrackTheme.typography.xs,
            color = colors.textMuted,
            modifier = Modifier.padding(vertical = 6.dp),
        )
        TextButton(onClick = onImport, modifier = Modifier.testTag("eventImportVideo")) {
            Text("Import video or VBO…", style = TrackTheme.typography.sm, color = colors.accentInk)
        }

        HorizontalDivider(
            color = colors.borderHairline,
            modifier = Modifier.padding(vertical = 14.dp),
        )

        Text(
            "Enter lap times by hand",
            style = TrackTheme.typography.bodyStrong,
            color = colors.textStrong,
        )
        if (!manual) {
            Text(
                "Timing sheet from the instructor, or laps off a stopwatch.",
                style = TrackTheme.typography.xs,
                color = colors.textMuted,
                modifier = Modifier.padding(vertical = 6.dp),
            )
            TextButton(onClick = { manual = true }, modifier = Modifier.testTag("eventEnterLapsByHand")) {
                Text("Enter lap times…", style = TrackTheme.typography.sm, color = colors.accentInk)
            }
        } else {
            OutlinedTextField(
                value = label,
                onValueChange = { label = it },
                placeholder = { Text("Day 1 — Session 2", style = TrackTheme.typography.sm) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            )
            OutlinedTextField(
                value = laps,
                onValueChange = { laps = it },
                placeholder = { Text("2:01.24, 2:03.1 …", style = TrackTheme.typography.sm) },
                supportingText = {
                    Text(
                        "Formats: 2:01.24 · 2:01 · 121.24 (seconds)",
                        style = TrackTheme.typography.xxs,
                        color = colors.textFaint,
                    )
                },
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            )
            OutlinedTextField(
                value = notes,
                onValueChange = { notes = it },
                placeholder = {
                    Text("Traffic, tire pressures, line changes…", style = TrackTheme.typography.sm)
                },
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
            )
            Button(
                onClick = {
                    onAdd(label.ifBlank { null }, notes.ifBlank { null }, parsed)
                    label = ""; laps = ""; notes = ""; manual = false
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = colors.accent,
                    contentColor = colors.accentContrast,
                ),
                modifier = Modifier.padding(top = 8.dp),
            ) {
                Text("Add session", style = TrackTheme.typography.bodyStrong)
            }
        }
    }
}
