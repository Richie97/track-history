package app.trackevolution.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trackevolution.core.AICoach
import app.trackevolution.core.CompareLaps
import app.trackevolution.core.model.EventPatch
import app.trackevolution.core.model.Patch
import app.trackevolution.core.EventDates
import app.trackevolution.core.LapTime
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.Lap
import app.trackevolution.core.model.SessionChannels
import app.trackevolution.ui.LoadState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * The compare-two-laps screen's data (#165): every event detail at the track
 * with channel data, flattened to pickable laps, and the selected pair.
 *
 * `viewLapCompare` in `public/app.js` is the reference; the maths is
 * `CompareLaps` in `:core`, pinned by `contracts/logic/compare-laps.json`.
 */
class CompareLapsModel(
    private val scope: CoroutineScope,
    private val api: ApiClient,
    val trackId: Int,
    /**
     * Two laps to open on, by lap id — a Corners row's *Compare these laps*
     * (NS-59). Used once, when the rows first load, and only when both are
     * laps with channel data here; otherwise the default picks stand.
     */
    private val presetLapA: Int? = null,
    private val presetLapB: Int? = null,
) {
    var state by mutableStateOf<LoadState>(LoadState.Loading)
        private set

    var rows by mutableStateOf<List<CompareLaps.Row>>(emptyList())
        private set

    /** The track's events, for the empty state's next step (#342). */
    var events by mutableStateOf<List<Event>>(emptyList())
        private set

    /** `sessions.channels` by session id, so a picked row finds its entry. */
    private var channelsBySession: Map<Int, SessionChannels> = emptyMap()

    /**
     * Each session's real lap rows (NS-51), so a pick resolves `(sessionId,
     * lapNum)` to its `Lap` — and its `clip` — rather than the synthetic chip
     * rows below; and its stored best-lap trace, for the stage's map.
     */
    private var lapsBySession: Map<Int, List<Lap>> = emptyMap()
    private var traceBySession: Map<Int, List<app.trackevolution.core.model.TracePoint>> = emptyMap()

    /**
     * *Share…* for the picked pair (NS-56): live, never queued, and running in
     * this model's scope so a rotation neither restarts nor loses the request.
     */
    val sharing = ItemShareState.over(scope, api)

    /** Indexes into [rows] — seeded by [CompareLaps.defaultComparePicks]. */
    var selA by mutableStateOf(0)
        private set
    var selB by mutableStateOf(0)
        private set

    fun load() {
        scope.launch {
            try {
                // Channel data lives on event details; the reads go through the
                // offline cache, so a comparison viewed once works in the paddock.
                val events = api.events(trackId = trackId)
                this@CompareLapsModel.events = events
                val details = events.filter { it.lapCount > 0 }.map { api.event(it.id) }
                rows = CompareLaps.comparableLaps(details.map { CompareLaps.EventLaps(it) })
                channelsBySession = details
                    .flatMap { it.sessions }
                    .mapNotNull { session -> session.channels?.let { session.id to it } }
                    .toMap()
                lapsBySession = details.flatMap { it.sessions }.associate { it.id to it.laps }
                traceBySession = details.flatMap { it.sessions }
                    .mapNotNull { s -> s.trace?.let { s.id to it } }
                    .toMap()
                (presetPicks(rows, lapsBySession, presetLapA, presetLapB) ?: CompareLaps.defaultComparePicks(rows))?.let {
                    selA = it.a
                    selB = it.b
                }
                state = LoadState.Ready
            } catch (e: ApiException) {
                state = LoadState.Failed(e.message ?: "Couldn't load laps to compare.")
            }
        }
    }

    internal companion object {
        /**
         * The rows two lap ids name, or null unless both are pickable and
         * different. A row is a channel entry, known by session and lap number,
         * so the id goes through the session's real lap rows.
         */
        fun presetPicks(
            rows: List<CompareLaps.Row>,
            lapsBySession: Map<Int, List<Lap>>,
            lapA: Int?,
            lapB: Int?,
        ): CompareLaps.Picks? {
            if (lapA == null || lapB == null) return null
            fun rowOf(lapId: Int): Int = rows.indexOfFirst { row ->
                lapsBySession[row.sessionId].orEmpty().any { it.id == lapId && it.lapNum == row.lapNum }
            }
            val a = rowOf(lapA)
            val b = rowOf(lapB)
            return if (a < 0 || b < 0 || a == b) null else CompareLaps.Picks(a, b)
        }
    }

    /**
     * Picking the lap the other side already shows swaps the two instead of
     * comparing a lap to itself — the web view's rule.
     */
    fun pickA(index: Int) {
        if (index == selB) selB = selA
        selA = index
    }

    fun pickB(index: Int) {
        if (index == selA) selA = selB
        selB = index
    }

    /** The AI Coach's subtitle for the pair: "Lap 3 (1:31.200) vs lap 5 (1:30.480)" — the web's words. */
    fun coachSubtitle(): String {
        val a = rows.getOrNull(selA) ?: return AICoach.COACH_ENTRIES.getValue("compare").title
        val b = rows.getOrNull(selB) ?: return AICoach.COACH_ENTRIES.getValue("compare").title
        return "Lap ${a.lapNum} (${LapTime.fmtMs(a.timeMs)}) vs lap ${b.lapNum} (${LapTime.fmtMs(b.timeMs)})"
    }

    /**
     * Keeps an AI Coach explanation (#320) in the notes of the more recent of
     * the two laps' events — the day the driver is working from. Its notes are
     * read fresh, since this page holds no event of its own to patch; the write
     * is the ordinary (queueable, free) one.
     */
    suspend fun keepCoachReply(reply: String) {
        val a = rows.getOrNull(selA) ?: return
        val b = rows.getOrNull(selB) ?: return
        val target = if (b.date > a.date) b else a
        val event = api.event(target.eventId).event
        api.updateEvent(
            target.eventId,
            EventPatch(notes = Patch.Set(AICoach.appendCoachNote(event.notes, reply, java.time.LocalDate.now()))),
        )
    }

    /** "May 3, 2026 · Sat AM · Lap 2 — 1:30.480", trimmed to what the row has. */
    fun pickLabel(index: Int): String {
        val row = rows.getOrNull(index) ?: return "—"
        val parts = listOfNotNull(EventDates.fmtDate(row.date), row.sessionLabel, "Lap ${row.lapNum}")
        return "${parts.joinToString(" · ")} — ${LapTime.fmtMs(row.timeMs)}"
    }

    /**
     * Everything the screen needs for the current pair, or null when fewer than
     * two laps at this track carry channel data.
     */
    data class LapPair(
        val aligned: SessionChannels,
        /**
         * Synthetic lap rows for the chart's chips: ids 0 and 1, the rows' own
         * lap numbers, and the entries' times so `matchLapsToChannels` pairs
         * them.
         */
        val laps: List<Lap>,
        val metricsA: CompareLaps.Metrics,
        val metricsB: CompareLaps.Metrics,
        val mismatch: Double,
        /** Each pick's real lap, with its clip (NS-51); null if the row no longer resolves. */
        val lapA: Lap? = null,
        val lapB: Lap? = null,
        /** Side A's session's stored best-lap trace — both dots go on it. */
        val traceA: List<app.trackevolution.core.model.TracePoint>? = null,
    ) {
        /**
         * What *Share…* shares (NS-56): lap A against lap B by their real ids,
         * or null when a pick no longer resolves to a lap the server knows.
         */
        val shareTarget: ItemShareTarget? get() = ItemShareTarget.compare(lapA?.id, lapB?.id)
    }

    val pair: LapPair?
        get() {
            if (rows.size < 2 || selA == selB) return null
            val rowA = rows.getOrNull(selA) ?: return null
            val rowB = rows.getOrNull(selB) ?: return null
            val chanA = channelsBySession[rowA.sessionId] ?: return null
            val chanB = channelsBySession[rowB.sessionId] ?: return null
            val entryA = chanA.laps.getOrNull(rowA.chIdx) ?: return null
            val entryB = chanB.laps.getOrNull(rowB.chIdx) ?: return null
            return LapPair(
                aligned = CompareLaps.alignLapPair(entryA, chanA.dStepM, entryB, chanB.dStepM),
                laps = listOf(
                    Lap(id = 0, sessionId = rowA.sessionId, lapNum = rowA.lapNum, timeMs = entryA.timeMs),
                    Lap(id = 1, sessionId = rowB.sessionId, lapNum = rowB.lapNum, timeMs = entryB.timeMs),
                ),
                metricsA = CompareLaps.lapMetrics(entryA),
                metricsB = CompareLaps.lapMetrics(entryB),
                mismatch = CompareLaps.lengthMismatchRatio(entryA, chanA.dStepM, entryB, chanB.dStepM),
                lapA = lapsBySession[rowA.sessionId]?.firstOrNull { it.lapNum == rowA.lapNum },
                lapB = lapsBySession[rowB.sessionId]?.firstOrNull { it.lapNum == rowB.lapNum },
                traceA = traceBySession[rowA.sessionId],
            )
        }
}
