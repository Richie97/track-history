import Foundation
import Testing

@testable import TrackEvolutionKit

/// Heart rate for sessions imported earlier (NS-63 ticket 4). Every file name and
/// every reading is made up.
struct HeartRatePastTests {
    private let eastern = TimeZone(identifier: "America/New_York")!

    private func session(
        date: String = "2026-05-02", time: String = "09:15:00", start: String = "2026-05-02", days: Int = 1,
        starts: [Int?] = [141_200, 270_100]
    ) -> HeartRatePast.Session {
        .init(
            id: 1, eventId: 1, trackName: "Test Ring", startDate: start, days: days, file: "260502_091500_00001_.mp4",
            recorded: .init(date: date, time: time),
            laps: [128_900, 127_300].enumerated().map { .init(lapNum: $0 + 1, timeMs: $1, startMs: starts[$0]) }
        )
    }

    private func iso(_ text: String) -> Double {
        ISO8601DateFormatter().date(from: text)!.timeIntervalSince1970 * 1000
    }

    @Test func theFileClockIsReadInTheZoneOnThatDay() {
        #expect(HeartRatePast.start(of: session(), in: eastern) == .init(ms: iso("2026-05-02T13:15:00Z"), usedEventDate: false))
        // Winter time, five hours behind rather than four.
        let winter = session(date: "2026-12-05", start: "2026-12-05")
        #expect(HeartRatePast.start(of: winter, in: eastern)?.ms == iso("2026-12-05T14:15:00Z"))
    }

    @Test func theDriverCanMoveIt() {
        #expect(HeartRatePast.start(of: session(), in: eastern, shiftMinutes: -64)?.ms == iso("2026-05-02T12:11:00Z"))
        // Across midnight.
        #expect(HeartRatePast.start(of: session(time: "00:10:00"), in: eastern, shiftMinutes: -30)?.ms == iso("2026-05-02T03:40:00Z"))
    }

    @Test func aRecordingStartsFromTheClockItsEventWasLeftWith() {
        var lined = session()
        #expect(HeartRatePast.clockShift([lined]) == nil)
        lined.clockShiftMin = -3
        #expect(HeartRatePast.clockShift([lined, session()]) == -3)
        lined.clockShiftMin = 0
        #expect(HeartRatePast.clockShift([session(), lined]) == 0)
    }

    /// The fixture carries no date inside, as some recordings don't.
    @Test func aFileWithNoDateInsideTakesItsNames() throws {
        let named = try Telemetry.parseTelemetryFile(try VideoFixtures.source("pdr-beacons.mp4"), name: "260502_091500_00001_.mp4")
        #expect(named.date == "2026-05-02")
        #expect(named.time == "09:15:00")
        let plain = try Telemetry.parseTelemetryFile(try VideoFixtures.source("pdr-beacons.mp4"), name: "lap.mp4")
        #expect(plain.date == nil)
    }

    @Test func aDateThatCannotBeTheEventsGivesWayToTheEventsOwn() {
        let wrong = session(date: "2019-01-01")
        #expect(HeartRatePast.start(of: wrong, in: eastern) == .init(ms: iso("2026-05-02T13:15:00Z"), usedEventDate: true))
        // Two days: nothing says which.
        #expect(HeartRatePast.start(of: session(date: "2019-01-01", days: 2), in: eastern) == nil)
        // An event logged a day short is believed over its own dates.
        #expect(HeartRatePast.start(of: session(date: "2026-05-03"), in: eastern)?.usedEventDate == false)
        #expect(HeartRatePast.start(of: session(date: "2026-05-05", days: 2), in: eastern)?.usedEventDate == false)
        #expect(HeartRatePast.start(of: session(date: "2026-05-05"), in: eastern)?.usedEventDate == true)
    }

    @Test func aLapWithNoPlaceGetsNoWindow() {
        #expect(HeartRatePast.windows(session(starts: [nil, nil]), startedAtMs: 0).isEmpty)
        #expect(!session(starts: [nil, nil]).isReady)
        #expect(HeartRatePast.windows(session(starts: [141_200, nil]), startedAtMs: 1000) == [
            .init(lapNum: 1, timeMs: 128_900, startMs: 142_200, endMs: 271_100)
        ])
    }

    @Test func theSpanIsTheLeastItCanBe() {
        #expect(HeartRatePast.spanMs(session()) == 397_400)
        #expect(HeartRatePast.spanMs(session(starts: [nil, nil])) == 256_200)
    }

    @Test func aRecordingReadAgainPlacesOnlyTheLapsItAgreesOn() {
        let s = session(starts: [nil, nil])
        let read: [HeartRate.TimedLap] = [
            .init(timeMs: 128_900, startT: 141.2, endT: 270.1), .init(timeMs: 127_300, startT: 270.1, endT: 397.4),
            .init(timeMs: 130_000, startT: 397.4, endT: 527.4),
        ]
        #expect(HeartRatePast.lapStarts(s, parsed: read) == [
            .init(lapNum: 1, timeMs: 128_900, startMs: 141_200), .init(lapNum: 2, timeMs: 127_300, startMs: 270_100),
        ])
        #expect(HeartRatePast.lapStarts(s, parsed: [.init(timeMs: 128_901, startT: 1, endT: 2)]) == nil)
        #expect(HeartRatePast.lapStarts(s, parsed: [.init(timeMs: 128_900, startT: nil, endT: nil)]) == nil)
        #expect(HeartRatePast.lapStarts(s, parsed: []) == nil)
    }

    @Test func aFileIsFoundWhateverItsCase() {
        #expect(HeartRatePast.sameFile("260502_091500_00001_.MP4", "260502_091500_00001_.mp4 "))
        #expect(!HeartRatePast.sameFile("260502_091500_00001_.mp4", "260502_091500_00002_.mp4"))
    }

    // MARK: - What was found

    private func at(_ s: Double, _ bpm: Double, _ source: String = "w") -> HeartRate.Sample {
        .init(startMs: s * 1000, endMs: s * 1000, bpm: bpm, source: source)
    }

    @Test func theAverageIsOneSourcesAndNeedsTwoReadings() {
        let names = ["w": "Apple Watch", "r": "Ring"]
        let readout = HeartRateReadout(samples: [at(10, 140), at(20, 151), at(15, 60, "r"), at(500, 200)], names: names)
        let found = HeartRatePast.average(readout, from: 0, to: 100_000)
        #expect(found?.bpm == 146)
        #expect(found?.source == "Apple Watch")
        #expect(HeartRatePast.average(readout, from: 400_000, to: 600_000) == nil)
        #expect(HeartRatePast.average(HeartRateReadout(), from: 0, to: 100_000) == nil)
    }

    @Test func theChartIsAMeanAMinuteWithItsHolesLeft() {
        let readout = HeartRateReadout(samples: [at(1, 100), at(59, 110), at(60, 120), at(200, 130), at(5, 70, "r")])
        let minutes = HeartRatePast.minutes(readout, from: 0, to: 600_000)
        #expect(minutes.map(\.bpm) == [105, 120, 130])
        #expect(minutes.map(\.ms) == [30_000, 90_000, 210_000])
        #expect(HeartRatePast.minutes(readout, from: 10, to: 10).isEmpty)
    }

    @Test func aDraftSendsStartsOnlyWhenItHasThem() throws {
        func body(_ d: SessionDraft) throws -> String { String(decoding: try JSONEncoder().encode(d), as: UTF8.self) }
        #expect(try body(SessionDraft(laps: [90_000], lapStarts: [1200])).contains("\"lap_starts\":[1200]"))
        #expect(try body(SessionDraft(laps: [90_000, 91_000], lapStarts: [1200, nil])).contains("\"lap_starts\":[1200,null]"))
        #expect(try !body(SessionDraft(laps: [90_000])).contains("lap_starts"))
    }
}
