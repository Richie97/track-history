import Foundation

/// What a screen draws of a session's heart rate (NS-63): the ports of
/// `heartTraces`, `heartAt` and the chart's value range in
/// `public/js/heart-rate-view.js`.
extension HeartRate {
    /// Heart rate lags effort, and a chart beside the speed trace invites the
    /// opposite reading. `HEART_LAG_NOTE` on the web, word for word.
    public static let HEART_LAG_NOTE =
        "Heart rate lags effort by several seconds or more, so a rise may belong to the corners before it."

    /// An event's answer by lap id.
    public static func heartByLap(_ laps: [EventHeartRate.Lap]) -> [Int: EventHeartRate.Lap] {
        Dictionary(laps.map { ($0.lapId, $0) }, uniquingKeysWith: { _, last in last })
    }

    /// Each channel lap's drawable trace, by its index in `channels.laps` — only
    /// for laps whose readings are close enough together to draw.
    public static func heartTraces(
        _ laps: [Lap], _ channels: SessionChannels, _ byLap: [Int: EventHeartRate.Lap]
    ) -> [Int: [Point]] {
        guard !byLap.isEmpty else { return [:] }
        var out: [Int: [Point]] = [:]
        for match in ChannelGraphs.matchLapsToChannels(laps, channels.laps) where match.hasChannels {
            guard let row = byLap[match.lap.id],
                  heartSummary(row.readings, match.lap.timeMs)?.detail == .trace
            else { continue }
            let series = heartSeries(row.readings, channels.laps[match.chIdx].speed, channels.dStepM, match.lap.timeMs)
            if !series.isEmpty { out[match.chIdx] = series }
        }
        return out
    }

    /// The bpm the drawn line has at a place on the lap, or nil off its ends.
    public static func heartAt(_ series: [Point]?, _ d: Double) -> Double? {
        guard let series, let first = series.first, let last = series.last, d >= first.d, d <= last.d else { return nil }
        for i in series.indices.dropFirst() {
            let a = series[i - 1]
            let b = series[i]
            guard d <= b.d else { continue }
            guard b.d > a.d else { return Double(b.bpm) }
            return Double(a.bpm) + Double(b.bpm - a.bpm) * (d - a.d) / (b.d - a.d)
        }
        return Double(first.bpm)
    }

    /// The chart's value range: every trace's, with 8% and at least 2 bpm of
    /// room, so a flat line isn't drawn on the frame.
    public static func heartDomain(_ traces: [Int: [Point]]) -> (low: Double, high: Double)? {
        let bpm = traces.values.joined().map(\.bpm)
        guard let low = bpm.min(), let high = bpm.max() else { return nil }
        let pad = max(Double(high - low) * 0.08, 2)
        return (Double(low) - pad, Double(high) + pad)
    }

    /// The session's average for its stats strip, and the source it came from.
    public static func heartStat(
        _ laps: [Lap], _ byLap: [Int: EventHeartRate.Lap]
    ) -> (avg: Int, source: String)? {
        let rows = laps.compactMap { byLap[$0.id] }
        guard let avg = sessionHeartAvg(rows.map(\.readings)), let source = rows.first?.source else { return nil }
        return (avg, source)
    }
}
