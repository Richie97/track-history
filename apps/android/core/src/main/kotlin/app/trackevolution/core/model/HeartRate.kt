package app.trackevolution.core.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

// Heart rate on laps (NS-63): the shapes `src/routes/heartRate.ts` takes and
// answers. Only the driver ever reads them, and only live: nothing here goes
// through the offline cache or its write queue.

/**
 * One reading: seconds into the lap, and a bpm. `[42.5, 163]` on the wire. No
 * time of day, which stays on the phone.
 */
@Serializable(with = HeartReadingSerializer::class)
public data class HeartReading(val s: Double, val bpm: Int)

/** Reads and writes [HeartReading] as the two-element array the server stores. */
public object HeartReadingSerializer : KSerializer<HeartReading> {
    private val delegate = ListSerializer(Double.serializer())

    override val descriptor: SerialDescriptor = delegate.descriptor

    override fun deserialize(decoder: Decoder): HeartReading {
        val values = delegate.deserialize(decoder)
        require(values.size == 2) { "a reading must be [seconds, bpm], got ${values.size} values" }
        return HeartReading(values[0], values[1].toInt())
    }

    override fun serialize(encoder: Encoder, value: HeartReading) {
        delegate.serialize(encoder, listOf(value.s, value.bpm.toDouble()))
    }
}

/**
 * The body of `PUT /api/sessions/:id/heart-rate`, as
 * `HeartRate.sessionHeartRate` builds it.
 */
@Serializable
public data class SessionHeartRate(
    val source: String,
    val laps: List<Lap>,
    /**
     * True once this session has been sent before: the server then answers 409
     * rather than bring back readings the driver has since deleted.
     */
    val again: Boolean? = null,
) {
    /** A lap's place in the saved list and its time: the server matches on both. */
    @Serializable
    public data class Lap(
        @SerialName("lap_num") val lapNum: Int,
        @SerialName("time_ms") val timeMs: Int,
        val readings: List<HeartReading>,
    )
}

/** `PUT /api/sessions/:id/heart-rate`'s answer: how many laps matched. */
@Serializable
public data class HeartRateStored(val ok: Boolean, val laps: Int)

/** `GET /api/events/:id/heart-rate` (Pro): the laps that have readings. */
@Serializable
public data class EventHeartRate(val laps: List<Lap>) {
    @Serializable
    public data class Lap(
        @SerialName("lap_id") val lapId: Int,
        val source: String,
        val avg: Int,
        val max: Int,
        val readings: List<HeartReading>,
    )
}

/** `GET /api/me/heart-rate`: what Settings shows. */
@Serializable
public data class HeartRateSettings(val on: Boolean, val last: Last? = null) {
    /** The latest session with a reading, and what it came from. */
    @Serializable
    public data class Last(
        @SerialName("event_id") val eventId: Int,
        @SerialName("session_id") val sessionId: Int,
        @SerialName("session_label") val sessionLabel: String? = null,
        @SerialName("track_name") val trackName: String,
        @SerialName("start_date") val startDate: String,
        val source: String,
    )
}

/**
 * `GET /api/me/heart-rate/past`: imported sessions whose recording's file name
 * carries a date and time, for a phone to look for heart rate in (NS-63 ticket 4,
 * the iPhone's *Sync rates*). No Android screen reads it yet.
 */
@Serializable
public data class HeartRatePastSessions(val sessions: List<HeartRatePastSession>)

@Serializable
public data class HeartRatePastSession(
    val id: Int,
    val label: String? = null,
    @SerialName("event_id") val eventId: Int,
    @SerialName("track_name") val trackName: String,
    @SerialName("start_date") val startDate: String,
    val days: Int,
    val file: String,
    val recorded: Recorded,
    @SerialName("has_heart_rate") val hasHeartRate: Boolean,
    @SerialName("clock_shift_min") val clockShiftMin: Int? = null,
    val laps: List<Lap>,
) {
    /** The recorder's own clock as the file name has it, with no zone. */
    @Serializable
    public data class Recorded(val date: String, val time: String)

    /** [startMs] is from the recording's start to the lap's; null when it isn't known. */
    @Serializable
    public data class Lap(
        @SerialName("lap_num") val lapNum: Int,
        @SerialName("time_ms") val timeMs: Int,
        @SerialName("start_ms") val startMs: Int? = null,
    )
}
