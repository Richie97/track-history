import Foundation

/// One recorded session this phone is still looking for heart rate for
/// (NS-63): the laps' clock, which nothing else keeps once the recording is
/// saved, and how the looking has gone.
///
/// It lives on the phone only, out of backups, and goes after
/// ``HeartRate/LOOK_DAYS`` — the clock with it.
public struct HeartRatePending: Codable, Hashable, Sendable {
    /// What the session `POST` answered: a temp (negative) id when the save was
    /// queued offline, rewritten once the queue has flushed it.
    public var sessionId: Int
    public var savedAtMs: Double
    public var windows: [HeartRate.Window]
    /// The last look that got an answer from the health store.
    public var lookedAtMs: Double?
    /// How many readings the server was last sent. 0: nothing found yet.
    public var sentReadings: Int
    /// For an import: minutes its clock was moved by, sent with the readings.
    public var clockShiftMin: Int?

    public init(
        sessionId: Int, savedAtMs: Double, windows: [HeartRate.Window], lookedAtMs: Double? = nil,
        sentReadings: Int = 0, clockShiftMin: Int? = nil
    ) {
        self.sessionId = sessionId
        self.savedAtMs = savedAtMs
        self.windows = windows
        self.lookedAtMs = lookedAtMs
        self.sentReadings = sentReadings
        self.clockShiftMin = clockShiftMin
    }

    /// The store answered and had nothing inside the laps. A refused permission
    /// reads the same: iOS doesn't tell an app which it was.
    public var cameUpEmpty: Bool { lookedAtMs != nil && sentReadings == 0 }

    public enum CodingKeys: String, CodingKey {
        case sessionId = "session_id"
        case savedAtMs = "saved_at_ms"
        case windows
        case lookedAtMs = "looked_at_ms"
        case sentReadings = "sent_readings"
        case clockShiftMin = "clock_shift_min"
    }
}

/// What a health store answered for a span of time.
public struct HeartRateReadout: Hashable, Sendable {
    /// `source` here is the store's own key for a device or an app, so two of a
    /// kind are never taken for one.
    public var samples: [HeartRate.Sample]
    /// What each key may be called off the phone (``HeartRateSource``).
    public var names: [String: String]

    public init(samples: [HeartRate.Sample] = [], names: [String: String] = [:]) {
        self.samples = samples
        self.names = names
    }
}

/// What a source is called once it leaves the phone. Chosen, not copied:
/// Apple names a watch after its owner, so an Apple source is stored as the kind
/// of thing it is. Any other source is the writing app's own name.
public enum HeartRateSource {
    public static let NAME_MAX = 40

    public static func name(bundleId: String, name: String, productType: String?) -> String {
        if bundleId.lowercased().hasPrefix("com.apple.") {
            let product = productType ?? ""
            if product.hasPrefix("Watch") { return "Apple Watch" }
            if product.hasPrefix("iPhone") { return "iPhone" }
            if product.hasPrefix("iPad") { return "iPad" }
            return "Apple Health"
        }
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Health app" : String(trimmed.prefix(NAME_MAX))
    }
}

/// The phone's half of heart rate (NS-63): after a session is saved it reads
/// the health store for the session's span, matches what it finds to the laps
/// and sends that; and it looks again each time the app is opened, at most
/// hourly, because a watch or a ring can sync hours later.
///
/// Every effect is injected — the health store, the server, the file, the clock
/// — so the rules run under `swift test` against a fake store. The app's
/// `HeartRateController` supplies the real ones.
@MainActor
public final class HeartRateSync {
    /// Whether this account and this phone may be read for.
    public enum Permission: Sendable {
        /// The account's switch is off: what is waiting is deleted.
        case off
        /// Nobody has said yet — the account hasn't loaded, or this phone hasn't
        /// been asked. Nothing is read and nothing is deleted.
        case unknown
        case on
    }

    public struct Effects {
        public var permission: @MainActor () -> Permission
        /// The health store's heart rate between two instants, epoch ms. Throws
        /// when it couldn't be asked (a locked phone); empty is an answer.
        public var read: @MainActor (_ startMs: Double, _ endMs: Double) async throws -> HeartRateReadout
        public var send: @MainActor (_ sessionId: Int, _ body: SessionHeartRate) async throws -> Void
        /// `APIClient.tempIdState`: the real id once flushed, and whether the
        /// create is still queued.
        public var tempIdState: @MainActor (_ id: Int) async -> (mapped: Int?, queued: Bool)
        public var load: @MainActor () -> [HeartRatePending]
        public var save: @MainActor ([HeartRatePending]) -> Void
        public var nowMs: @MainActor () -> Double

        public init(
            permission: @escaping @MainActor () -> Permission,
            read: @escaping @MainActor (Double, Double) async throws -> HeartRateReadout,
            send: @escaping @MainActor (Int, SessionHeartRate) async throws -> Void,
            tempIdState: @escaping @MainActor (Int) async -> (mapped: Int?, queued: Bool),
            load: @escaping @MainActor () -> [HeartRatePending],
            save: @escaping @MainActor ([HeartRatePending]) -> Void,
            nowMs: @escaping @MainActor () -> Double
        ) {
            self.permission = permission
            self.read = read
            self.send = send
            self.tempIdState = tempIdState
            self.load = load
            self.save = save
            self.nowMs = nowMs
        }
    }

    private let effects: Effects
    public private(set) var entries: [HeartRatePending]
    private var looking = false
    private var lookAgain = false

    public init(_ effects: Effects) {
        self.effects = effects
        entries = effects.load()
    }

    // MARK: - What changes the list

    /// A recorded session was saved. Kept only while the switch is on and this
    /// phone has been asked; a session with no timed lap has nothing to match.
    public func sessionSaved(id: Int, windows: [HeartRate.Window], clockShiftMin: Int? = nil) {
        guard effects.permission() == .on, !windows.isEmpty else { return }
        entries.removeAll { $0.sessionId == id }
        entries.append(HeartRatePending(
            sessionId: id, savedAtMs: effects.nowMs(), windows: windows, clockShiftMin: clockShiftMin
        ))
        persist()
    }

    /// The driver deleted a session's heart rate, or the session: stop looking.
    public func forget(sessionId: Int) {
        guard entries.contains(where: { $0.sessionId == sessionId }) else { return }
        entries.removeAll { $0.sessionId == sessionId }
        persist()
    }

    /// The switch went off, everything was deleted, or the account changed.
    public func clear() {
        guard !entries.isEmpty else { return }
        entries = []
        persist()
    }

    // MARK: - Looking

    /// Every entry that is due, one at a time. Answers the sessions whose heart
    /// rate changed on the server. A call while one is running makes it go round
    /// once more, so a session saved meanwhile isn't left for the next opening.
    @discardableResult
    public func look() async -> Set<Int> {
        if looking {
            lookAgain = true
            return []
        }
        looking = true
        defer { looking = false }
        var sent: Set<Int> = []
        repeat {
            lookAgain = false
            // The clock goes on time whatever the switch says.
            dropExpired()
            switch effects.permission() {
            case .off:
                clear()
                return sent
            case .unknown:
                return sent
            case .on:
                break
            }
            for id in entries.map(\.sessionId) {
                if let done = await look(at: id) { sent.insert(done) }
                // Switched off while a request was out: nothing more is read.
                guard effects.permission() == .on else { break }
            }
        } while lookAgain
        return sent
    }

    /// One entry. The list can change under every await — the switch, a sign-out,
    /// a delete — so the entry is found again by id after each, and one that has
    /// gone is let go.
    private func look(at sessionId: Int) async -> Int? {
        guard var entry = entry(sessionId) else { return nil }
        guard HeartRate.pendingState(
            savedAtMs: entry.savedAtMs, lookedAtMs: entry.lookedAtMs, nowMs: effects.nowMs()
        ) == .due else { return nil }

        var id = sessionId
        if OfflineStore.isTemp(id) {
            let state = await effects.tempIdState(id)
            guard self.entry(id) != nil else { return nil }
            if let mapped = state.mapped {
                replace(id) { $0.sessionId = mapped }
                id = mapped
            } else if !state.queued {
                // The server refused the session: there is nothing to add to.
                forget(sessionId: id)
                return nil
            } else {
                return nil
            }
        }

        guard let start = entry.windows.map(\.startMs).min(), let end = entry.windows.map(\.endMs).max() else {
            forget(sessionId: id)
            return nil
        }
        let readout: HeartRateReadout
        do {
            readout = try await effects.read(start, end)
        } catch {
            // Not an answer. Asked again next time, not in an hour.
            return nil
        }
        guard let current = self.entry(id), effects.permission() == .on else { return nil }
        entry = current

        var body = HeartRate.sessionHeartRate(readout.samples, entry.windows)
        let count = HeartRate.readingCount(body)
        guard count > entry.sentReadings, let source = body?.source else {
            replace(id) { $0.lookedAtMs = effects.nowMs() }
            return nil
        }
        body?.source = readout.names[source] ?? "Health app"
        // After the first send, the server answers 409 rather than bring back
        // readings the driver has deleted since.
        body?.again = entry.sentReadings > 0 ? true : nil
        body?.clockShiftMin = entry.clockShiftMin
        guard let body else { return nil }
        do {
            try await effects.send(id, body)
        } catch let error as APIError {
            // Refused for good: the session is gone, or the readings were
            // deleted, or the switch is off. Anything else is worth another go.
            if let status = error.status, [400, 404, 409, 413].contains(status) { forget(sessionId: id) }
            return nil
        } catch {
            return nil
        }
        replace(id) {
            $0.lookedAtMs = effects.nowMs()
            $0.sentReadings = count
        }
        return id
    }

    private func dropExpired() {
        let now = effects.nowMs()
        let kept = entries.filter {
            HeartRate.pendingState(savedAtMs: $0.savedAtMs, lookedAtMs: $0.lookedAtMs, nowMs: now) != .expired
        }
        guard kept.count != entries.count else { return }
        entries = kept
        persist()
    }

    private func entry(_ sessionId: Int) -> HeartRatePending? {
        entries.first { $0.sessionId == sessionId }
    }

    private func replace(_ sessionId: Int, _ change: (inout HeartRatePending) -> Void) {
        guard let index = entries.firstIndex(where: { $0.sessionId == sessionId }) else { return }
        change(&entries[index])
        persist()
    }

    private func persist() {
        effects.save(entries)
    }
}
