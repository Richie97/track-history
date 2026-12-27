import Foundation

/// Heart rate matched to laps, and what may be shown of it (NS-63). Port of
/// `public/js/heart-rate.js` under the same names, pinned by
/// `contracts/logic/heart-rate.json`.
///
/// The phone that recorded a session is the only place that knows a lap's
/// clock and can read the health store, so the matching runs here and only
/// seconds into the lap leave the phone. A reading a minute and one every five
/// seconds are different things, and the rules keep them apart: sparse data is
/// shown as sparse.
public enum HeartRate {
    /// A bpm outside this is a sensor's mistake, not a heart.
    public static let BPM_MIN = 30.0
    public static let BPM_MAX = 240.0
    /// Two readings make an average. A peak and a trace need more, close
    /// together.
    public static let MIN_READINGS = 2
    public static let TRACE_MIN_READINGS = 5
    public static let TRACE_MAX_GAP_S = 15.0

    /// A lap as the review saves it: its time, and its gate crossings on the
    /// recording's own clock (nil for a lap with none).
    public struct TimedLap: Hashable, Sendable {
        public var timeMs: Int
        public var startT: Double?
        public var endT: Double?

        public init(timeMs: Int, startT: Double?, endT: Double?) {
            self.timeMs = timeMs
            self.startT = startT
            self.endT = endT
        }
    }

    /// A lap's clock window, in epoch milliseconds.
    public struct Window: Codable, Hashable, Sendable {
        public var lapNum: Int
        public var timeMs: Int
        public var startMs: Double
        public var endMs: Double

        public init(lapNum: Int, timeMs: Int, startMs: Double, endMs: Double) {
            self.lapNum = lapNum
            self.timeMs = timeMs
            self.startMs = startMs
            self.endMs = endMs
        }
    }

    /// One sample from the health store. `startMs == endMs` for a point in time.
    public struct Sample: Codable, Hashable, Sendable {
        public var startMs: Double
        public var endMs: Double
        public var bpm: Double
        public var source: String

        public init(startMs: Double, endMs: Double, bpm: Double, source: String) {
            self.startMs = startMs
            self.endMs = endMs
            self.bpm = bpm
            self.source = source
        }

        /// Its place on the clock: the middle, for one that covers an interval.
        var middle: Double { (startMs + endMs) / 2 }
        var usable: Bool { bpm.isFinite && bpm >= HeartRate.BPM_MIN && bpm <= HeartRate.BPM_MAX && startMs.isFinite && endMs.isFinite }
        func inside(_ w: Window) -> Bool { middle >= w.startMs && middle < w.endMs }
    }

    // MARK: - Matching

    /// Each lap's clock window from its gate crossings, never by adding up lap
    /// times: an in-lap between two timed laps would shift every lap after it.
    /// `lapNum` is the lap's place in the list that is saved, which is how the
    /// server numbers it.
    public static func lapWindows(_ startedAtMs: Double, _ laps: [TimedLap]) -> [Window] {
        guard startedAtMs.isFinite else { return [] }
        return laps.enumerated().compactMap { i, lap in
            guard let a = lap.startT, let b = lap.endT, a.isFinite, b.isFinite, b > a else { return nil }
            return Window(
                lapNum: i + 1, timeMs: lap.timeMs,
                startMs: JSMath.round(startedAtMs + a * 1000, 1),
                endMs: JSMath.round(startedAtMs + b * 1000, 1)
            )
        }
    }

    /// Where in its file each lap began, in whole ms, one per lap in the order
    /// they are saved: `lap_starts` in `POST /events/:id/sessions`. Nil for a lap
    /// with no place in the file, and nil altogether when no lap has one.
    public static func lapStarts(_ laps: [TimedLap]) -> [Int?]? {
        let starts: [Int?] = laps.map { lap in
            guard let t = lap.startT, t.isFinite, t >= 0 else { return nil }
            return JSMath.roundToInt(t * 1000)
        }
        return starts.contains { $0 != nil } ? starts : nil
    }

    /// The source with the most readings inside the laps; a tie goes to the
    /// name that sorts first. Readings from two devices are never mixed.
    public static func pickSource(_ samples: [Sample], _ windows: [Window]) -> String? {
        var counts: [String: Int] = [:]
        for s in samples where s.usable && windows.contains(where: { s.inside($0) }) {
            counts[s.source, default: 0] += 1
        }
        return counts.min { a, b in a.value != b.value ? a.value > b.value : a.key < b.key }?.key
    }

    /// One lap's readings in order. The start is inclusive and the end
    /// exclusive, so a reading on the line belongs to the lap it starts.
    /// Seconds are cut to a tenth, never rounded up past the lap's end; a second
    /// reading in the same tenth is dropped.
    public static func lapReadings(_ samples: [Sample], _ window: Window) -> [HeartReading] {
        let rows = samples
            .filter { $0.usable && $0.inside(window) }
            .map { s in
                HeartReading(
                    s: ((s.middle - window.startMs) / 100).rounded(.down) / 10,
                    bpm: JSMath.roundToInt(s.bpm) ?? 0
                )
            }
            .sorted { $0.s != $1.s ? $0.s < $1.s : $0.bpm < $1.bpm }
        return rows.enumerated().filter { i, r in i == 0 || r.s != rows[i - 1].s }.map(\.element)
    }

    /// What the phone sends for a session: one source, and only the laps that
    /// got a reading. Nil when none did.
    public static func sessionHeartRate(_ samples: [Sample], _ windows: [Window]) -> SessionHeartRate? {
        guard let source = pickSource(samples, windows) else { return nil }
        let own = samples.filter { $0.source == source }
        let laps = windows
            .map { SessionHeartRate.Lap(lapNum: $0.lapNum, timeMs: $0.timeMs, readings: lapReadings(own, $0)) }
            .filter { !$0.readings.isEmpty }
        return SessionHeartRate(source: source, laps: laps)
    }

    // MARK: - What a lap may show

    public enum Detail: String, Codable, Hashable, Sendable {
        /// Too few readings to say anything.
        case none
        /// The average alone, marked with its count.
        case sparse
        /// Close enough together for a peak and a line.
        case trace
    }

    public struct Summary: Codable, Hashable, Sendable {
        public var avg: Int
        public var max: Int
        public var detail: Detail
    }

    /// The mean and the highest of a lap's readings, and how much of them may be
    /// shown. The gaps counted include the lap's own two ends. Nil for none.
    public static func heartSummary(_ readings: [HeartReading], _ timeMs: Int) -> Summary? {
        guard let first = readings.first, let last = readings.last else { return nil }
        // Gaps in tenths of a second, the readings' own step, so 15 s is 15 s.
        func tenths(_ s: Double) -> Double { JSMath.round(s * 10, 1) }
        var sum = 0
        var top = 0
        var gap = tenths(first.s)
        for (i, r) in readings.enumerated() {
            sum += r.bpm
            top = Swift.max(top, r.bpm)
            if i > 0 { gap = Swift.max(gap, tenths(r.s) - tenths(readings[i - 1].s)) }
        }
        gap = Swift.max(gap, Double(timeMs) / 100 - tenths(last.s))
        let detail: Detail =
            readings.count < MIN_READINGS ? .none
            : readings.count >= TRACE_MIN_READINGS && gap <= TRACE_MAX_GAP_S * 10 ? .trace
            : .sparse
        return Summary(avg: mean(sum, readings.count), max: top, detail: detail)
    }

    /// A lap's figures as every client words them: "158 avg · 171 peak", or
    /// "~155 avg (2 readings)" where the readings are sparse. Nil for nothing
    /// to show.
    public static func heartText(_ readings: [HeartReading], _ timeMs: Int) -> String? {
        guard let s = heartSummary(readings, timeMs), s.detail != .none else { return nil }
        return s.detail == .trace ? "\(s.avg) avg · \(s.max) peak" : "~\(s.avg) avg (\(readings.count) readings)"
    }

    /// The session's average: the mean of every reading in its timed laps, which
    /// is what a once-a-minute source is good for. Nil under ``MIN_READINGS``.
    public static func sessionHeartAvg(_ laps: [[HeartReading]]) -> Int? {
        let all = laps.joined()
        return all.count < MIN_READINGS ? nil : mean(all.reduce(0) { $0 + $1.bpm }, all.count)
    }

    private static func mean(_ sum: Int, _ n: Int) -> Int {
        JSMath.roundToInt(Double(sum) / Double(n)) ?? 0
    }

    /// A reading's place on the lap: `d` metres driven when it was taken.
    public struct Point: Codable, Hashable, Sendable {
        public var s: Double
        public var bpm: Int
        public var d: Double

        public init(s: Double, bpm: Int, d: Double) {
            self.s = s
            self.bpm = bpm
            self.d = d
        }
    }

    /// Where each reading was, by inverting the lap's elapsed-time series, so
    /// the trace shares the charts' axis in distance or in time. Empty without a
    /// speed trace.
    public static func heartSeries(
        _ readings: [HeartReading], _ speed: [Double]?, _ dStepM: Double, _ timeMs: Int?
    ) -> [Point] {
        guard let speed, speed.count >= 2 else { return [] }
        let t = ChannelGraphs.lapTimeSeries(speed, dStepM, timeMs)
        return readings.map { Point(s: $0.s, bpm: $0.bpm, d: VideoSync.gridAtElapsed(t, $0.s) * dStepM) }
    }

    // MARK: - Looking again
    // A watch or a ring can sync hours after the session, so the phone reads the
    // store again when the app is opened: at most hourly, for LOOK_DAYS.

    public static let LOOK_DAYS = 14.0
    public static let LOOK_EVERY_MS = 60.0 * 60 * 1000

    public enum PendingState: String, Codable, Hashable, Sendable {
        /// Delete the entry, and the laps' clock with it.
        case expired
        /// Looked within the hour.
        case wait
        case due
    }

    /// What to do with a session's entry now. A `lookedAtMs` in the future is a
    /// clock that was changed, not a reason to wait.
    public static func pendingState(savedAtMs: Double, lookedAtMs: Double?, nowMs: Double) -> PendingState {
        if nowMs - savedAtMs >= LOOK_DAYS * 24 * 60 * 60 * 1000 { return .expired }
        guard let lookedAtMs else { return .due }
        let since = nowMs - lookedAtMs
        return since >= 0 && since < LOOK_EVERY_MS ? .wait : .due
    }

    /// How many readings a body holds: the phone sends again only when it has
    /// more than last time.
    public static func readingCount(_ body: SessionHeartRate?) -> Int {
        body?.laps.reduce(0) { $0 + $1.readings.count } ?? 0
    }
}
