package app.trackevolution.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Corner trends across events (NS-59): `GET /api/tracks/:id/corners`. One lap
 * per telemetry event at a track for one car, cut into one corner list, with
 * each corner's minimum speed and time on every visit — computed by the server
 * on read (`public/js/corner-trends.js`), so there is no port of the analysis
 * here, only this shape. Stored units throughout (km/h, metres, milliseconds);
 * convert at render. Pro: a free account gets a 402, and
 * [Entitlement.canViewCornerTrends] decides whether to call at all.
 *
 * Decoded against the `track-corners` golden; read by `ApiClient.cornerTrends`
 * and drawn by the track page's Corners card.
 */
@Serializable
public data class CornerTrends(
    @SerialName("track_id") val trackId: Int,
    /** The car this trend is for; null is the "no car linked" group. */
    @SerialName("vehicle_id") val vehicleId: Int? = null,
    /** Every car with a telemetry event here, most recent visit first. */
    val vehicles: List<TrendVehicle>,
    /** The reference lap's grid spacing and driven length; null with no usable event. */
    @SerialName("step_m") val stepM: Double? = null,
    @SerialName("length_m") val lengthM: Double? = null,
    /** The events in the trend, oldest first. Each corner's `visits` is in this order. */
    val events: List<TrendEvent>,
    val excluded: List<Excluded>,
    /** Empty under two usable events: the card's empty state. */
    val corners: List<Corner>,
    val headline: Headline,
    /**
     * The reference lap's racing line, with each point's distance on the
     * corners' axis; null when its session stored none.
     */
    val line: Line? = null,
) {
    public companion object {
        /** `?vehicle_id=none`: the events with no car linked. */
        public const val NO_CAR: String = "none"

        /** Null and "dry" are dry: the only visits the server's figures count. */
        public fun isDry(conditions: String?): Boolean = conditions == null || conditions == "dry"
    }

    @Serializable
    public data class TrendVehicle(
        @SerialName("vehicle_id") val vehicleId: Int? = null,
        /** Null for the "no car linked" group. */
        val name: String? = null,
        /** How many events with telemetry this car has at the track. */
        val events: Int,
    )

    /** One event's place in the trend: the event and the lap that stands for it. */
    @Serializable
    public data class TrendEvent(
        @SerialName("event_id") val eventId: Int,
        /** ISO `YYYY-MM-DD`. */
        @SerialName("start_date") val startDate: String,
        /** Null and "dry" are dry; anything else is marked and stays out of the figures. */
        val conditions: String? = null,
        @SerialName("temp_f") val tempF: Double? = null,
        @SerialName("session_id") val sessionId: Int,
        @SerialName("lap_id") val lapId: Int,
        @SerialName("time_ms") val timeMs: Int,
    )

    /**
     * An event left out, and why: `length`, `no_direction`, `alignment` or
     * `no_data`. A string, so a reason added later still decodes.
     */
    @Serializable
    public data class Excluded(
        @SerialName("event_id") val eventId: Int,
        @SerialName("start_date") val startDate: String,
        val reason: String,
    )

    /**
     * One corner. [n] is this view's own number for this track and car, not
     * the circuit's and not necessarily a session's.
     */
    @Serializable
    public data class Corner(
        val n: Int,
        @SerialName("start_m") val startM: Double,
        @SerialName("end_m") val endM: Double,
        @SerialName("peak_g") val peakG: Double,
        /** One per entry of `events`, same order; null where that lap does not cover the corner. */
        val visits: List<Visit?>,
        /** Over dry events only; null without one. */
        @SerialName("best_time_ms") val bestTimeMs: Int? = null,
        @SerialName("best_event_id") val bestEventId: Int? = null,
        /**
         * First dry visit − latest dry visit (positive: time found), and latest
         * dry visit − best (positive: time already shown). Null with fewer than
         * two dry visits.
         */
        @SerialName("gained_ms") val gainedMs: Int? = null,
        @SerialName("left_ms") val leftMs: Int? = null,
    )

    @Serializable
    public data class Visit(
        @SerialName("min_speed_kph") val minSpeedKph: Double,
        @SerialName("time_ms") val timeMs: Int,
    )

    /** Corner numbers, each null when no corner has a positive figure. */
    @Serializable
    public data class Headline(
        @SerialName("most_gained") val mostGained: Int? = null,
        @SerialName("most_left") val mostLeft: Int? = null,
    )

    /**
     * [points] are `[x, y]` in the session trace's local metres; `distanceM[i]`
     * is how far along the lap `points[i]` is.
     */
    @Serializable
    public data class Line(
        val points: List<List<Double>>,
        @SerialName("distance_m") val distanceM: List<Double>,
    )
}
