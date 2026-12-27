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
        XCTAssertEqual(model.shift(1), HeartRatePastModel.MAX_SHIFT_H * 60)
    }

    /// Reopening an event starts from the clock it was left with, for a recording
    /// that hasn't been lined up yet too.
    func testTheClockIsRememberedWithItsSessions() {
        let model = HeartRatePastModel()
        var first = past(1, has: true), second = past(2, has: true)
        first.clockShiftMin = 3
        second.clockShiftMin = 5
        model.show([first, second, past(3)])
        XCTAssertEqual(model.shift(1), 5)
        XCTAssertEqual([first, second, past(3)].map { model.shift(of: $0) }, [3, 5, 5])
        model.move(1, by: -4)
        XCTAssertEqual(model.shift(1), 1)
        XCTAssertEqual([first, second, past(3)].map { model.shift(of: $0) }, [-1, 1, 1])
        XCTAssertEqual(model.moved[1], -4)
    }

    func testTheChartKeepsBothPlacesInViewAndSpeaksTheComparison() {
        let hour = 3_600_000.0
        let base = 10 * hour...11 * hour
        // A nudge moves the blocks, not the hours they are drawn on.
        for moved in [0, 0.05, 1] {
            let there = (10 + moved) * hour...(11 + moved) * hour
            XCTAssertEqual(HeartRateDayChart.domain(base: base, recordings: [there]), 8 * hour...13 * hour)
        }
        XCTAssertEqual(HeartRateDayChart.domain(base: base, recordings: [12 * hour...13 * hour]), 6 * hour...15 * hour)
        XCTAssertEqual(HeartRateDayChart.domain(base: base, recordings: [22 * hour...23 * hour]), -3 * hour...24 * hour)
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

    // MARK: - An import's review

    private func minutes(_ from: Double, _ count: Int, bpm: Double = 150) -> HeartRateReadout {
        .init(
            samples: (0..<count).map { .init(startMs: from + Double($0) * 5000, endMs: from + Double($0) * 5000, bpm: bpm, source: "w") },
            names: ["w": "Apple Watch"]
        )
    }

    func testAnImportGetsHeartRateWhereItsFileSaysItWas() throws {
        let model = HeartRateImportModel(zone: TimeZone(identifier: "UTC")!)
        let session = past(1)
        let day = try XCTUnwrap(model.days([session]).first)
        XCTAssertEqual(day.id, "2026-05-02")
        let start = day.startMs + (9 * 60 + 15) * 60_000
        XCTAssertEqual(model.range(session)?.lowerBound, start)

        // Nothing read yet, so nothing is promised to the save.
        XCTAssertTrue(model.windows(1, of: [session]).isEmpty)
        // Its lap began a minute in and took two.
        let readout = minutes(start + 60_000, 24)
        model.found[day.id] = .read(readout)
        XCTAssertEqual(model.count(day, readout), 1)
        XCTAssertEqual(model.windows(1, of: [session]).map(\.startMs), [start + 60_000])
        XCTAssertTrue(model.windows(2, of: [session]).isEmpty)

        model.isOn = false
        XCTAssertTrue(model.windows(1, of: [session]).isEmpty)
    }

    func testMovingTheClockMovesWhatAnImportSaves() throws {
        let model = HeartRateImportModel(zone: TimeZone(identifier: "UTC")!)
        let session = past(1)
        let day = try XCTUnwrap(model.days([session]).first)
        // The watch says an hour after the file does.
        let there = day.startMs + (10 * 60 + 16) * 60_000
        let readout = minutes(there, 24)
        model.found[day.id] = .read(readout)
        XCTAssertEqual(model.count(day, readout), 0)
        XCTAssertTrue(model.windows(1, of: [session]).isEmpty)
        model.move(by: 60)
        XCTAssertEqual(model.windows(1, of: [session]).map(\.startMs), [there])
        // The day it was read for hasn't moved.
        XCTAssertEqual(model.days([session]).map(\.id), [day.id])
    }

    func testAnImportStartsFromTheClockItsEventWasLeftWith() async {
        let model = HeartRateImportModel()
        await model.remember(eventId: 4) { $0 == 4 ? 3 : nil }
        XCTAssertEqual(model.shift, 3)
        await model.remember(eventId: 5) { _ in nil }
        XCTAssertEqual(model.shift, 0)
        // Moved by hand, it stays.
        model.move(by: 1)
        await model.remember(eventId: 4) { _ in 3 }
        XCTAssertEqual(model.shift, 1)
    }

    func testABatchIsReadADayAtATime() {
        let model = HeartRateImportModel(zone: TimeZone(identifier: "UTC")!)
        var later = past(2)
        later.recorded.date = "2026-05-03"
        // A car that thinks it is 2019, on a one-day event.
        var wrong = past(3)
        wrong.recorded.date = "2019-01-01"
        let days = model.days([later, past(1), wrong])
        XCTAssertEqual(days.map(\.id), ["2026-05-02", "2026-05-03"])
        XCTAssertEqual(days[0].sessions.map(\.id), [1, 3])
        XCTAssertEqual(days.map(\.usesEventDate), [true, false])
        XCTAssertEqual(HeartRateImportModel.foundText(2, of: 2), "Heart rate found for all 2 recordings.")
        XCTAssertEqual(HeartRateImportModel.foundText(1, of: 2), "Heart rate found for 1 of 2 recordings.")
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
