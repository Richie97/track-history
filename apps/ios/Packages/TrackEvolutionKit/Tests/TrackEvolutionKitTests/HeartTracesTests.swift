import Foundation
import Testing

@testable import TrackEvolutionKit

/// What the screens draw of heart rate (NS-63). Every reading is made up.
struct HeartTracesTests {
    /// 100 km/h all the way round, on a 20 m grid.
    private let channels = SessionChannels(v: 1, dStepM: 20, laps: [
        LapChannels(n: 1, timeMs: 72_000, speed: Array(repeating: 100, count: 101)),
        LapChannels(n: 2, timeMs: 73_000, speed: Array(repeating: 100, count: 101)),
    ])
    private let laps = [
        Lap(id: 11, sessionId: 1, lapNum: 1, timeMs: 72_000),
        Lap(id: 12, sessionId: 1, lapNum: 2, timeMs: 73_000),
    ]

    private func row(_ lapId: Int, every step: Double, to end: Double) -> EventHeartRate.Lap {
        let readings = stride(from: 0.0, to: end, by: step).map { HeartReading(s: $0, bpm: 150 + Int($0 / 10)) }
        return EventHeartRate.Lap(lapId: lapId, source: "Apple Watch", avg: 153, max: 157, readings: readings)
    }

    @Test func onlyALapWithCloseReadingsGetsATrace() {
        let byLap = HeartRate.heartByLap([row(11, every: 5, to: 72), row(12, every: 60, to: 73)])
        let traces = HeartRate.heartTraces(laps, channels, byLap)
        #expect(traces.keys.sorted() == [0])
        #expect(traces[0]?.count == 15)
        #expect(traces[0]?.first?.d == 0)
    }

    @Test func aLapWithNoChannelsHasNoTrace() {
        let typed = [Lap(id: 13, sessionId: 1, lapNum: 1, timeMs: 80_000)]
        #expect(HeartRate.heartTraces(typed, channels, HeartRate.heartByLap([row(13, every: 5, to: 80)])).isEmpty)
    }

    @Test func aPlaceBetweenTwoReadingsIsOnTheLineAndOffItsEndsIsNothing() {
        let series = [
            HeartRate.Point(s: 1, bpm: 150, d: 100), HeartRate.Point(s: 6, bpm: 160, d: 300),
            HeartRate.Point(s: 11, bpm: 156, d: 300),
        ]
        #expect(HeartRate.heartAt(series, 100) == 150)
        #expect(HeartRate.heartAt(series, 200) == 155)
        #expect(HeartRate.heartAt(series, 300) == 160)
        #expect(HeartRate.heartAt(series, 99) == nil)
        #expect(HeartRate.heartAt(series, 301) == nil)
        #expect(HeartRate.heartAt([], 100) == nil)
        #expect(HeartRate.heartAt(nil, 100) == nil)
    }

    @Test func aFlatLineStillHasRoomRoundIt() {
        let flat = [0: [HeartRate.Point(s: 0, bpm: 150, d: 0), HeartRate.Point(s: 5, bpm: 150, d: 100)]]
        #expect(HeartRate.heartDomain(flat)?.low == 148)
        #expect(HeartRate.heartDomain(flat)?.high == 152)
        #expect(HeartRate.heartDomain([:]) == nil)
    }

    @Test func theSessionAverageCountsEveryLapsReadings() {
        let one = EventHeartRate.Lap(lapId: 11, source: "Oura", avg: 150, max: 150, readings: [HeartReading(s: 30, bpm: 150)])
        let two = EventHeartRate.Lap(lapId: 12, source: "Oura", avg: 156, max: 156, readings: [HeartReading(s: 30, bpm: 156)])
        #expect(HeartRate.heartStat(laps, HeartRate.heartByLap([one]))?.avg == nil)
        let stat = HeartRate.heartStat(laps, HeartRate.heartByLap([one, two]))
        #expect(stat?.avg == 153)
        #expect(stat?.source == "Oura")
    }
}
