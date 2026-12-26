import Foundation

/// The sample logbook's front page (NS-64): which of its pages to open first —
/// the port of `public/js/sample.js`.
public enum SampleLogbook {
    /// Where to start looking: the track the driver keeps going back to, and
    /// their latest past event there with laps on it, the one whose sessions
    /// carry telemetry. Read from the lists rather than written down as ids, so
    /// a regenerated sample can't leave a link pointing nowhere.
    ///
    /// `past` is the events that have started.
    public static func sampleStarts(_ tracks: [Track], _ past: [Event]) -> (track: Track?, event: Event?) {
        var track: Track?
        for candidate in tracks where candidate.eventCount > (track?.eventCount ?? 0) { track = candidate }
        var event: Event?
        for candidate in past where candidate.trackId == track?.id && candidate.lapCount > 0 {
            if event == nil || candidate.startDate > event!.startDate { event = candidate }
        }
        return (track, event)
    }
}
