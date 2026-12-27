import Foundation
import Testing

@testable import TrackEvolutionKit

/// The phone's looking (NS-63), against a fake health store, a fake server and a
/// fake clock. Every reading is made up. Android's `HeartRateSyncTest` ports
/// these one for one.
@MainActor
struct HeartRateSyncTests {
    private static let T0 = 1_750_000_000_000.0
    private static let hour = HeartRate.LOOK_EVERY_MS

    private struct StoreLocked: Error {}

    /// Everything outside the sync, as knobs and records.
    @MainActor
    private final class World {
        var permission = HeartRateSync.Permission.on
        var now = HeartRateSyncTests.T0 + 30 * 60 * 1000
        var readout = HeartRateReadout()
        var readError: (any Error)?
        var reads: [(Double, Double)] = []
        var sendError: APIError?
        var sent: [(id: Int, body: SessionHeartRate)] = []
        var temp: (mapped: Int?, queued: Bool) = (nil, false)
        var file: [HeartRatePending] = []
        /// Runs while a read is out, for what can change under it.
        var duringRead: (() -> Void)?

        func sync() -> HeartRateSync {
            HeartRateSync(.init(
                permission: { self.permission },
                read: { a, b in
                    self.reads.append((a, b))
                    self.duringRead?()
                    if let error = self.readError { throw error }
                    return self.readout
                },
                send: { id, body in
                    if let error = self.sendError { throw error }
                    self.sent.append((id, body))
                },
                tempIdState: { _ in self.temp },
                load: { self.file },
                save: { self.file = $0 },
                nowMs: { self.now }
            ))
        }
    }

    private let windows = HeartRate.lapWindows(Self.T0, [
        .init(timeMs: 120_000, startT: 100, endT: 220),
        .init(timeMs: 121_000, startT: 220, endT: 341),
    ])

    /// A reading every five seconds across both laps, from one watch.
    private func watch(every step: Double = 5) -> HeartRateReadout {
        let samples = stride(from: 100.0, to: 341, by: step).map {
            HeartRate.Sample(startMs: Self.T0 + $0 * 1000, endMs: Self.T0 + $0 * 1000, bpm: 150, source: "watch-1")
        }
        return HeartRateReadout(samples: samples, names: ["watch-1": "Apple Watch"])
    }

    // MARK: - A session is saved

    @Test func aSavedSessionIsReadForItsOwnSpanAndSent() async {
        let world = World()
        world.readout = watch()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        #expect(await sync.look() == [7])
        #expect(world.reads.count == 1)
        #expect(world.reads.first?.0 == Self.T0 + 100_000)
        #expect(world.reads.first?.1 == Self.T0 + 341_000)
        #expect(world.sent.first?.id == 7)
        #expect(world.sent.first?.body.source == "Apple Watch")
        #expect(world.sent.first?.body.laps.map(\.lapNum) == [1, 2])
        #expect(world.sent.first?.body.again == nil)
        #expect(sync.entries.first?.cameUpEmpty == false)
    }

    /// An import's clock was moved by hand, and the server is told by how much.
    @Test func anImportsMovedClockGoesWithItsReadings() async {
        let world = World()
        world.readout = watch()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows, clockShiftMin: 3)
        await sync.look()
        #expect(world.sent.map(\.body.clockShiftMin) == [3])
        sync.sessionSaved(id: 8, windows: windows)
        await sync.look()
        #expect(world.sent.last?.body.clockShiftMin == nil)
    }

    @Test func withTheSwitchOffNothingIsKeptReadOrSent() async {
        let world = World()
        world.permission = .off
        world.readout = watch()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        #expect(await sync.look().isEmpty)
        #expect(world.file.isEmpty)
        #expect(world.reads.isEmpty)
        #expect(world.sent.isEmpty)
    }

    @Test func aPhoneThatHasNotBeenAskedKeepsNothing() async {
        let world = World()
        world.permission = .unknown
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        #expect(world.file.isEmpty)
    }

    @Test func aSessionWithNoTimedLapIsNotKept() {
        let world = World()
        world.sync().sessionSaved(id: 7, windows: [])
        #expect(world.file.isEmpty)
    }

    /// iOS can't tell a refusal from no data: both answer empty.
    @Test func aPermissionThatReturnsNothingSendsNothingAndSaysSo() async {
        let world = World()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        #expect(sync.entries.first?.cameUpEmpty == false)
        await sync.look()
        #expect(world.sent.isEmpty)
        #expect(sync.entries.first?.cameUpEmpty == true)
    }

    // MARK: - Looking again

    @Test func itLooksAtMostHourly() async {
        let world = World()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        await sync.look()
        world.now += Self.hour - 1
        await sync.look()
        #expect(world.reads.count == 1)
        world.now += 1
        await sync.look()
        #expect(world.reads.count == 2)
    }

    @Test func aLateSyncSendsAgainOnlyWithMoreReadings() async {
        let world = World()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        await sync.look()
        #expect(world.sent.isEmpty)

        // A ring syncs: one reading a minute.
        world.now += Self.hour
        world.readout = watch(every: 60)
        #expect(await sync.look() == [7])
        #expect(world.sent.last?.body.again == nil)

        // Nothing new: nothing sent.
        world.now += Self.hour
        #expect(await sync.look().isEmpty)
        #expect(world.sent.count == 1)

        // The watch syncs too, and says it is a repeat.
        world.now += Self.hour
        world.readout = watch()
        #expect(await sync.look() == [7])
        #expect(world.sent.count == 2)
        #expect(world.sent.last?.body.again == true)
    }

    @Test func aStoreThatCannotBeAskedIsAskedAgainNextTime() async {
        let world = World()
        world.readError = StoreLocked()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        await sync.look()
        #expect(sync.entries.first?.cameUpEmpty == false)
        world.readError = nil
        world.readout = watch()
        #expect(await sync.look() == [7])
    }

    @Test func afterFourteenDaysTheEntryAndItsClockAreGone() async {
        let world = World()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        world.now += HeartRate.LOOK_DAYS * 24 * Self.hour
        world.readout = watch()
        #expect(await sync.look().isEmpty)
        #expect(world.reads.isEmpty)
        #expect(world.file.isEmpty)
    }

    @Test func theEntryExpiresEvenBeforeTheAccountHasLoaded() async {
        let world = World()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        world.permission = .unknown
        await sync.look()
        #expect(world.file.count == 1)
        world.now += HeartRate.LOOK_DAYS * 24 * Self.hour
        await sync.look()
        #expect(world.file.isEmpty)
    }

    // MARK: - A session saved offline

    @Test func aTempSessionWaitsForTheQueueThenGoesUnderItsRealId() async {
        let world = World()
        world.readout = watch()
        world.temp = (nil, true)
        let sync = world.sync()
        sync.sessionSaved(id: -3, windows: windows)
        #expect(await sync.look().isEmpty)
        #expect(world.reads.isEmpty)
        #expect(world.file.map(\.sessionId) == [-3])

        world.temp = (42, false)
        #expect(await sync.look() == [42])
        #expect(world.sent.first?.id == 42)
        #expect(world.file.map(\.sessionId) == [42])
    }

    @Test func aTempSessionTheServerRefusedIsForgotten() async {
        let world = World()
        world.temp = (nil, false)
        let sync = world.sync()
        sync.sessionSaved(id: -3, windows: windows)
        await sync.look()
        #expect(world.file.isEmpty)
    }

    // MARK: - Switched off, deleted, refused

    @Test func turningTheSwitchOffForgetsEverythingWaiting() async {
        let world = World()
        world.readout = watch()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        world.permission = .off
        await sync.look()
        #expect(world.reads.isEmpty)
        #expect(world.file.isEmpty)
    }

    @Test func turningTheSwitchOffDuringAReadSendsNothing() async {
        let world = World()
        world.readout = watch()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        sync.sessionSaved(id: 8, windows: windows)
        world.duringRead = { world.permission = .off }
        await sync.look()
        #expect(world.reads.count == 1)
        #expect(world.sent.isEmpty)
    }

    @Test func aSessionForgottenDuringAReadIsNotSent() async {
        let world = World()
        world.readout = watch()
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        world.duringRead = { sync.forget(sessionId: 7) }
        await sync.look()
        #expect(world.sent.isEmpty)
        #expect(world.file.isEmpty)
    }

    @Test func aRefusalForGoodStopsTheLooking() async {
        for status in [400, 404, 409, 413] {
            let world = World()
            world.readout = watch()
            world.sendError = .server(status: status, message: "no")
            let sync = world.sync()
            sync.sessionSaved(id: 7, windows: windows)
            await sync.look()
            #expect(world.file.isEmpty, "\(status)")
        }
    }

    @Test func aFailureOnTheWayIsTriedAgainAtTheNextOpening() async {
        for error in [APIError.transport("offline"), .server(status: 503, message: "busy"), .unauthorized("sign in")] {
            let world = World()
            world.readout = watch()
            world.sendError = error
            let sync = world.sync()
            sync.sessionSaved(id: 7, windows: windows)
            await sync.look()
            #expect(world.file.first?.lookedAtMs == nil)
            world.sendError = nil
            #expect(await sync.look() == [7])
        }
    }

    // MARK: - What is stored and said

    @Test func theFileComesBackAsItWas() throws {
        let entry = HeartRatePending(sessionId: 7, savedAtMs: Self.T0, windows: windows, lookedAtMs: nil, sentReadings: 3)
        let back = try JSONDecoder().decode([HeartRatePending].self, from: JSONEncoder().encode([entry]))
        #expect(back == [entry])
    }

    /// Apple names a watch after its owner. The owner's name never leaves.
    @Test func anAppleSourceIsNamedByWhatItIs() {
        let name = HeartRateSource.name(
            bundleId: "com.apple.health.0F4A", name: "Alex's Apple Watch", productType: "Watch7,3"
        )
        #expect(name == "Apple Watch")
        #expect(HeartRateSource.name(bundleId: "com.apple.health.0F4B", name: "Alex's iPhone", productType: "iPhone18,1") == "iPhone")
        #expect(HeartRateSource.name(bundleId: "com.apple.Health", name: "Alex's Health", productType: nil) == "Apple Health")
        #expect(HeartRateSource.name(bundleId: "com.ouraring.oura", name: " Oura ", productType: "iPhone18,1") == "Oura")
        #expect(HeartRateSource.name(bundleId: "x.y", name: String(repeating: "a", count: 60), productType: nil).count == 40)
    }

    /// A key with no name is never sent as it stands.
    @Test func aSourceWithNoNameIsNotSentByItsKey() async {
        let world = World()
        world.readout = watch()
        world.readout.names = [:]
        let sync = world.sync()
        sync.sessionSaved(id: 7, windows: windows)
        await sync.look()
        #expect(world.sent.first?.body.source == "Health app")
    }
}
