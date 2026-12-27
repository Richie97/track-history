package app.trackevolution.core

import app.trackevolution.core.model.HeartReading
import app.trackevolution.core.model.SessionHeartRate
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.math.floor
import kotlin.math.max

/**
 * Heart rate matched to laps, and what may be shown of it (NS-63). Port of
 * `public/js/heart-rate.js` under the same names, pinned by
 * `contracts/logic/heart-rate.json`.
 *
 * The phone that recorded a session is the only place that knows a lap's clock
 * and can read the health store, so the matching runs here and only seconds
 * into the lap leave the phone. A reading a minute and one every five seconds
 * are different things, and the rules keep them apart: sparse data is shown as
 * sparse.
 */
public object HeartRate {
    /** A bpm outside this is a sensor's mistake, not a heart. */
    public const val BPM_MIN: Double = 30.0
    public const val BPM_MAX: Double = 240.0

    /** Two readings make an average. A peak and a trace need more, close together. */
    public const val MIN_READINGS: Int = 2
    public const val TRACE_MIN_READINGS: Int = 5
    public const val TRACE_MAX_GAP_S: Double = 15.0

    /**
     * A lap as the review saves it: its time, and its gate crossings on the
     * recording's own clock (null for a lap with none).
     */
    public data class TimedLap(val timeMs: Int, val startT: Double?, val endT: Double?)

    /** A lap's clock window, in epoch milliseconds. */
    @Serializable
    public data class Window(val lapNum: Int, val timeMs: Int, val startMs: Double, val endMs: Double)

    /** One sample from the health store. `startMs == endMs` for a point in time. */
    @Serializable
    public data class Sample(val startMs: Double, val endMs: Double, val bpm: Double, val source: String) {
        /** Its place on the clock: the middle, for one that covers an interval. */
        internal val middle: Double get() = (startMs + endMs) / 2
        internal val usable: Boolean
            get() = bpm.isFinite() && bpm >= BPM_MIN && bpm <= BPM_MAX && startMs.isFinite() && endMs.isFinite()

        internal fun inside(w: Window): Boolean = middle >= w.startMs && middle < w.endMs
    }

    // ---- matching ----------------------------------------------------------

    /**
     * Each lap's clock window from its gate crossings, never by adding up lap
     * times: an in-lap between two timed laps would shift every lap after it.
     * `lapNum` is the lap's place in the list that is saved, which is how the
     * server numbers it.
     */
    public fun lapWindows(startedAtMs: Double, laps: List<TimedLap>): List<Window> {
        if (!startedAtMs.isFinite()) return emptyList()
        return laps.mapIndexedNotNull { i, lap ->
            val a = lap.startT
            val b = lap.endT
            if (a == null || b == null || !a.isFinite() || !b.isFinite() || b <= a) return@mapIndexedNotNull null
            Window(
                lapNum = i + 1,
                timeMs = lap.timeMs,
                startMs = JsMath.round(startedAtMs + a * 1000, 1.0),
                endMs = JsMath.round(startedAtMs + b * 1000, 1.0),
            )
        }
    }

    /**
     * Where in its file each lap began, in whole ms, one per lap in the order
     * they are saved: `lap_starts` in `POST /events/:id/sessions`. Null for a lap
     * with no place in the file, and null altogether when no lap has one.
     */
    public fun lapStarts(laps: List<TimedLap>): List<Int?>? {
        val starts = laps.map { lap -> lap.startT?.takeIf { it.isFinite() && it >= 0 }?.let { JsMath.roundToInt(it * 1000) } }
        return starts.takeIf { list -> list.any { it != null } }
    }

    /**
     * The source with the most readings inside the laps; a tie goes to the name
     * that sorts first. Readings from two devices are never mixed.
     */
    public fun pickSource(samples: List<Sample>, windows: List<Window>): String? =
        samples
            .filter { s -> s.usable && windows.any { s.inside(it) } }
            .groupingBy { it.source }
            .eachCount()
            .entries
            .minWithOrNull(compareBy<Map.Entry<String, Int>> { -it.value }.thenBy { it.key })
            ?.key

    /**
     * One lap's readings in order. The start is inclusive and the end exclusive,
     * so a reading on the line belongs to the lap it starts. Seconds are cut to
     * a tenth, never rounded up past the lap's end; a second reading in the same
     * tenth is dropped.
     */
    public fun lapReadings(samples: List<Sample>, window: Window): List<HeartReading> =
        samples
            .filter { it.usable && it.inside(window) }
            .map { HeartReading(floor((it.middle - window.startMs) / 100) / 10, JsMath.roundToInt(it.bpm)) }
            .sortedWith(compareBy({ it.s }, { it.bpm }))
            .distinctBy { it.s }

    /**
     * What the phone sends for a session: one source, and only the laps that got
     * a reading. Null when none did.
     */
    public fun sessionHeartRate(samples: List<Sample>, windows: List<Window>): SessionHeartRate? {
        val source = pickSource(samples, windows) ?: return null
        val own = samples.filter { it.source == source }
        val laps = windows
            .map { SessionHeartRate.Lap(it.lapNum, it.timeMs, lapReadings(own, it)) }
            .filter { it.readings.isNotEmpty() }
        return SessionHeartRate(source, laps)
    }

    // ---- what a lap may show -----------------------------------------------

    @Serializable
    public enum class Detail {
        /** Too few readings to say anything. */
        @SerialName("none") NONE,

        /** The average alone, marked with its count. */
        @SerialName("sparse") SPARSE,

        /** Close enough together for a peak and a line. */
        @SerialName("trace") TRACE,
    }

    @Serializable
    public data class Summary(val avg: Int, val max: Int, val detail: Detail)

    /**
     * The mean and the highest of a lap's readings, and how much of them may be
     * shown. The gaps counted include the lap's own two ends. Null for none.
     */
    public fun heartSummary(readings: List<HeartReading>, timeMs: Int): Summary? {
        if (readings.isEmpty()) return null
        // Gaps in tenths of a second, the readings' own step, so 15 s is 15 s.
        fun tenths(s: Double): Double = JsMath.round(s * 10, 1.0)
        var gap = tenths(readings.first().s)
        for (i in 1 until readings.size) gap = max(gap, tenths(readings[i].s) - tenths(readings[i - 1].s))
        gap = max(gap, timeMs / 100.0 - tenths(readings.last().s))
        val detail = when {
            readings.size < MIN_READINGS -> Detail.NONE
            readings.size >= TRACE_MIN_READINGS && gap <= TRACE_MAX_GAP_S * 10 -> Detail.TRACE
            else -> Detail.SPARSE
        }
        return Summary(mean(readings), readings.maxOf { it.bpm }, detail)
    }

    /**
     * A lap's figures as every client words them: "158 avg · 171 peak", or
     * "~155 avg (2 readings)" where the readings are sparse. Null for nothing to
     * show.
     */
    public fun heartText(readings: List<HeartReading>, timeMs: Int): String? {
        val s = heartSummary(readings, timeMs) ?: return null
        return when (s.detail) {
            Detail.NONE -> null
            Detail.TRACE -> "${s.avg} avg · ${s.max} peak"
            Detail.SPARSE -> "~${s.avg} avg (${readings.size} readings)"
        }
    }

    /**
     * The session's average: the mean of every reading in its timed laps, which
     * is what a once-a-minute source is good for. Null under [MIN_READINGS].
     */
    public fun sessionHeartAvg(laps: List<List<HeartReading>>): Int? {
        val all = laps.flatten()
        return if (all.size < MIN_READINGS) null else mean(all)
    }

    private fun mean(readings: List<HeartReading>): Int =
        JsMath.roundToInt(readings.sumOf { it.bpm }.toDouble() / readings.size)

    /** A reading's place on the lap: [d] metres driven when it was taken. */
    @Serializable
    public data class Point(val s: Double, val bpm: Int, val d: Double)

    /**
     * Where each reading was, by inverting the lap's elapsed-time series, so the
     * trace shares the charts' axis in distance or in time. Empty without a
     * speed trace.
     */
    public fun heartSeries(readings: List<HeartReading>, speed: List<Double>?, dStepM: Double, timeMs: Int?): List<Point> {
        if (speed == null || speed.size < 2) return emptyList()
        val t = ChannelGraphs.lapTimeSeries(speed, dStepM, timeMs)
        return readings.map { Point(it.s, it.bpm, VideoSync.gridAtElapsed(t, it.s) * dStepM) }
    }

    // ---- a recording's file name -------------------------------------------

    /** The recorder's own clock as a file name has it, with no time zone. */
    @Serializable
    public data class RecordingClock(val date: String, val time: String)

    /** A full year, with any or no separators: `recording-2026-06-06-09-53-45`. */
    private val FULL_DATE = Regex(
        "(?:^|[^0-9])(20[0-9][0-9])([-_.]?)([0-9][0-9])\\2([0-9][0-9])[-_. T]+" +
            "([0-9][0-9])([-_.:]?)([0-9][0-9])\\6([0-9][0-9])(?![0-9])",
    )

    /** A Corvette's, at the front: `260502_091500_...`. */
    private val SHORT_DATE =
        Regex("^([0-9][0-9])([0-9][0-9])([0-9][0-9])_([0-9][0-9])([0-9][0-9])([0-9][0-9])(?![0-9])")

    /** The date and time in a recording's file name, or null for a name with none. */
    public fun recordingClock(name: String?): RecordingClock? {
        val s = name ?: return null
        val p = FULL_DATE.find(s)?.groupValues?.let { g -> listOf(g[1], g[3], g[4], g[5], g[7], g[8]) }
            ?: SHORT_DATE.find(s)?.groupValues?.let { g -> listOf("20" + g[1]) + g.subList(2, 7) }
            ?: return null
        val (hour, minute, second) = p.subList(3, 6).map { it.toInt() }
        if (hour > 23 || minute > 59 || second > 59) return null
        // A real day of the calendar.
        val date = "${p[0]}-${p[1]}-${p[2]}"
        if (runCatching { java.time.LocalDate.parse(date) }.isFailure) return null
        return RecordingClock(date, "${p[3]}:${p[4]}:${p[5]}")
    }

    // ---- looking again -----------------------------------------------------
    // A watch or a ring can sync hours after the session, so the phone reads the
    // store again when the app is opened: at most hourly, for LOOK_DAYS.

    public const val LOOK_DAYS: Int = 14
    public const val LOOK_EVERY_MS: Double = 60.0 * 60 * 1000

    @Serializable
    public enum class PendingState {
        /** Delete the entry, and the laps' clock with it. */
        @SerialName("expired") EXPIRED,

        /** Looked within the hour. */
        @SerialName("wait") WAIT,

        @SerialName("due") DUE,
    }

    /**
     * What to do with a session's entry now. A [lookedAtMs] in the future is a
     * clock that was changed, not a reason to wait.
     */
    public fun pendingState(savedAtMs: Double, lookedAtMs: Double?, nowMs: Double): PendingState {
        if (nowMs - savedAtMs >= LOOK_DAYS * 24.0 * 60 * 60 * 1000) return PendingState.EXPIRED
        if (lookedAtMs == null) return PendingState.DUE
        val since = nowMs - lookedAtMs
        return if (since >= 0 && since < LOOK_EVERY_MS) PendingState.WAIT else PendingState.DUE
    }

    /**
     * How many readings a body holds: the phone sends again only when it has
     * more than last time.
     */
    public fun readingCount(body: SessionHeartRate?): Int = body?.laps?.sumOf { it.readings.size } ?: 0
}
