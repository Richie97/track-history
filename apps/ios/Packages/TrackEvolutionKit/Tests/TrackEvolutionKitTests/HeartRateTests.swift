import Foundation
import Testing

@testable import TrackEvolutionKit

/// The rules of `test/unit/heart-rate.test.js` that a port gets wrong, and the
/// cross-language pin against `contracts/logic/heart-rate.json`. Every reading
/// is made up.
struct HeartRateTests {
    private static let T0 = 1_750_000_000_000.0
    private let windows = HeartRate.lapWindows(Self.T0, [
        .init(timeMs: 120_000, startT: 100, endT: 220),
        .init(timeMs: 121_000, startT: 220, endT: 341),
        .init(timeMs: 122_000, startT: 500, endT: 622),
    ])
    private func at(_ s: Double, _ bpm: Double, _ source: String = "Apple Watch") -> HeartRate.Sample {
        .init(startMs: Self.T0 + s * 1000, endMs: Self.T0 + s * 1000, bpm: bpm, source: source)
    }

    @Test func aReadingOnTheLineBelongsToTheLapItStarts() {
        #expect(HeartRate.lapReadings([at(220, 160)], windows[0]).isEmpty)
        #expect(HeartRate.lapReadings([at(220, 160)], windows[1]) == [HeartReading(s: 0, bpm: 160)])
    }

    @Test func anInLapsReadingsBelongToNeitherLapBesideIt() {
        let body = HeartRate.sessionHeartRate([at(330, 150), at(400, 190), at(510, 155)], windows)
        #expect(body?.laps.map(\.lapNum) == [2, 3])
        #expect(HeartRate.readingCount(body) == 2)
    }

    @Test func twoSourcesAreNeverMixed() {
        let ring = [at(110, 150, "Oura"), at(170, 151, "Oura")]
        let watch = [at(112, 160), at(117, 161), at(122, 162)]
        let body = HeartRate.sessionHeartRate(ring + watch, windows)
        #expect(body?.source == "Apple Watch")
        #expect(HeartRate.readingCount(body) == 3)
    }

    @Test func aBodyCarriesNoTimeOfDay() throws {
        let body = try #require(HeartRate.sessionHeartRate([at(110, 150), at(170, 151)], windows))
        let json = String(decoding: try JSONEncoder().encode(body), as: UTF8.self)
        #expect(!json.contains("1750"))
        #expect(!json.contains("again"))
    }

    // MARK: - Cross-language pin

    @Test func matchesTheWebImplementationsReferenceOutput() throws {
        let f = try JSONDecoder().decode(
            Fixture.self, from: Data(contentsOf: RepoRoot.path("contracts/logic/heart-rate.json"))
        )
        #expect(HeartRate.BPM_MIN == f.constants.BPM_MIN)
        #expect(HeartRate.BPM_MAX == f.constants.BPM_MAX)
        #expect(HeartRate.MIN_READINGS == f.constants.MIN_READINGS)
        #expect(HeartRate.TRACE_MIN_READINGS == f.constants.TRACE_MIN_READINGS)
        #expect(HeartRate.TRACE_MAX_GAP_S == f.constants.TRACE_MAX_GAP_S)
        #expect(HeartRate.LOOK_DAYS == f.constants.LOOK_DAYS)
        #expect(HeartRate.LOOK_EVERY_MS == f.constants.LOOK_EVERY_MS)

        let windows = HeartRate.lapWindows(
            f.windows.startedAtMs,
            f.windows.laps.map { .init(timeMs: $0.timeMs, startT: $0.startT, endT: $0.endT) }
        )
        #expect(windows == f.windows.expected)

        #expect(f.sessions.count >= 7)
        for c in f.sessions {
            let body = HeartRate.sessionHeartRate(c.samples, windows)
            #expect(HeartRate.pickSource(c.samples, windows) == c.source, Comment(rawValue: c.name))
            #expect(body == c.body, Comment(rawValue: c.name))
            #expect(HeartRate.readingCount(body) == c.count, Comment(rawValue: c.name))
        }
        #expect(f.summaries.count >= 11)
        for c in f.summaries {
            #expect(HeartRate.heartSummary(c.readings, c.timeMs) == c.summary, Comment(rawValue: c.name))
            #expect(HeartRate.heartText(c.readings, c.timeMs) == c.text, Comment(rawValue: c.name))
        }
        for c in f.sessionAverages {
            #expect(HeartRate.sessionHeartAvg(c.laps) == c.avg)
        }
        let series = HeartRate.heartSeries(f.series.readings, f.series.speed, f.series.dStepM, f.series.timeMs)
        #expect(series.count == f.series.expected.count)
        for (got, want) in zip(series, f.series.expected) {
            #expect(got.s == want.s && got.bpm == want.bpm)
            #expect(abs(got.d - want.d) <= 1e-9)
        }
        #expect(HeartRate.heartSeries(f.series.readings, nil, 20, 9000).isEmpty)
        #expect(f.starts.count >= 5)
        for c in f.starts {
            let got = HeartRate.lapStarts(c.laps.map { .init(timeMs: $0.timeMs, startT: $0.startT, endT: $0.endT) })
            #expect(got == c.expected)
        }
        #expect(f.clocks.count >= 15)
        for c in f.clocks { #expect(HeartRatePast.clock(c.name) == c.expected, Comment(rawValue: c.name)) }
        for c in f.pending {
            let got = HeartRate.pendingState(savedAtMs: c.entry.savedAtMs, lookedAtMs: c.entry.lookedAtMs, nowMs: c.nowMs)
            #expect(got == c.state, Comment(rawValue: c.name))
        }
    }

    private struct Fixture: Decodable {
        struct Constants: Decodable {
            var BPM_MIN, BPM_MAX, TRACE_MAX_GAP_S, LOOK_DAYS, LOOK_EVERY_MS: Double
            var MIN_READINGS, TRACE_MIN_READINGS: Int
        }
        struct Lap: Decodable { var timeMs: Int; var startT, endT: Double? }
        struct Windows: Decodable { var startedAtMs: Double; var laps: [Lap]; var expected: [HeartRate.Window] }
        struct Clock: Decodable { var name: String; var expected: HeartRatePast.Session.Recorded? }
        struct Session: Decodable {
            var name: String
            var samples: [HeartRate.Sample]
            var source: String?
            var body: SessionHeartRate?
            var count: Int
        }
        struct SummaryCase: Decodable {
            var name: String
            var timeMs: Int
            var readings: [HeartReading]
            var summary: HeartRate.Summary?
            var text: String?
        }
        struct Average: Decodable { var laps: [[HeartReading]]; var avg: Int? }
        struct Series: Decodable {
            var dStepM: Double
            var timeMs: Int
            var speed: [Double]
            var readings: [HeartReading]
            var expected: [HeartRate.Point]
        }
        struct Starts: Decodable { var laps: [Lap]; var expected: [Int?]? }
        struct Entry: Decodable { var savedAtMs: Double; var lookedAtMs: Double? }
        struct Pending: Decodable { var name: String; var entry: Entry; var nowMs: Double; var state: HeartRate.PendingState }
        var constants: Constants
        var windows: Windows
        var sessions: [Session]
        var summaries: [SummaryCase]
        var sessionAverages: [Average]
        var series: Series
        var starts: [Starts]
        var clocks: [Clock]
        var pending: [Pending]
    }
}
