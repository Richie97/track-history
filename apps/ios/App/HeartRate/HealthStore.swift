import Foundation
import HealthKit
import TrackEvolutionKit

/// Where this phone's heart rate comes from (NS-63). A protocol so the rules
/// above it run against a fake: no test can put a reading in a real store.
@MainActor
protocol HealthReading {
    /// Whether this device has a health store at all. A Mac running the iPhone
    /// app doesn't.
    var isAvailable: Bool { get }
    /// Whether the system's permission sheet has already been answered here. What
    /// was answered is never told: Apple keeps a refusal from the app.
    func hasBeenAsked() async -> Bool
    func ask() async throws
    /// Every heart-rate reading between two instants, epoch ms.
    func heartRate(from startMs: Double, to endMs: Double) async throws -> HeartRateReadout
    /// The first moment this app may read, where the driver has limited it. Nil for
    /// no limit, or none that can be told: anything before it is unknown, which is
    /// not the same as empty.
    func earliestReadable() async -> Date?
}

extension HealthReading {
    func earliestReadable() async -> Date? { nil }
}

/// Apple Health, for reading heart rate and nothing else. The app writes nothing
/// to it.
struct AppleHealth: HealthReading {
    private static let heartRate = HKQuantityType(.heartRate)
    private static let perMinute = HKUnit.count().unitDivided(by: .minute())

    private let store = HKHealthStore()

    var isAvailable: Bool { HKHealthStore.isHealthDataAvailable() }

    func hasBeenAsked() async -> Bool {
        guard isAvailable else { return false }
        let status = try? await store.statusForAuthorizationRequest(toShare: [], read: [Self.heartRate])
        return status == .unnecessary
    }

    func ask() async throws {
        try await store.requestAuthorization(toShare: [], read: [Self.heartRate])
    }

    /// From iOS 27 a driver can share only the most recent part of their history.
    func earliestReadable() async -> Date? {
        #if compiler(>=6.4)
        if #available(iOS 27.0, *) {
            let dates = try? await store.earliestAuthorizedSampleDate(for: [Self.heartRate])
            return dates?[Self.heartRate]
        }
        #endif
        return nil
    }

    /// Read as a series, not as plain samples: Apple rewrites older workouts as
    /// condensed series, which a sample query answers as one averaged value.
    func heartRate(from startMs: Double, to endMs: Double) async throws -> HeartRateReadout {
        let span = HKQuery.predicateForSamples(
            withStart: Date(timeIntervalSince1970: startMs / 1000),
            end: Date(timeIntervalSince1970: endMs / 1000)
        )
        let descriptor = HKQuantitySeriesSampleQueryDescriptor(
            predicate: .quantitySample(type: Self.heartRate, predicate: span),
            options: [.includeSample]
        )
        var out = HeartRateReadout()
        for try await entry in descriptor.results(for: store) {
            guard let revision = entry.sample?.sourceRevision else { continue }
            // The bundle id alone is one per app, and a model is one per kind of
            // watch. Together they keep two devices' readings apart.
            let key = "\(revision.source.bundleIdentifier) \(revision.productType ?? "")"
            if out.names[key] == nil {
                out.names[key] = HeartRateSource.name(
                    bundleId: revision.source.bundleIdentifier, name: revision.source.name,
                    productType: revision.productType
                )
            }
            out.samples.append(HeartRate.Sample(
                startMs: entry.dateInterval.start.timeIntervalSince1970 * 1000,
                endMs: entry.dateInterval.end.timeIntervalSince1970 * 1000,
                bpm: entry.quantity.doubleValue(for: Self.perMinute),
                source: key
            ))
        }
        return out
    }
}

#if DEBUG
/// A made-up watch, for looking at the screens in a simulator, whose Health app
/// has no heart rate in it:
///   xcrun simctl launch <device> app.trackevolution -fakeHeartRate
/// A reading every five seconds, asked for and answered without the system.
@MainActor
final class MadeUpHealth: HealthReading {
    static var isWanted: Bool { ProcessInfo.processInfo.arguments.contains("-fakeHeartRate") }

    private static let askedKey = "debug.fakeHeartRate.asked"
    let isAvailable = true

    func hasBeenAsked() async -> Bool { UserDefaults.standard.bool(forKey: Self.askedKey) }
    func ask() async throws { UserDefaults.standard.set(true, forKey: Self.askedKey) }

    func heartRate(from startMs: Double, to endMs: Double) async throws -> HeartRateReadout {
        let samples = stride(from: startMs, to: endMs, by: 5000).map { ms in
            HeartRate.Sample(startMs: ms, endMs: ms, bpm: (152 + 14 * sin(ms / 23_000)).rounded(), source: "made-up")
        }
        return HeartRateReadout(samples: samples, names: ["made-up": "Apple Watch"])
    }
}
#endif
