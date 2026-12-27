package app.trackevolution.core.heartrate

import app.trackevolution.core.ChannelGraphs
import app.trackevolution.core.ChartScale
import app.trackevolution.core.HeartRate
import app.trackevolution.core.model.EventHeartRate
import app.trackevolution.core.model.Lap
import app.trackevolution.core.model.SessionChannels
import kotlin.math.max

/**
 * What a screen draws of a session's heart rate (NS-63): the ports of
 * `heartTraces`, `heartAt` and the chart's value range in
 * `public/js/heart-rate-view.js`.
 */
public object HeartTraces {
    /**
     * Heart rate lags effort, and a chart beside the speed trace invites the
     * opposite reading. `HEART_LAG_NOTE` on the web, word for word.
     */
    public const val HEART_LAG_NOTE: String =
        "Heart rate lags effort by several seconds or more, so a rise may belong to the corners before it."

    /** An event's answer by lap id. */
    public fun heartByLap(laps: List<EventHeartRate.Lap>): Map<Int, EventHeartRate.Lap> = laps.associateBy { it.lapId }

    /**
     * Each channel lap's drawable trace, by its index in `channels.laps`: only
     * for laps whose readings are close enough together to draw.
     */
    public fun heartTraces(
        laps: List<Lap>,
        channels: SessionChannels,
        byLap: Map<Int, EventHeartRate.Lap>,
    ): Map<Int, List<HeartRate.Point>> {
        if (byLap.isEmpty()) return emptyMap()
        val out = mutableMapOf<Int, List<HeartRate.Point>>()
        for (match in ChannelGraphs.matchLapsToChannels(laps, channels.laps)) {
            if (!match.hasChannels) continue
            val row = byLap[match.lap.id] ?: continue
            if (HeartRate.heartSummary(row.readings, match.lap.timeMs)?.detail != HeartRate.Detail.TRACE) continue
            val series = HeartRate.heartSeries(
                row.readings, channels.laps[match.chIdx].speed, channels.dStepM, match.lap.timeMs,
            )
            if (series.isNotEmpty()) out[match.chIdx] = series
        }
        return out
    }

    /** The bpm the drawn line has at a place on the lap, or null off its ends. */
    public fun heartAt(series: List<HeartRate.Point>?, d: Double): Double? {
        val first = series?.firstOrNull() ?: return null
        if (d < first.d || d > series.last().d) return null
        for (i in 1 until series.size) {
            val a = series[i - 1]
            val b = series[i]
            if (d > b.d) continue
            if (b.d <= a.d) return b.bpm.toDouble()
            return a.bpm + (b.bpm - a.bpm) * (d - a.d) / (b.d - a.d)
        }
        return first.bpm.toDouble()
    }

    /**
     * The chart's value range: every trace's, with 8% and at least 2 bpm of room,
     * so a flat line isn't drawn on the frame.
     */
    public fun heartDomain(traces: Map<Int, List<HeartRate.Point>>): ChartScale.Domain? {
        val bpm = traces.values.flatten().map { it.bpm }
        val low = bpm.minOrNull() ?: return null
        val high = bpm.maxOrNull() ?: return null
        val pad = max((high - low) * 0.08, 2.0)
        return ChartScale.Domain(low - pad, high + pad)
    }

    /** A session's average and the source it came from. */
    public data class Stat(val avg: Int, val source: String)

    /** The session's average for its stats strip. */
    public fun heartStat(laps: List<Lap>, byLap: Map<Int, EventHeartRate.Lap>): Stat? {
        val rows = laps.mapNotNull { byLap[it.id] }
        val avg = HeartRate.sessionHeartAvg(rows.map { it.readings }) ?: return null
        return Stat(avg, rows.first().source)
    }

    /** A lap's own figure, "158 avg · 171 peak", or null for one with too few readings. */
    public fun heartText(lap: Lap, byLap: Map<Int, EventHeartRate.Lap>): String? =
        byLap[lap.id]?.let { HeartRate.heartText(it.readings, lap.timeMs) }
}
