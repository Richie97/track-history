import Foundation

/// What the track page's **Corners** card says (NS-59): the words and numbers
/// drawn from a `CornerTrends` response, kept here so they are testable against
/// the `track-corners` golden without a simulator.
///
/// Not a port of the analysis — the server computed every figure — and not
/// pinned by `contracts/logic/`: this only chooses which of the response's
/// numbers a row shows and formats them in the account's units.
///
/// One rule runs through all of it: a row's *first → latest* pair, its trend
/// line and its compare are read from the **dry** visits, the same visits the
/// server's `gained_ms`, `left_ms` and `best_time_ms` come from. A wet event
/// is in the response and in the expanded list, marked, and never in a figure.
public enum CornerTrendCard {
    /// The server's `DRY`: no conditions recorded, or "dry".
    public static func isDry(_ conditions: String?) -> Bool {
        conditions == nil || conditions == "dry"
    }

    // MARK: - Formatting

    /// A corner's time in seconds, "6.21": a corner takes seconds, and `m:ss.fff`
    /// would spend most of its width on a zero.
    public static func fmtSeconds(_ ms: Int) -> String {
        Units.toFixed(Double(ms) / 1000, 2)
    }

    /// A signed gap in seconds, "+0.31 s" / "−0.42 s".
    public static func fmtGap(_ ms: Int) -> String {
        "\(ms < 0 ? "−" : "+")\(fmtSeconds(abs(ms))) s"
    }

    /// "T5".
    public static func cornerLabel(_ n: Int) -> String { "T\(n)" }

    /// "Feb 2026" from an ISO date, or nil when it does not parse.
    public static func monthYear(_ iso: String, locale: Locale = .autoupdatingCurrent) -> String? {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0) ?? .gmt
        guard let date = EventDates.date(fromISO: iso, calendar: utc) else { return nil }
        return date.formatted(
            Date.FormatStyle(locale: locale, calendar: utc, timeZone: utc.timeZone)
                .month(.abbreviated)
                .year()
        )
    }

    /// The car picker's name for a group: the car's, or the "no car linked" group.
    public static func carName(_ vehicle: CornerTrends.TrendVehicle) -> String {
        vehicle.name ?? "No car linked"
    }

    private static func events(_ n: Int) -> String { n == 1 ? "1 event" : "\(n) events" }

    // MARK: - Rows

    /// Indexes into `trends.events` of this corner's dry visits, oldest first.
    public static func dryVisits(_ corner: CornerTrends.Corner, _ trends: CornerTrends) -> [Int] {
        trends.events.indices.filter { i in
            i < corner.visits.count && corner.visits[i] != nil && isDry(trends.events[i].conditions)
        }
    }

    /// One corner's row.
    public struct Row: Identifiable, Hashable, Sendable {
        public var n: Int
        /// "T5".
        public var label: String
        /// "68 → 74 mph", one figure with a single visit, "—" with none.
        public var speed: String
        /// "6.21 → 5.98 s", likewise.
        public var time: String
        /// The latest dry visit against the corner's best: "best", "+0.31 s",
        /// or "—" with fewer than two dry visits.
        public var verdict: String
        /// The latest dry visit is the best one.
        public var isBest: Bool
        /// The times behind the pair, oldest first: the row's trend line.
        public var trend: [Int]

        public var id: Int { n }
    }

    public static func rows(_ trends: CornerTrends, _ units: UnitSystem) -> [Row] {
        trends.corners.map { corner in
            // The dry visits; every visit when none was dry, as the web's
            // `seen = dry.length ? dry : all` — such a corner has no verdict.
            let dry = dryVisits(corner, trends).compactMap { corner.visits[$0] }
            let visits = dry.isEmpty ? corner.visits.compactMap(\.self) : dry
            let speeds = visits.map { Units.toFixed(Units.convSpeedKph($0.minSpeedKph, units), 0) }
            let times = visits.map { fmtSeconds($0.timeMs) }
            let best = corner.leftMs.map { $0 <= 0 } ?? false
            return Row(
                n: corner.n,
                label: cornerLabel(corner.n),
                speed: pair(speeds, unit: Units.speedUnit(units)),
                time: pair(times, unit: "s"),
                verdict: corner.leftMs.map { $0 <= 0 ? "best" : fmtGap($0) } ?? "—",
                isBest: best,
                trend: visits.map(\.timeMs)
            )
        }
    }

    /// "first → latest unit", "only unit", or "—".
    private static func pair(_ values: [String], unit: String) -> String {
        guard let first = values.first, let last = values.last else { return "—" }
        return values.count == 1 ? "\(first) \(unit)" : "\(first) → \(last) \(unit)"
    }

    // MARK: - Headline

    /// The two lines above the rows; each nil when the server named no corner.
    public struct Headline: Hashable, Sendable {
        /// "T5 −0.42 s since Mar 2025".
        public var gained: String?
        /// "T10 +0.31 s off your own best".
        public var left: String?
    }

    public static func headline(_ trends: CornerTrends, locale: Locale = .autoupdatingCurrent) -> Headline {
        func corner(_ n: Int?) -> CornerTrends.Corner? {
            n.flatMap { n in trends.corners.first { $0.n == n } }
        }
        var out = Headline()
        if let c = corner(trends.headline.mostGained), let gained = c.gainedMs, gained > 0 {
            let since = dryVisits(c, trends).first
                .flatMap { monthYear(trends.events[$0].startDate, locale: locale) }
            out.gained = "\(cornerLabel(c.n)) \(fmtGap(-gained))" + (since.map { " since \($0)" } ?? "")
        }
        if let c = corner(trends.headline.mostLeft), let left = c.leftMs, left > 0 {
            out.left = "\(cornerLabel(c.n)) \(fmtGap(left)) off your own best"
        }
        return out
    }

    // MARK: - An opened row

    /// One event's visit to a corner, in the opened row.
    public struct VisitRow: Identifiable, Hashable, Sendable {
        /// Index into `trends.events`.
        public var index: Int
        public var eventId: Int
        /// "Mar 8, 2025".
        public var date: String
        /// "Wet", "Damp", "Mixed" — nil for a dry event.
        public var conditions: String?
        /// "74 mph", or "—" where the lap does not cover the corner.
        public var speed: String
        /// "5.98 s", likewise.
        public var time: String
        /// The corner's best dry visit.
        public var isBest: Bool

        public var id: Int { index }
    }

    /// Every event in the trend, oldest first, wet ones marked.
    public static func visits(
        _ corner: CornerTrends.Corner, _ trends: CornerTrends, _ units: UnitSystem
    ) -> [VisitRow] {
        let best = bestVisit(corner, trends)
        return trends.events.indices.map { i in
            let event = trends.events[i]
            let visit = i < corner.visits.count ? corner.visits[i] : nil
            return VisitRow(
                index: i,
                eventId: event.eventId,
                date: EventDates.fmtDate(event.startDate),
                conditions: isDry(event.conditions) ? nil : event.conditions.map(capitalized),
                speed: visit.map { Units.fmtSpeedKph($0.minSpeedKph, units) } ?? "—",
                time: visit.map { "\(fmtSeconds($0.timeMs)) s" } ?? "—",
                isBest: i == best
            )
        }
    }

    private static func capitalized(_ word: String) -> String {
        word.prefix(1).uppercased() + word.dropFirst()
    }

    /// The index of the corner's quickest dry visit (the earliest of equals),
    /// which is the visit `best_time_ms` is the time of. Found by position
    /// rather than through `best_event_id`, so it cannot land on another row.
    public static func bestVisit(_ corner: CornerTrends.Corner, _ trends: CornerTrends) -> Int? {
        dryVisits(corner, trends).min { a, b in
            (corner.visits[a]?.timeMs ?? .max, a) < (corner.visits[b]?.timeMs ?? .max, b)
        }
    }

    /// The two laps *Compare these laps* opens.
    public struct ComparePick: Hashable, Sendable {
        /// Indexes into `trends.events`.
        public var latest: Int
        public var against: Int
        /// The compare's lap A, "current me": the latest dry visit's lap.
        public var a: Int
        /// Its lap B: the best visit's lap, or the first when the latest is the best.
        public var b: Int
    }

    /// The latest dry visit against the corner's best one — and, when the
    /// latest *is* the best, against the first, which is the pair the row's
    /// gain is measured between. nil with fewer than two dry visits.
    public static func comparePick(_ corner: CornerTrends.Corner, _ trends: CornerTrends) -> ComparePick? {
        let dry = dryVisits(corner, trends)
        guard dry.count >= 2, let first = dry.first, let latest = dry.last,
              let best = bestVisit(corner, trends)
        else { return nil }
        let against = best == latest ? first : best
        return ComparePick(
            latest: latest, against: against,
            a: trends.events[latest].lapId, b: trends.events[against].lapId
        )
    }

    // MARK: - Footer and empty state

    /// Why an event was left out, in the web's words (`EXCLUDED_REASONS` in
    /// `public/js/corner-trends-view.js`); an unknown reason reads generically.
    public static func reasonText(_ reason: String) -> String {
        switch reason {
        case "length": "lap length didn't match"
        case "alignment": "start/finish line couldn't be matched"
        case "no_direction": "no steering or yaw data"
        case "no_data": "no speed or cornering data"
        default: "couldn't be lined up"
        }
    }

    /// The distinct reasons, in the order they first appear.
    private static func reasons(_ trends: CornerTrends) -> String {
        var reasons: [String] = []
        for text in trends.excluded.map({ reasonText($0.reason) }) where !reasons.contains(text) {
            reasons.append(text)
        }
        return reasons.joined(separator: "; ")
    }

    /// "1 left out (lap length didn't match)", or nil when nothing was.
    public static func excludedText(_ trends: CornerTrends) -> String? {
        guard !trends.excluded.isEmpty else { return nil }
        return "\(trends.excluded.count) left out (\(reasons(trends)))"
    }

    /// "5 events · 1 left out (lap length didn't match)".
    public static func footer(_ trends: CornerTrends) -> String {
        [events(trends.events.count), excludedText(trends)].compactMap(\.self).joined(separator: " · ")
    }

    /// The card's last line, in the web's words.
    public static let NUMBERING_NOTE = "Corner numbers are the app's own for this track, not the circuit's."

    /// What the card says with no corner list, naming what is missing —
    /// `trendEmptyText` in `public/js/corner-trends-view.js`, word for word.
    public static func emptyText(_ trends: CornerTrends) -> String {
        let n = trends.events.count
        let out = trends.excluded.count
        let several = trends.vehicles.count > 1
        if trends.vehicles.isEmpty {
            return "Corner trends compare your events here with each other. No event at this track has telemetry yet — import or record a session at two of them."
        }
        if n >= 2 { return "No corner was found in these laps, so there is no trend to show yet." }
        let have = "\(n == 1 ? "Only one event" : "No event") here\(several ? " in this car" : "") has telemetry that can be used"
        let need = n == 1 ? "one more" : "two"
        let left = out > 0 ? " \(out) \(out == 1 ? "was" : "were") left out (\(reasons(trends)))." : ""
        return "\(have). A trend needs \(need): import or record a session at another event\(several ? " in the same car" : "").\(left)"
    }

    // MARK: - The map

    /// The stretch of the racing line a corner covers, `startM`…`endM` along
    /// the lap, as `[x, y]` points in the line's own metres. The ends are
    /// interpolated, since the line is far coarser than the corner grid.
    /// Empty when the line does not reach the corner.
    public static func cornerLine(_ line: CornerTrends.Line, startM: Double, endM: Double) -> [[Double]] {
        let n = min(line.points.count, line.distanceM.count)
        guard n >= 2, line.points.prefix(n).allSatisfy({ $0.count >= 2 }) else { return [] }
        let lo = max(startM, line.distanceM[0])
        let hi = min(endM, line.distanceM[n - 1])
        guard hi > lo else { return [] }

        func at(_ d: Double) -> [Double]? {
            guard let i = (1..<n).first(where: { line.distanceM[$0] >= d }) else { return nil }
            let d0 = line.distanceM[i - 1], d1 = line.distanceM[i]
            let f = d1 > d0 ? (d - d0) / (d1 - d0) : 0
            let p = line.points[i - 1], q = line.points[i]
            return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]
        }
        guard let first = at(lo), let last = at(hi) else { return [] }
        let inner = (0..<n)
            .filter { line.distanceM[$0] > lo && line.distanceM[$0] < hi }
            .map { Array(line.points[$0].prefix(2)) }
        return [first] + inner + [last]
    }

    // MARK: - Spoken

    /// The card as one sentence-per-line reading, for a screen reader: the
    /// headline, each row, the footer.
    public static func spoken(
        _ trends: CornerTrends, _ units: UnitSystem, locale: Locale = .autoupdatingCurrent
    ) -> String {
        let head = headline(trends, locale: locale)
        var lines: [String] = []
        if let gained = head.gained { lines.append("Most gained: \(gained)") }
        if let left = head.left { lines.append("Most left: \(left)") }
        for row in rows(trends, units) {
            lines.append("\(row.label): minimum speed \(row.speed), time \(row.time), \(row.verdict)")
        }
        lines.append(footer(trends))
        return lines.joined(separator: ". ")
            .replacingOccurrences(of: " → ", with: " to ")
            .replacingOccurrences(of: "—", with: "no figure")
    }
}
