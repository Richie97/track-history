import Foundation
import TrackEvolutionKit

/// *Sync rates* (NS-63 ticket 4): the past sessions, what this phone found around
/// them, and the clock the driver lines up. The rules are the Kit's
/// `HeartRatePast`; this reads, asks and remembers.
@MainActor
@Observable
final class HeartRatePastModel {
    struct Event: Identifiable, Hashable {
        var id: Int
        var trackName: String
        var startDate: String
        var sessions: [HeartRatePast.Session]
    }

    /// What Apple Health answered for an event's hours.
    enum Found {
        case reading
        case failed(String)
        /// The driver shares nothing this old with the app: not known, not empty.
        case beyondAccess(Date)
        case read(HeartRateReadout)
    }

    private(set) var events: [Event]?
    private(set) var loadError: String?
    private(set) var found: [Int: Found] = [:]
    /// Where the driver has limited how far back the app may read, that moment.
    private(set) var earliest: Date?
    /// Minutes each event's recordings are moved by, for a car's clock that was off.
    var shift: [Int: Int] = [:]

    private(set) var progress: String?
    private(set) var results: [Int: String] = [:]
    /// What became of the recordings last picked, and any that couldn't be used.
    private(set) var pickedNote: String?
    var pickError: String?

    var isWorking: Bool { progress != nil }

    /// The zone the file names' times are read in: the phone's, by its rules on the
    /// day. A track in another one is an hour or two on the clock control.
    let zone = TimeZone.current

    /// Hours read on each side of an event's recordings, so moving the clock
    /// uncovers heart rate that is already here.
    static let MARGIN_H = 13.0
    static let MAX_SHIFT_H = 12

    func load(_ heart: HeartRateController) async {
        do {
            events = Self.group(try await heart.pastSessions())
            loadError = nil
        } catch is CancellationError {
            return
        } catch {
            guard !Task.isCancelled else { return }
            loadError = (error as? APIError)?.message ?? error.localizedDescription
        }
    }

    /// The server's order kept: newest event first.
    static func group(_ sessions: [HeartRatePast.Session]) -> [Event] {
        var out: [Event] = []
        for s in sessions {
            if let i = out.firstIndex(where: { $0.id == s.eventId }) {
                out[i].sessions.append(s)
            } else {
                out.append(Event(id: s.eventId, trackName: s.trackName, startDate: s.startDate, sessions: [s]))
            }
        }
        return out
    }

    func event(_ id: Int) -> Event? { events?.first { $0.id == id } }

    // MARK: - The clock

    func startMs(_ session: HeartRatePast.Session) -> Double? {
        HeartRatePast.start(of: session, in: zone, shiftMinutes: shift[session.eventId] ?? 0)?.ms
    }

    /// From the first recording to the end of the last, as the files have them.
    func span(_ event: Event, shifted: Bool) -> ClosedRange<Double>? {
        let moved = shifted ? shift[event.id] ?? 0 : 0
        let ranges = event.sessions.compactMap { s in
            HeartRatePast.start(of: s, in: zone, shiftMinutes: moved).map { ($0.ms, $0.ms + HeartRatePast.spanMs(s)) }
        }
        guard let low = ranges.map(\.0).min(), let high = ranges.map(\.1).max(), high > low else { return nil }
        return low...high
    }

    /// Whether any of the event's files carry a date it can't have been driven on.
    func usesEventDate(_ event: Event) -> Bool {
        event.sessions.contains { HeartRatePast.start(of: $0, in: zone)?.usedEventDate == true }
    }

    static func shiftText(_ minutes: Int) -> String {
        guard minutes != 0 else { return "Used as it is" }
        let (h, m) = (abs(minutes) / 60, abs(minutes) % 60)
        let size = [h > 0 ? "\(h) h" : nil, m > 0 ? "\(m) min" : nil].compactMap { $0 }.joined(separator: " ")
        return "Moved \(size) \(minutes > 0 ? "later" : "earlier")"
    }

    static func moved(_ shift: Int, by minutes: Int) -> Int {
        let limit = MAX_SHIFT_H * 60
        return min(limit, max(-limit, shift + minutes))
    }

    /// Within half a day either way.
    func move(_ eventId: Int, by minutes: Int) {
        shift[eventId] = Self.moved(shift[eventId] ?? 0, by: minutes)
        results[eventId] = nil
    }

    // MARK: - Reading

    func read(_ event: Event, _ heart: HeartRateController) async {
        if case .read = found[event.id] { return }
        guard let span = span(event, shifted: false) else { return }
        found[event.id] = .reading
        let margin = Self.MARGIN_H * 3_600_000
        earliest = await heart.earliestReadable()
        if let earliest, earliest.timeIntervalSince1970 * 1000 > span.upperBound {
            found[event.id] = .beyondAccess(earliest)
            return
        }
        do {
            let readout = try await heart.pastHeartRate(from: span.lowerBound - margin, to: span.upperBound + margin)
            // Left halfway: what came isn't all of it, so the next visit asks again.
            found[event.id] = Task.isCancelled ? nil : .read(readout)
        } catch {
            found[event.id] = Task.isCancelled ? nil : .failed(error.localizedDescription)
        }
    }

    func readout(_ eventId: Int) -> HeartRateReadout? {
        if case .read(let readout) = found[eventId] { return readout }
        return nil
    }

    /// The heart rate while a recording ran: shown while the clock is lined up,
    /// stored nowhere.
    func average(_ session: HeartRatePast.Session) -> (bpm: Int, source: String)? {
        guard let readout = readout(session.eventId), let start = startMs(session) else { return nil }
        return HeartRatePast.average(readout, from: start, to: start + HeartRatePast.spanMs(session))
    }

    /// Older than what the driver shares with the app: not known, rather than empty.
    func isBeyondAccess(_ session: HeartRatePast.Session) -> Bool {
        guard let earliest, let start = startMs(session) else { return false }
        return start < earliest.timeIntervalSince1970 * 1000
    }

    /// The sessions *Add* would send: placed laps, and readings inside them.
    func addable(_ event: Event) -> [HeartRatePast.Session] {
        guard let readout = readout(event.id) else { return [] }
        return event.sessions.filter { s in
            guard let start = startMs(s) else { return false }
            return HeartRate.pickSource(readout.samples, HeartRatePast.windows(s, startedAtMs: start)) != nil
        }
    }

    // MARK: - Adding

    func add(_ event: Event, _ heart: HeartRateController) async {
        guard !isWorking, let readout = readout(event.id) else { return }
        progress = "Adding heart rate…"
        defer { progress = nil }
        var added = 0
        var problem: String?
        for session in addable(event) {
            guard let start = startMs(session) else { continue }
            do {
                if try await heart.addPast(session, startedAtMs: start, from: readout) { added += 1 }
            } catch {
                // The rest would fail the same way: say what happened once.
                problem = heartRateFailure(error)
                break
            }
        }
        let done = added == 0 ? nil : "Heart rate is on the laps of \(Self.count(added, "session"))."
        results[event.id] = [done, problem].compactMap { $0 }.joined(separator: " ")
        await load(heart)
    }

    static func count(_ n: Int, _ noun: String) -> String { "\(n) \(noun)\(n == 1 ? "" : "s")" }

    // MARK: - The recordings, for laps with no place

    /// Sessions whose laps can't be placed until their recording is read again.
    var unplaced: [HeartRatePast.Session] { (events ?? []).flatMap(\.sessions).filter { !$0.isReady } }

    func placeFromPhotos(_ ids: [String], _ heart: HeartRateController) async {
        var picks: [PickedVideo] = []
        var problems: [String] = []
        for id in ids {
            do {
                picks.append(try await PhotoLibraryVideos.fileURL(for: id))
            } catch {
                problems.append((error as? PickerFailure)?.message ?? error.localizedDescription)
            }
        }
        await place(picks, heart)
        if !problems.isEmpty { pickError = ([pickError].compactMap { $0 } + problems).joined(separator: "\n\n") }
    }

    /// Reads each picked recording where it is and stores how far into it the laps
    /// began. The file is never copied and never uploaded. A day at a time, because
    /// a PDR file with no lap beacons is timed against the others of its day.
    func place(_ picks: [PickedVideo], _ heart: HeartRateController) async {
        guard !isWorking, !picks.isEmpty else { return }
        defer { progress = nil }
        pickedNote = nil
        pickError = nil
        let sessions = (events ?? []).flatMap(\.sessions)
        var days: [String: [PickedVideo]] = [:]
        var strangers: [String] = []
        for pick in picks {
            if let s = sessions.first(where: { HeartRatePast.sameFile($0.file, pick.name) }) {
                days[s.recorded.date, default: []].append(pick)
            } else {
                strangers.append(pick.name)
            }
        }
        var placed = 0
        var problems: [String] = []
        if !strangers.isEmpty { problems.append("No session here came from \(strangers.formatted(.list(type: .or))).") }
        var read = 0
        let total = picks.count - strangers.count
        for day in days.keys.sorted() {
            let files = days[day] ?? []
            progress = "Reading \(read + 1) of \(total)…"
            guard let clips = try? await TelemetryImporter.parse(files) else { break }
            read += files.count
            for clip in clips {
                let laps = (clip.parsed?.laps ?? []).map { HeartRate.TimedLap(timeMs: $0.timeMs, startT: $0.startT, endT: $0.endT) }
                if let error = clip.error {
                    problems.append("\(clip.file): \(error)")
                    continue
                }
                // The same file imported twice is two sessions.
                var matched = false
                for s in sessions where HeartRatePast.sameFile(s.file, clip.file) {
                    guard let starts = HeartRatePast.lapStarts(s, parsed: laps) else { continue }
                    do {
                        try await heart.storeLapStarts(sessionId: s.id, starts)
                        matched = true
                    } catch {
                        problems.append(heartRateFailure(error))
                    }
                }
                if matched { placed += 1 } else { problems.append("\(clip.file): its laps don't match the ones saved, so they can't be placed.") }
            }
        }
        if placed > 0 { pickedNote = "Found the laps in \(Self.count(placed, "recording"))." }
        if !problems.isEmpty { pickError = problems.joined(separator: "\n\n") }
        await load(heart)
    }
}
