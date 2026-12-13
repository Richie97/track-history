package app.trackevolution.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.SavedStateHandle
import app.trackevolution.core.EventDates
import app.trackevolution.core.LapTime
import app.trackevolution.core.SessionConditions
import app.trackevolution.core.Units
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.Conditions
import app.trackevolution.core.model.CornerTrends
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.Patch
import app.trackevolution.core.model.Track
import app.trackevolution.core.model.TrackPatch
import app.trackevolution.navigation.SavedState
import app.trackevolution.ui.LoadState
import app.trackevolution.ui.charts.ProgressPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * One circuit over time (NS-26): the progress chart, the goal you're chasing, the
 * course notes, and every event you've run here.
 *
 * `viewTrack` in `public/app.js` is the reference. The **setup-vs-lap-times
 * table** and the **two-event lap overlay** (`viewCompare`) stay web-only per the
 * product split, and are absent rather than stubbed. The two-lap telemetry
 * compare (`viewLapCompare`, #165) *is* here — see [CompareLapsModel]. The
 * leaderboard is **not** a section of this page any more — it is
 * [LeaderboardModel], behind a button, for the reason stated there.
 */
class TrackModel(
    private val scope: CoroutineScope,
    private val api: ApiClient,
    val trackId: Int,
    /** Keeps the Corners card's car, open row and whether it is open across process death (NS-59). */
    saved: SavedStateHandle? = null,
) {
    var state by mutableStateOf<LoadState>(LoadState.Loading)
        private set

    var track by mutableStateOf<Track?>(null)
        private set

    var allEvents by mutableStateOf<List<Event>>(emptyList())
        private set

    var writeError by mutableStateOf<String?>(null)
        private set

    /**
     * Hides events *known* to be damp, wet or mixed. Unlabelled history stays:
     * "no conditions recorded" is not the same claim as "not dry", and dropping
     * it would quietly rewrite a personal best.
     */
    var dryOnly by mutableStateOf(false)

    var goalText by mutableStateOf("")
    private var savedGoalText = ""

    var notes by mutableStateOf("")
    private var savedNotes = ""

    var savingNotes by mutableStateOf(false)
        private set

    var notesSaved by mutableStateOf(false)
        private set

    /**
     * Whether the two-lap compare is worth offering: any event here has laps.
     * Channel data can't be known from the event list — the compare screen's
     * empty state covers a track whose laps carry none, same as the web.
     */
    val hasComparableLaps: Boolean
        get() = allEvents.any { it.lapCount > 0 }

    /**
     * The share slug, read separately from the page's own load: a missing or
     * failing `/me` must not cost the user their track page, and there is nothing
     * to share until a slug exists.
     */
    var shareSlug by mutableStateOf<String?>(null)
        private set

    fun load() {
        scope.launch {
            try {
                // A scope of its own, so a failed fetch reaches the catch below
                // rather than failing the launch — an uncaught failure there
                // crashes the app.
                coroutineScope {
                    val tracksJob = async { api.tracks() }
                    val eventsJob = async { api.events(trackId = trackId) }
                    val found = tracksJob.await().firstOrNull { it.id == trackId }
                    val loaded = eventsJob.await()
                    if (found == null) {
                        state = LoadState.Failed(
                            // A coach is reading someone else's logbook (NS-38).
                            if (api.owner.readOnly) {
                                "That track isn't in this logbook any more."
                            } else {
                                "That track isn't in your logbook any more."
                            },
                            retryable = false,
                        )
                        return@coroutineScope
                    }
                    // Both at once: publishing the track before its events would let
                    // a recomposition in between draw a circuit with no history.
                    track = found
                    allEvents = loaded
                    // A re-load must not overwrite something half-typed. Every write
                    // on this screen ends in one, so "saved the goal" would otherwise
                    // discard unsaved course notes sitting in the field above it.
                    val serverGoal = found.goalMs?.let { LapTime.fmtMs(it) }.orEmpty()
                    if (goalText == savedGoalText) goalText = serverGoal
                    savedGoalText = serverGoal
                    val edited = notesChanged
                    savedNotes = found.notes.orEmpty()
                    if (!edited) notes = savedNotes
                    state = LoadState.Ready
                }
            } catch (e: ApiException) {
                if (track == null) state = LoadState.Failed(e.message ?: "Couldn't load this track.")
                return@launch
            }
            // The track is gone: nothing to share.
            if (state != LoadState.Ready) return@launch
            // A student's track (NS-38) has no share slug to offer: `/me` is
            // not on the coach mount, and the link would be theirs anyway.
            if (api.owner.readOnly) return@launch
            shareSlug = runCatching { api.me() }.getOrNull()?.user?.shareSlug
        }
    }

    // ---- Corner trends (NS-59) ---------------------------------------------
    //
    // A read of its own beside the page's load, so a trend that fails or is
    // refused costs the card and never the page. The server does the analysis;
    // this holds the answer, which car it is for and which row is open.

    /** The trend for [cornerCar], or null before the first answer. */
    var cornerTrends by mutableStateOf<CornerTrends?>(null)
        private set

    var cornersLoading by mutableStateOf(false)
        private set

    /** The server answered 402: the card is the offer, whatever the client believed. */
    var cornersLocked by mutableStateOf(false)
        private set

    var cornersError by mutableStateOf<String?>(null)
        private set

    /**
     * The car asked for, as the route spells it: an id, [CornerTrends.NO_CAR],
     * or null for the server's default (the most recent usable event's car).
     */
    var cornerCar: String? by SavedState<String?>(saved, "cornerCar", null)
        private set

    /** The corner whose visits are showing, by its number; null when none is. */
    var openCorner: Int? by SavedState<Int?>(saved, "openCorner", null)
        private set

    /**
     * Whether the Corners card is open. Closed on every fresh visit to the
     * page; kept while the page lives, so picking a car does not shut it.
     */
    var cornersExpanded: Boolean by SavedState(saved, "cornersExpanded", false)
        private set

    fun toggleCorners() {
        cornersExpanded = !cornersExpanded
    }

    /** Only the newest request may answer: a car picked twice quickly must not flicker back. */
    private var cornersRequest = 0

    /**
     * Fetches the trend. Never for a coach — corner trends are not shared, and
     * the route is not on the coach mount. The caller asks only when
     * `Entitlement.canViewCornerTrends` says the account may.
     */
    fun loadCorners() {
        if (api.owner.readOnly) return
        val request = ++cornersRequest
        cornersLoading = true
        cornersError = null
        scope.launch {
            try {
                val loaded = api.cornerTrends(trackId, cornerCar)
                if (request != cornersRequest) return@launch
                cornerTrends = loaded
                cornersLocked = false
                if (loaded.corners.none { it.n == openCorner }) openCorner = null
            } catch (e: ApiException) {
                if (request != cornersRequest) return@launch
                if (e.isPaymentRequired) {
                    // A 402 is an offer, not an error.
                    cornersLocked = true
                    cornerTrends = null
                } else {
                    cornersError = e.message ?: "Couldn't load corner trends."
                }
            }
            if (request == cornersRequest) cornersLoading = false
        }
    }

    fun pickCornerCar(vehicle: CornerTrends.TrendVehicle) {
        val wanted = vehicle.vehicleId?.toString() ?: CornerTrends.NO_CAR
        // Already the car on show — which the default may be, unasked for.
        val shown = cornerTrends
        if (cornersError == null && !cornersLoading && shown != null && shown.vehicleId == vehicle.vehicleId) return
        cornerCar = wanted
        openCorner = null
        loadCorners()
    }

    /** Opens a row's visits, or closes the one already open. */
    fun toggleCorner(n: Int) {
        openCorner = if (openCorner == n) null else n
    }

    /** Newest first, as the server returns them. */
    val events: List<Event>
        get() = if (dryOnly) {
            allEvents.filter { it.conditions == null || it.conditions == Conditions.DRY }
        } else {
            allEvents
        }

    /** Only offered once something here was logged as anything but dry. */
    val hasWetData: Boolean
        get() = allEvents.any { it.conditions != null && it.conditions != Conditions.DRY }

    val personalBest: Int?
        get() = events.mapNotNull { it.bestMs }.minOrNull()

    /** Chronological, and only events that actually set a time. */
    /**
     * Chronological, and only events that set a time the chart can place. The
     * band's cells are built from this same list so the two line up one for one;
     * deriving them separately is how an unparseable date shifts every event's
     * shading by one.
     */
    val plottedEvents: List<Event>
        get() = events
            .filter { it.bestMs != null && EventDates.epochDay(it.startDate) != null }
            .sortedBy { it.startDate }

    val chartPoints: List<ProgressPoint>
        get() = plottedEvents.mapNotNull { event ->
            val best = event.bestMs ?: return@mapNotNull null
            val x = EventDates.epochDay(event.startDate) ?: return@mapNotNull null
            ProgressPoint(x = x, label = EventDates.fmtDate(event.startDate), ms = best)
        }

    /**
     * The ambient wash behind the chart (#191) — null when too few events here
     * carry a temperature, or when they were all run in much the same air.
     */
    val conditionsBand: SessionConditions.Band?
        get() = SessionConditions.conditionsBand(plottedEvents)

    /**
     * The track's elevation change, from every event at it — the dry-only filter
     * has nothing to do with the hill.
     */
    fun elevationLine(units: UnitSystem): String = SessionConditions.elevationText(
        SessionConditions.trackElevationM(allEvents),
        Units.usUnits(units),
    )

    /** How the personal best stands against the goal, in the web app's words. */
    val goalStatus: GoalStatus?
        get() {
            val goal = track?.goalMs ?: return null
            val pb = personalBest ?: return GoalStatus("Not yet beaten", met = false)
            if (pb <= goal) {
                val by = LapTime.fmtDelta(goal - pb).removePrefix("+")
                return GoalStatus("Goal beaten by $by ✓", met = true)
            }
            return GoalStatus("${LapTime.fmtDelta(pb - goal)} to goal", met = false)
        }

    data class GoalStatus(val text: String, val met: Boolean)

    val notesChanged: Boolean
        get() = notes != savedNotes

    // ---- Writes ------------------------------------------------------------

    fun saveGoal() {
        val raw = goalText.trim()
        if (raw.isEmpty()) {
            clearGoal()
            return
        }
        val ms = LapTime.parseTime(raw)
        if (ms == null || ms <= 0) {
            writeError = "Couldn't parse \"$raw\" — use 1:59.0"
            return
        }
        write(TrackPatch(goalMs = Patch.Set(ms)))
    }

    fun clearGoal() {
        goalText = ""
        write(TrackPatch(goalMs = Patch.Set(null)))
    }

    fun saveNotes() {
        savingNotes = true
        notesSaved = false
        // Captured before the request: `notes` is a text field the user can keep
        // typing into, and marking what they have now as saved would be a lie.
        val submitted = notes
        write(TrackPatch(notes = Patch.Set(submitted.ifBlank { null }))) {
            savingNotes = false
            if (writeError == null) {
                savedNotes = submitted
                notesSaved = true
            }
        }
    }

    fun dismissWriteError() {
        writeError = null
    }

    /**
     * A failed write never blanks the screen — the content behind it is still
     * valid, and losing a track page because a goal was rejected would be the
     * wrong trade.
     */
    private fun write(patch: TrackPatch, onDone: () -> Unit = {}) {
        scope.launch {
            writeError = null
            try {
                api.updateTrack(trackId, patch)
            } catch (e: ApiException) {
                writeError = e.message
            }
            onDone()
            if (writeError == null) load()
        }
    }

    /**
     * The public link to this track, when a slug exists. Null otherwise: offering
     * a share button that produces a 404 is worse than offering none.
     */
    fun shareUrl(serverUrl: String): String? =
        shareSlug?.let { "${serverUrl.trimEnd('/')}/share/$it#/track/$trackId" }
}
