import Foundation
import OSLog
import SwiftUI
import TrackEvolutionKit

/// Heart rate on laps (NS-63, docs/specs/native/NS-63-heart-rate.md): the
/// account's switch, this phone's permission, and the looking.
///
/// The rules are the Kit's `HeartRateSync`; this gives them the health store, the
/// server, the clock and a file (`Application Support/heart-rate/pending.json`,
/// excluded from backup: it holds the laps' clock and no reading). One object for
/// the app, like the clip uploader, because a session is saved from more than one
/// screen and the looking goes on after both have closed.
///
/// **It never raises the subject.** With the switch off nothing here asks for
/// permission, reads the store, writes the file or calls the server. And nothing
/// here is an analytics event.
@MainActor
@Observable
final class HeartRateController {
    static let log = Logger(subsystem: "app.trackevolution", category: "heart-rate")

    /// Whether this phone has answered the system's permission sheet. What it
    /// answered isn't told to anybody.
    private(set) var phoneAsked = false
    /// The sessions still being looked for.
    private(set) var pending: [HeartRatePending] = []
    /// Bumped when what the server holds has changed, so an open page reads it
    /// again.
    private(set) var revision = 0

    @ObservationIgnored private let auth: AuthController
    @ObservationIgnored private let health: any HealthReading
    @ObservationIgnored private var sync: HeartRateSync!
    /// Laps whose session the New Event form hasn't posted yet, by its draft —
    /// the clip uploader's rule (#344).
    @ObservationIgnored private var staged: [SessionDraft: Staged] = [:]
    private struct Staged {
        var windows: [HeartRate.Window]
        var clockShiftMin: Int?
    }

    init(auth: AuthController, health: (any HealthReading)? = nil, file: PendingFile? = nil) {
        let file = file ?? PendingFile()
        self.auth = auth
        self.health = health ?? Self.systemHealth
        sync = HeartRateSync(.init(
            permission: { [weak self] in self?.permission ?? .unknown },
            read: { [health = self.health] in try await health.heartRate(from: $0, to: $1) },
            send: { [api = auth.api] in _ = try await api.putHeartRate(sessionId: $0, $1) },
            tempIdState: { [api = auth.api] in await api.tempIdState($0) },
            load: { file.load() },
            save: { [weak self] entries in
                file.save(entries)
                self?.pending = entries
            },
            nowMs: { Date().timeIntervalSince1970 * 1000 }
        ))
        pending = sync.entries
    }

    private static var systemHealth: any HealthReading {
        #if DEBUG
        if MadeUpHealth.isWanted { return MadeUpHealth() }
        #endif
        return AppleHealth()
    }

    // MARK: - What a screen asks

    /// Whether this device can be the one that reads.
    var isAvailable: Bool { health.isAvailable }

    /// The account's switch.
    var isOn: Bool { auth.me?.user.heartRate == true }

    /// Whether a page of this logbook shows heart rate: the driver's own, with the
    /// switch on, with Pro. Never a student's, a share's or the sample's.
    func shows(in owner: LogbookOwner) -> Bool {
        owner == .me && isOn && Entitlement.canViewHeartRate(auth.entitlement)
    }

    /// What a session with nothing to show says, while this phone is looking.
    func note(sessionId: Int, now: Date = Date()) -> String? {
        guard let entry = pending.first(where: { $0.sessionId == sessionId }), entry.cameUpEmpty else { return nil }
        return Self.emptyNote(savedAtMs: entry.savedAtMs, nowMs: now.timeIntervalSince1970 * 1000)
    }

    /// A watch or a ring can sync late, so the first hour's empty answer is the
    /// normal one. After it, the two things a driver can check: iOS can't tell the
    /// app a refusal from no data, so the words cover both.
    static func emptyNote(savedAtMs: Double, nowMs: Double) -> String {
        nowMs - savedAtMs < HeartRate.LOOK_EVERY_MS
            ? "No heart rate yet. Your watch or ring may still be syncing, so the app looks again when you open it."
            : "No heart rate found for this session. Check that a workout was running, and that Track Evolution can read Heart Rate in the Health app."
    }

    private var permission: HeartRateSync.Permission {
        // Nil is an account that hasn't loaded, or one cached before the switch
        // existed: not an answer, so nothing waiting is thrown away for it.
        guard let on = auth.me?.user.heartRate else { return .unknown }
        guard on else { return .off }
        return phoneAsked ? .on : .unknown
    }

    // MARK: - The switch

    /// The system's own sheet first, then the account's switch, so a phone that
    /// can't ask leaves the switch as it was. (A driver who says no there is not
    /// told apart from one who says yes: Apple keeps that from the app.)
    func turnOn() async throws {
        try await health.ask()
        try await auth.setHeartRate(on: true)
        phoneAsked = await health.hasBeenAsked()
        await look()
    }

    /// *Let this phone read heart rate*: the switch is the account's, the
    /// permission this phone's.
    func allowOnThisPhone() async throws {
        try await health.ask()
        phoneAsked = await health.hasBeenAsked()
        await look()
    }

    /// Off deletes every stored reading, on the server and what waits here.
    func turnOff() async throws {
        try await auth.setHeartRate(on: false)
        clear()
        revision += 1
    }

    /// *Delete my heart rate data*: everything stored, and the looking for past
    /// sessions with it. The switch stays on for new ones.
    func deleteAll() async throws {
        try await auth.api.deleteHeartRate()
        clear()
        revision += 1
    }

    func delete(sessionId: Int) async throws {
        try await auth.api.deleteHeartRate(sessionId: sessionId)
        sync.forget(sessionId: sessionId)
        revision += 1
    }

    /// The session itself was deleted.
    func sessionDeleted(id: Int) {
        sync.forget(sessionId: id)
    }

    // MARK: - A recorded session is saved

    /// The laps' clock windows, from a phone recording only: an import's clock
    /// isn't this phone's, so its come from `HeartRateImportModel`.
    static func windows(_ parsed: ParsedTelemetry, startedAtMs: Double?) -> [HeartRate.Window] {
        guard parsed.kind == .live, let startedAtMs else { return [] }
        return HeartRate.lapWindows(
            startedAtMs,
            parsed.laps.map { HeartRate.TimedLap(timeMs: $0.timeMs, startT: $0.startT, endT: $0.endT) }
        )
    }

    /// Never holds the save up: the look goes on behind it.
    /// `clockShiftMin` is an import's: how far its clock was moved.
    func sessionSaved(id: Int, windows: [HeartRate.Window], clockShiftMin: Int? = nil) {
        sync.sessionSaved(id: id, windows: windows, clockShiftMin: clockShiftMin)
        Task { await look() }
    }

    /// A review that hands its session to the New Event form: the windows wait
    /// with the draft until the form has posted it.
    func stage(_ windows: [HeartRate.Window], clockShiftMin: Int? = nil, for draft: SessionDraft) {
        guard permission == .on else { return }
        // Staged again with none is a driver who went back and turned it off.
        staged[draft] = windows.isEmpty ? nil : Staged(windows: windows, clockShiftMin: clockShiftMin)
    }

    func sessionPosted(_ draft: SessionDraft, id: Int) {
        guard let entry = staged.removeValue(forKey: draft) else { return }
        sessionSaved(id: id, windows: entry.windows, clockShiftMin: entry.clockShiftMin)
    }

    // MARK: - Past sessions (Sync rates)

    /// What *Sync rates* reads: only when the driver has opened it, and only while
    /// the switch is on and this phone has been asked.
    func pastHeartRate(from startMs: Double, to endMs: Double) async throws -> HeartRateReadout {
        guard permission == .on else { return HeartRateReadout() }
        return try await health.heartRate(from: startMs, to: endMs)
    }

    func earliestReadable() async -> Date? { await health.earliestReadable() }

    func pastSessions() async throws -> [HeartRatePast.Session] {
        try await auth.api.pastHeartRateSessions().sessions
    }

    /// How far the driver moved the clock of an event's other recordings, for one
    /// being imported onto it. Best effort: without it the clock starts as it is.
    func clockShift(eventId: Int) async -> Int? {
        guard permission == .on, let sessions = try? await pastSessions() else { return nil }
        return HeartRatePast.clockShift(sessions.filter { $0.eventId == eventId })
    }

    func storeLapStarts(sessionId: Int, _ laps: [HeartRatePast.LapStart]) async throws {
        _ = try await auth.api.putLapStarts(sessionId: sessionId, laps)
    }

    /// Match one past session's laps to what was read, and store it. False when no
    /// lap got a reading. The driver asked for it by name, so readings deleted
    /// earlier may come back: `again` isn't sent.
    func addPast(
        _ session: HeartRatePast.Session, startedAtMs: Double, clockShiftMin: Int, from readout: HeartRateReadout
    ) async throws -> Bool {
        guard permission == .on else { return false }
        let windows = HeartRatePast.windows(session, startedAtMs: startedAtMs)
        guard var body = HeartRate.sessionHeartRate(readout.samples, windows) else { return false }
        body.source = readout.names[body.source] ?? "Health app"
        body.clockShiftMin = clockShiftMin
        _ = try await auth.api.putHeartRate(sessionId: session.id, body)
        revision += 1
        return true
    }

    // MARK: - Lifecycle

    /// The app is in front, or an account has just loaded.
    func becameActive() async {
        if isOn { phoneAsked = await health.hasBeenAsked() }
        await look()
    }

    /// Sign-out, or another server: what waits is the account's, so it goes.
    func clear() {
        staged = [:]
        sync.clear()
    }

    private func look() async {
        let changed = await sync.look()
        if !changed.isEmpty {
            revision += 1
            Self.log.notice("heart rate added to \(changed.count, privacy: .public) session(s)")
        }
    }
}

/// The file the looking is kept in. Its folder is out of backups: Apple bars
/// health data from iCloud, and the laps' clock is there for nothing else.
@MainActor
struct PendingFile {
    var folder: URL?

    init(folder: URL? = nil) {
        self.folder = folder
    }

    private func directory() throws -> URL {
        if let folder { return folder }
        return try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        ).appending(path: "heart-rate", directoryHint: .isDirectory)
    }

    private static let name = "pending.json"

    func load() -> [HeartRatePending] {
        guard let url = try? directory().appending(path: Self.name), let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([HeartRatePending].self, from: data)) ?? []
    }

    /// Nothing waiting is no file, so an account that never turns this on never
    /// has one.
    func save(_ entries: [HeartRatePending]) {
        guard var dir = try? directory() else { return }
        let url = dir.appending(path: Self.name)
        guard !entries.isEmpty else {
            try? FileManager.default.removeItem(at: url)
            return
        }
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            // Out of backups before anything is in it.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try dir.setResourceValues(values)
            try JSONEncoder().encode(entries).write(to: url, options: .atomic)
        } catch {
            HeartRateController.log.error("the looking was not saved: \(error.localizedDescription, privacy: .public)")
        }
    }
}

// MARK: - On a page

/// Reads an event's heart rate beside the event, when this logbook shows it, and
/// again when it has changed. Apart from the event on purpose: it is never cached
/// on the phone, and a page without it is the page as it was.
private struct HeartRateLoader: ViewModifier {
    let model: EventModel?
    @Environment(HeartRateController.self) private var heart: HeartRateController?
    @Environment(\.logbookOwner) private var owner

    private struct Key: Hashable {
        var eventId: Int?
        var shows: Bool
        var revision: Int
    }

    func body(content: Content) -> some View {
        let shows = heart?.shows(in: owner) ?? false
        content.task(id: Key(eventId: model?.detail == nil ? nil : model?.eventId, shows: shows, revision: heart?.revision ?? 0)) {
            await model?.loadHeartRate(shows: shows)
        }
    }
}

extension View {
    func loadsHeartRate(_ model: EventModel?) -> some View {
        modifier(HeartRateLoader(model: model))
    }
}

/// "♥ 158 avg · 171 peak", under a lap.
struct HeartRateLine: View {
    let text: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: "heart.fill").imageScale(.small)
            Text(text).monospacedDigit()
        }
        .teStyle(.xs)
        .foregroundStyle(Color(.textMuted))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Self.spoken(text))
    }

    static func spoken(_ text: String) -> String { "Heart rate, \(text)" }
}
