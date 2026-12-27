import Foundation
import TrackEvolutionKit
import XCTest

@testable import TrackEvolution

/// The app's half of heart rate (NS-63): what a page and Settings say, whose
/// pages show it, and the file the looking is kept in. The rules of the looking
/// are the Kit's (`HeartRateSyncTests`). Every reading is made up.
@MainActor
final class HeartRateTests: XCTestCase {
    private let laps = [
        Lap(id: 11, sessionId: 1, lapNum: 6, timeMs: 121_240),
        Lap(id: 12, sessionId: 1, lapNum: 7, timeMs: 122_100),
        Lap(id: 13, sessionId: 1, lapNum: 8, timeMs: 123_870),
    ]

    private func row(_ lapId: Int, _ readings: [HeartReading]) -> EventHeartRate.Lap {
        EventHeartRate.Lap(lapId: lapId, source: "Apple Watch", avg: 0, max: 0, readings: readings)
    }

    /// The spec's three laps: a watch, a ring, and one reading.
    private var heart: [Int: EventHeartRate.Lap] {
        HeartRate.heartByLap([
            row(11, stride(from: 0.0, to: 121, by: 5).map { HeartReading(s: $0, bpm: 158) }),
            row(12, [HeartReading(s: 20, bpm: 154), HeartReading(s: 80, bpm: 156)]),
            row(13, [HeartReading(s: 20, bpm: 150)]),
        ])
    }

    func testALapSaysOnlyWhatItsReadingsCanCarry() {
        XCTAssertEqual(EventScreen.heartText(laps[0], heart), "158 avg · 158 peak")
        XCTAssertEqual(EventScreen.heartText(laps[1], heart), "~155 avg (2 readings)")
        XCTAssertNil(EventScreen.heartText(laps[2], heart))
        XCTAssertNil(EventScreen.heartText(laps[0], [:]))
    }

    func testARowReadsItsHeartRateAloud() {
        let text = EventScreen.heartText(laps[0], heart)
        XCTAssertEqual(
            EventScreen.lapSpoken(laps[0], comments: nil, heart: text), "Lap 6 · 2:01.24, heart rate 158 avg · 158 peak"
        )
        XCTAssertEqual(EventScreen.lapSpoken(laps[2], comments: nil, heart: nil), "Lap 8 · 2:03.87")
    }

    /// An empty first answer is normal: a watch syncs later. The two things a
    /// driver can check are said once an hour has gone by.
    func testAnEmptyAnswerSaysToWaitAndThenWhatToCheck() {
        let saved = 1_750_000_000_000.0
        XCTAssertTrue(HeartRateController.emptyNote(savedAtMs: saved, nowMs: saved + 60_000).hasPrefix("No heart rate yet."))
        XCTAssertEqual(
            HeartRateController.emptyNote(savedAtMs: saved, nowMs: saved + HeartRate.LOOK_EVERY_MS),
            "No heart rate found for this session. Check that a workout was running, and that Track Evolution can read Heart Rate in the Health app."
        )
    }

    /// Only a phone recording has a clock to match by.
    func testAnImportHasNoClock() {
        let lap = ParsedLap(timeMs: 120_000, estimated: false, startT: 10, endT: 130)
        let recorded = ParsedTelemetry(kind: .live, date: nil, time: nil, durationS: 200, laps: [lap], gps: nil, needsLine: false)
        let imported = ParsedTelemetry(kind: .pdr, date: nil, time: nil, durationS: 200, laps: [lap], gps: nil, needsLine: false)
        XCTAssertEqual(HeartRateController.windows(recorded, startedAtMs: 1000).map(\.startMs), [11_000])
        XCTAssertTrue(HeartRateController.windows(recorded, startedAtMs: nil).isEmpty)
        XCTAssertTrue(HeartRateController.windows(imported, startedAtMs: 1000).isEmpty)
    }

    /// Never a student's, never the sample's, and nothing with no account loaded.
    func testNothingIsShownUntilTheSwitchIsOn() {
        let heart = HeartRateController(auth: AuthController(), health: NoHealth(), file: PendingFile(folder: folder()))
        XCTAssertFalse(heart.shows(in: .me))
        XCTAssertFalse(heart.shows(in: .sample))
        XCTAssertFalse(heart.isOn)
    }

    /// The system refuses before anything is asked of the server, so the switch
    /// stays as it was and the page has the system's own words to show.
    func testAPhoneThatCannotAskLeavesTheSwitchOff() async {
        let health = CannotAsk()
        let heart = HeartRateController(auth: AuthController(), health: health, file: PendingFile(folder: folder()))
        do {
            try await heart.turnOn()
            XCTFail("turned on")
        } catch {
            XCTAssertTrue(error is CannotAsk.Refused, "\(error)")
            XCTAssertEqual(heartRateFailure(error), "Missing entitlement.")
        }
        XCTAssertFalse(heart.isOn)
        XCTAssertFalse(heart.phoneAsked)
    }

    func testTheSettingIsAbsentWithNoHealthStoreUnlessThereIsASwitchToTurnOff() {
        XCTAssertTrue(HeartRateSettingsCard.isShown(available: true, on: false))
        XCTAssertFalse(HeartRateSettingsCard.isShown(available: false, on: false))
        XCTAssertTrue(HeartRateSettingsCard.isShown(available: false, on: true))
    }

    func testTheLastReadingLine() {
        XCTAssertEqual(HeartRateSettingsCard.lastLine(nil), "No session has a reading yet.")
    }

    // MARK: - Sync rates

    private func past(_ id: Int, event: Int = 1, starts: [Int?] = [60_000], has: Bool = false) -> HeartRatePast.Session {
        .init(
            id: id, eventId: event, trackName: "Test Ring", startDate: "2026-05-02", file: "260502_091500_0000\(id)_.mp4",
            recorded: .init(date: "2026-05-02", time: "09:15:00"), hasHeartRate: has,
            laps: [.init(lapNum: 1, timeMs: 120_000, startMs: starts[0])]
        )
    }

    func testPastSessionsAreGroupedInTheServersOrder() {
        let events = HeartRatePastModel.group([past(3, event: 9), past(1), past(4, event: 9, has: true), past(2)])
        XCTAssertEqual(events.map(\.id), [9, 1])
        XCTAssertEqual(events[0].sessions.map(\.id), [3, 4])
        XCTAssertEqual(HeartRatePastScreen.summary(events[0]), "2 recordings, 1 with heart rate")
        XCTAssertEqual(HeartRatePastScreen.summary(events[1]), "2 recordings")
    }

    func testTheClockSaysHowFarItWasMoved() {
        XCTAssertEqual(HeartRatePastModel.shiftText(0), "Used as it is")
        XCTAssertEqual(HeartRatePastModel.shiftText(4), "Moved 4 min later")
        XCTAssertEqual(HeartRatePastModel.shiftText(-61), "Moved 1 h 1 min earlier")
        let model = HeartRatePastModel()
        for _ in 0..<20 { model.move(1, by: 60) }
        XCTAssertEqual(model.shift[1], HeartRatePastModel.MAX_SHIFT_H * 60)
    }

    func testTheChartKeepsBothPlacesInViewAndSpeaksTheComparison() {
        let hour = 3_600_000.0
        let domain = HeartRateDayChart.domain(base: 10 * hour...11 * hour, recordings: [12 * hour...13 * hour])
        XCTAssertEqual(domain, 9 * hour...14 * hour)
        XCTAssertNil(HeartRateDayChart.domain(base: nil, recordings: []))
        let minutes = [HeartRatePast.Minute(ms: 1, bpm: 80), HeartRatePast.Minute(ms: 10, bpm: 150)]
        XCTAssertEqual(HeartRateDayChart.spoken(minutes, [5...15]), "150 average during recordings, 80 average outside them")
        XCTAssertEqual(HeartRateDayChart.spoken([], [5...15]), "No heart rate")
    }

    /// An import says where its laps began; a phone recording never does.
    func testOnlyAnImportSendsItsLapStarts() {
        let lap = ParsedLap(timeMs: 120_000, estimated: false, startT: 10.5, endT: 130.5)
        let imported = ParsedTelemetry(kind: .pdr, date: nil, time: nil, durationS: 200, laps: [lap], gps: nil, needsLine: false)
        let recorded = ParsedTelemetry(kind: .live, date: nil, time: nil, durationS: 200, laps: [lap], gps: nil, needsLine: false)
        XCTAssertEqual(ReviewModel.lapStarts(imported), [10_500])
        XCTAssertNil(ReviewModel.lapStarts(recorded))
    }

    // MARK: - The file

    private func folder() -> URL {
        URL.temporaryDirectory.appending(path: "heart-\(UUID().uuidString)", directoryHint: .isDirectory)
    }

    func testTheFileIsOutOfBackupsAndGoesWithItsLastEntry() throws {
        let dir = folder()
        let file = PendingFile(folder: dir)
        // Nothing waiting: not even the folder.
        file.save([])
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.path))

        let entry = HeartRatePending(sessionId: 7, savedAtMs: 1, windows: [.init(lapNum: 1, timeMs: 2, startMs: 3, endMs: 5)])
        file.save([entry])
        XCTAssertEqual(PendingFile(folder: dir).load(), [entry])
        XCTAssertEqual(try dir.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)

        file.save([])
        XCTAssertTrue(file.load().isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.appending(path: "pending.json").path))
    }

    // MARK: - The plist

    /// What the system's own sheet shows. Without the first the app is ended when
    /// it asks.
    func testThePurposeStringIsThere() {
        let words = Bundle.main.object(forInfoDictionaryKey: "NSHealthShareUsageDescription") as? String
        XCTAssertEqual(words?.contains("only you can see it"), true)
    }
}

/// A phone with no health store: any read is a failure of the test.
@MainActor
private struct NoHealth: HealthReading {
    let isAvailable = false
    func hasBeenAsked() async -> Bool { false }
    func ask() async throws { XCTFail("asked") }
    func heartRate(from startMs: Double, to endMs: Double) async throws -> HeartRateReadout {
        XCTFail("read")
        return HeartRateReadout()
    }
}

/// A build the system won't show its sheet for.
@MainActor
private struct CannotAsk: HealthReading {
    struct Refused: LocalizedError { let errorDescription: String? = "Missing entitlement." }

    let isAvailable = true
    func hasBeenAsked() async -> Bool { false }
    func ask() async throws { throw Refused() }
    func heartRate(from startMs: Double, to endMs: Double) async throws -> HeartRateReadout { HeartRateReadout() }
}
