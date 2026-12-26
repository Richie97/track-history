package app.trackevolution.core

import app.trackevolution.core.model.Event
import app.trackevolution.core.model.Track

/**
 * The sample logbook's front page (NS-64): which of its pages to open first —
 * the port of `public/js/sample.js`.
 */
public object SampleLogbook {

    public data class Starts(val track: Track?, val event: Event?)

    /**
     * Where to start looking: the track the driver keeps going back to, and
     * their latest past event there with laps on it, the one whose sessions
     * carry telemetry. Read from the lists rather than written down as ids, so
     * a regenerated sample can't leave a link pointing nowhere.
     *
     * [past] is the events that have started.
     */
    public fun sampleStarts(tracks: List<Track>, past: List<Event>): Starts {
        // `maxByOrNull` keeps the first of equals, as the JS's `>` does.
        val track = tracks.filter { it.eventCount > 0 }.maxByOrNull { it.eventCount }
        val event = past.filter { it.trackId == track?.id && it.lapCount > 0 }.maxByOrNull { it.startDate }
        return Starts(track, event)
    }
}
