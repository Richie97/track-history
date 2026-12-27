import Foundation

/// `GET /api/me/heart-rate/past`: imported sessions a phone can look for heart
/// rate in, newest event first.
public struct HeartRatePastSessions: Codable, Hashable, Sendable {
    public var sessions: [HeartRatePast.Session]

    public init(sessions: [HeartRatePast.Session]) {
        self.sessions = sessions
    }
}

/// *Sync rates* (NS-63 ticket 4): heart rate for sessions that were imported
/// before it was turned on.
///
/// Two things place a lap on the clock: the date and time in its recording's file
/// name, and how far into the recording the lap began. The first is the car's own
/// clock, set by hand, with no time zone, so nothing here trusts it: the driver
/// sees it against the heart rate found and can move it (`shiftMinutes`). The
/// second is missing for everything imported before it was kept, and comes back
/// from the recording itself (``lapStarts(_:parsed:)``).
public enum HeartRatePast {
    public struct Session: Codable, Hashable, Sendable, Identifiable {
        /// The recorder's own clock as the file name has it, with no zone.
        public struct Recorded: Codable, Hashable, Sendable {
            /// `yyyy-MM-dd`.
            public var date: String
            /// `HH:mm:ss`.
            public var time: String

            public init(date: String, time: String) {
                self.date = date
                self.time = time
            }
        }

        public struct Lap: Codable, Hashable, Sendable {
            public var lapNum: Int
            public var timeMs: Int
            /// From the recording's start to the lap's. Nil when it isn't known.
            public var startMs: Int?

            public init(lapNum: Int, timeMs: Int, startMs: Int? = nil) {
                self.lapNum = lapNum
                self.timeMs = timeMs
                self.startMs = startMs
            }

            public enum CodingKeys: String, CodingKey {
                case lapNum = "lap_num"
                case timeMs = "time_ms"
                case startMs = "start_ms"
            }
        }

        public var id: Int
        public var label: String?
        public var eventId: Int
        public var trackName: String
        public var startDate: String
        public var days: Int
        public var file: String
        public var recorded: Recorded
        public var hasHeartRate: Bool
        /// Minutes the driver last moved the clock by. Nil if they never have.
        public var clockShiftMin: Int?
        public var laps: [Lap]

        public init(
            id: Int, label: String? = nil, eventId: Int, trackName: String, startDate: String, days: Int = 1,
            file: String, recorded: Recorded, hasHeartRate: Bool = false, clockShiftMin: Int? = nil, laps: [Lap]
        ) {
            self.id = id
            self.label = label
            self.eventId = eventId
            self.trackName = trackName
            self.startDate = startDate
            self.days = days
            self.file = file
            self.recorded = recorded
            self.hasHeartRate = hasHeartRate
            self.clockShiftMin = clockShiftMin
            self.laps = laps
        }

        public enum CodingKeys: String, CodingKey {
            case id, label, days, file, recorded, laps
            case eventId = "event_id"
            case trackName = "track_name"
            case startDate = "start_date"
            case hasHeartRate = "has_heart_rate"
            case clockShiftMin = "clock_shift_min"
        }

        /// Whether its laps can be placed in the recording.
        public var isReady: Bool { laps.contains { $0.startMs != nil } }
    }

    /// One lap's place, as `PUT /sessions/:id/lap-starts` takes it.
    public struct LapStart: Codable, Hashable, Sendable {
        public var lapNum: Int
        public var timeMs: Int
        public var startMs: Int

        public init(lapNum: Int, timeMs: Int, startMs: Int) {
            self.lapNum = lapNum
            self.timeMs = timeMs
            self.startMs = startMs
        }

        public enum CodingKeys: String, CodingKey {
            case lapNum = "lap_num"
            case timeMs = "time_ms"
            case startMs = "start_ms"
        }
    }

    // MARK: - The file name

    /// The date and time in a recording's file name, as the recorder's own clock had
    /// them: `recordingClock` of `public/js/heart-rate.js`, for a file being imported
    /// (for a saved session the server reads the name). Nil for a name with none.
    public static func clock(_ name: String) -> Session.Recorded? {
        let p: [String]
        if let g = groups(FULL_DATE, name) {
            p = [g[1], g[3], g[4], g[5], g[7], g[8]]
        } else if let g = groups(SHORT_DATE, name) {
            p = ["20" + g[1], g[2], g[3], g[4], g[5], g[6]]
        } else {
            return nil
        }
        let n = p.compactMap { Int($0) }
        guard n.count == 6, n[3] <= 23, n[4] <= 59, n[5] <= 59 else { return nil }
        // A real day of the calendar: a 31st of February rolls into March.
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let date = calendar.date(from: DateComponents(year: n[0], month: n[1], day: n[2])) else { return nil }
        let real = calendar.dateComponents([.month, .day], from: date)
        guard real.month == n[1], real.day == n[2] else { return nil }
        return .init(date: "\(p[0])-\(p[1])-\(p[2])", time: "\(p[3]):\(p[4]):\(p[5])")
    }

    /// A full year, with any or no separators: `recording-2026-06-06-09-53-45`.
    private static let FULL_DATE =
        "(?:^|[^0-9])(20[0-9][0-9])([-_.]?)([0-9][0-9])\\2([0-9][0-9])[-_. T]+([0-9][0-9])([-_.:]?)([0-9][0-9])\\6([0-9][0-9])(?![0-9])"
    /// A Corvette's, at the front: `260502_091500_…`.
    private static let SHORT_DATE =
        "^([0-9][0-9])([0-9][0-9])([0-9][0-9])_([0-9][0-9])([0-9][0-9])([0-9][0-9])(?![0-9])"

    /// The first match's groups, the whole match first.
    private static func groups(_ pattern: String, _ text: String) -> [String]? {
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
        else { return nil }
        return (0..<match.numberOfRanges).map { i in
            Range(match.range(at: i), in: text).map { String(text[$0]) } ?? ""
        }
    }

    // MARK: - When a recording began

    /// How far outside its event a file's date may be and still be believed: an
    /// event logged a day short, not a car that thinks it is 2019.
    public static let DATE_SLACK_DAYS = 2

    public struct Start: Hashable, Sendable {
        public var ms: Double
        /// The file's date can't be this event's, so the event's was used with the
        /// file's time of day.
        public var usedEventDate: Bool
    }

    /// When the recording began, reading the file's clock in `zone` and moving it by
    /// `shiftMinutes`. Nil when its date is wrong and the event has more than one
    /// day, since nothing then says which day it was.
    public static func start(of session: Session, in zone: TimeZone, shiftMinutes: Int = 0) -> Start? {
        guard let file = day(session.recorded.date), let first = day(session.startDate) else { return nil }
        let last = first + Double(max(session.days, 1) - 1)
        let slack = Double(DATE_SLACK_DAYS)
        let believed = file >= first - slack && file <= last + slack
        guard believed || session.days <= 1 else { return nil }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let date = parts(believed ? session.recorded.date : session.startDate, "-")
        let time = parts(session.recorded.time, ":")
        guard date.count == 3, time.count == 3,
              let instant = calendar.date(from: DateComponents(
                  year: date[0], month: date[1], day: date[2], hour: time[0], minute: time[1], second: time[2]
              ))
        else { return nil }
        return Start(ms: instant.timeIntervalSince1970 * 1000 + Double(shiftMinutes) * 60_000, usedEventDate: !believed)
    }

    private static func parts(_ text: String, _ separator: Character) -> [Int] {
        text.split(separator: separator).compactMap { Int($0) }
    }

    /// A `yyyy-MM-dd` as a count of days, for telling two apart.
    private static func day(_ text: String) -> Double? {
        let p = parts(text, "-")
        guard p.count == 3 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let date = calendar.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) else { return nil }
        return (date.timeIntervalSince1970 / 86_400).rounded()
    }

    /// Minutes an event's recordings were last moved by: what one with no answer of
    /// its own starts from, since it was the same car on the same day.
    public static func clockShift(_ sessions: [Session]) -> Int? {
        sessions.last { $0.clockShiftMin != nil }?.clockShiftMin
    }

    // MARK: - Laps

    /// How long the recording ran at the least: to the end of its last lap when the
    /// laps are placed, and all of their times together when they aren't. The
    /// out-lap before them isn't known then, so the true end is later.
    public static func spanMs(_ session: Session) -> Double {
        let placed = session.laps.compactMap { lap in lap.startMs.map { $0 + lap.timeMs } }.max() ?? 0
        return Double(max(placed, session.laps.reduce(0) { $0 + $1.timeMs }))
    }

    /// The laps' clock windows, for ``HeartRate/sessionHeartRate(_:_:)``. A lap with
    /// no place gets none, so it gets no reading either.
    public static func windows(_ session: Session, startedAtMs: Double) -> [HeartRate.Window] {
        session.laps.compactMap { lap in
            guard let start = lap.startMs else { return nil }
            return HeartRate.Window(
                lapNum: lap.lapNum, timeMs: lap.timeMs, startMs: startedAtMs + Double(start),
                endMs: startedAtMs + Double(start + lap.timeMs)
            )
        }
    }

    /// Where a session's laps are in its recording, from the recording read again.
    /// Only a lap at the same place in the list with the same time is taken, so a
    /// file that reads differently today places nothing rather than something
    /// wrong. Nil when no lap matches.
    public static func lapStarts(_ session: Session, parsed: [HeartRate.TimedLap]) -> [LapStart]? {
        var out: [LapStart] = []
        for lap in session.laps.sorted(by: { $0.lapNum < $1.lapNum }) {
            guard lap.lapNum >= 1, lap.lapNum <= parsed.count else { continue }
            let read = parsed[lap.lapNum - 1]
            guard read.timeMs == lap.timeMs, let t = read.startT, t.isFinite, t >= 0,
                  let start = JSMath.roundToInt(t * 1000), start > out.last?.startMs ?? -1
            else { continue }
            out.append(LapStart(lapNum: lap.lapNum, timeMs: lap.timeMs, startMs: start))
        }
        return out.isEmpty ? nil : out
    }

    /// Two names for the same file, whatever a copy did to its case.
    public static func sameFile(_ a: String, _ b: String) -> Bool {
        a.trimmingCharacters(in: .whitespaces).caseInsensitiveCompare(b.trimmingCharacters(in: .whitespaces)) == .orderedSame
    }

    // MARK: - What was found

    /// The heart rate while a recording ran: the mean from one source, or nil under
    /// ``HeartRate/MIN_READINGS``. It is shown to the driver as they line the clock
    /// up, and stored nowhere.
    public static func average(_ readout: HeartRateReadout, from startMs: Double, to endMs: Double) -> (bpm: Int, source: String)? {
        let whole = HeartRate.Window(lapNum: 1, timeMs: Int(endMs - startMs), startMs: startMs, endMs: endMs)
        guard let source = HeartRate.pickSource(readout.samples, [whole]) else { return nil }
        let readings = HeartRate.lapReadings(readout.samples.filter { $0.source == source }, whole)
        return HeartRate.sessionHeartAvg([readings]).map { (bpm: $0, source: readout.names[source] ?? "Health app") }
    }

    /// One minute of the day's heart rate, for the chart the clock is lined up on.
    public struct Minute: Hashable, Sendable {
        public var ms: Double
        public var bpm: Double

        public init(ms: Double, bpm: Double) {
            self.ms = ms
            self.bpm = bpm
        }
    }

    /// The readings between two instants as a mean a minute, from the source that
    /// has the most of them: two devices are never drawn as one line.
    public static func minutes(_ readout: HeartRateReadout, from startMs: Double, to endMs: Double) -> [Minute] {
        guard endMs > startMs else { return [] }
        let whole = HeartRate.Window(lapNum: 1, timeMs: 1, startMs: startMs, endMs: endMs)
        guard let source = HeartRate.pickSource(readout.samples, [whole]) else { return [] }
        var sums: [Int: (total: Double, count: Int)] = [:]
        for s in readout.samples where s.source == source && s.usable && s.inside(whole) {
            let minute = Int(((s.middle - startMs) / 60_000).rounded(.down))
            let old = sums[minute] ?? (0, 0)
            sums[minute] = (old.total + s.bpm, old.count + 1)
        }
        return sums.keys.sorted().compactMap { minute in
            sums[minute].map { Minute(ms: startMs + (Double(minute) + 0.5) * 60_000, bpm: $0.total / Double($0.count)) }
        }
    }
}
