import SwiftUI
import TrackEvolutionKit

/// Heart rate for files while they are being imported (NS-63 ticket 4): *Sync
/// rates* without going back for it. The same rules (`HeartRatePast`) and the same
/// doubt about the car's clock, so the driver sees the recordings against that
/// day's heart rate before *Save*.
@MainActor
@Observable
final class HeartRateImportModel {
    /// The recordings of one day. A batch can hold several.
    struct Day: Identifiable, Hashable {
        /// `yyyy-MM-dd`.
        var id: String
        /// Midnight, by the files' clock.
        var startMs: Double
        var sessions: [HeartRatePast.Session]
        /// A file's date couldn't be the event's, so the event's was used.
        var usesEventDate: Bool
    }

    /// *Add heart rate*. On when the review opens: heart rate is on, and what was
    /// found is on the card above *Save*.
    var isOn = true
    /// Minutes the recordings are moved by. One for the batch: one car, one clock.
    private(set) var shift = 0
    /// The driver has moved it here, so nothing else does.
    private var touched = false
    /// The event whose other recordings were last asked about.
    private var asked = 0
    /// What Apple Health answered, by day.
    var found: [String: HeartRatePastModel.Found] = [:]

    let zone: TimeZone

    init(zone: TimeZone = .current) {
        self.zone = zone
    }

    func move(by minutes: Int) {
        touched = true
        shift = HeartRatePastModel.limited(shift + minutes)
    }

    /// The same car's clock was lined up for this event before: start from there.
    func remember(eventId: Int, _ clockShift: @MainActor (Int) async -> Int?) async {
        guard eventId != asked, !touched else { return }
        asked = eventId
        let saved = eventId == 0 ? nil : await clockShift(eventId)
        guard eventId == asked, !touched else { return }
        shift = saved ?? 0
    }

    /// The recordings by day, in order. One whose day can't be told is in none.
    func days(_ sessions: [HeartRatePast.Session]) -> [Day] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        var out: [String: Day] = [:]
        for s in sessions {
            guard let start = HeartRatePast.start(of: s, in: zone) else { continue }
            let id = start.usedEventDate ? s.startDate : s.recorded.date
            let midnight = calendar.startOfDay(for: Date(timeIntervalSince1970: start.ms / 1000)).timeIntervalSince1970 * 1000
            var day = out[id] ?? Day(id: id, startMs: midnight, sessions: [], usesEventDate: false)
            day.sessions.append(s)
            day.usesEventDate = day.usesEventDate || start.usedEventDate
            out[id] = day
        }
        return out.values.sorted { $0.id < $1.id }
    }

    // MARK: - Reading

    /// The whole day and enough on each side that moving the clock, or a file that
    /// gets its laps later, needs no second read.
    func read(_ day: Day, _ heart: HeartRateController) async {
        switch found[day.id] {
        case .read, .reading, .beyondAccess: return
        case nil, .failed: break
        }
        found[day.id] = .reading
        let end = day.startMs + 24 * 3_600_000
        let last = day.sessions.compactMap { range($0)?.upperBound }.max() ?? end
        if let earliest = await heart.earliestReadable(), earliest.timeIntervalSince1970 * 1000 > last {
            found[day.id] = .beyondAccess(earliest)
            return
        }
        let margin = HeartRatePastModel.MARGIN_H * 3_600_000
        do {
            found[day.id] = .read(try await heart.pastHeartRate(from: day.startMs - margin, to: end + margin))
        } catch {
            found[day.id] = .failed(error.localizedDescription)
        }
    }

    // MARK: - What a save adds

    /// A recording's place on the clock, as it has been moved.
    func range(_ session: HeartRatePast.Session) -> ClosedRange<Double>? {
        HeartRatePast.start(of: session, in: zone, shiftMinutes: shift).map {
            $0.ms...($0.ms + max(HeartRatePast.spanMs(session), 1))
        }
    }

    /// The laps' windows, for a recording that has readings inside them.
    private func windows(_ session: HeartRatePast.Session, in readout: HeartRateReadout) -> [HeartRate.Window] {
        guard let range = range(session) else { return [] }
        let windows = HeartRatePast.windows(session, startedAtMs: range.lowerBound)
        return HeartRate.pickSource(readout.samples, windows) == nil ? [] : windows
    }

    /// The windows a saved file's session is given. None with *Add heart rate* off,
    /// or where nothing was found: the driver hasn't seen that clock against
    /// anything, so nothing is looked for by it later either.
    func windows(_ id: Int, of sessions: [HeartRatePast.Session]) -> [HeartRate.Window] {
        guard isOn, let day = days(sessions).first(where: { $0.sessions.contains { $0.id == id } }),
              let session = day.sessions.first(where: { $0.id == id }), case .read(let readout) = found[day.id]
        else { return [] }
        return windows(session, in: readout)
    }

    /// How many of a day's recordings a save would add heart rate to.
    func count(_ day: Day, _ readout: HeartRateReadout) -> Int {
        day.sessions.filter { !windows($0, in: readout).isEmpty }.count
    }

    static func foundText(_ found: Int, of all: Int) -> String {
        guard found > 0 else {
            return "No heart rate at these times. If your watch or ring hasn't synced yet, save now and use Sync rates in Settings later."
        }
        return found == all
            ? (all == 1 ? "Heart rate found for this recording." : "Heart rate found for all \(all) recordings.")
            : "Heart rate found for \(found) of \(all) recordings."
    }
}

/// *Add heart rate*, on an import's review: a switch, each day's recordings over
/// that day's heart rate, and the clock to line them up with.
struct HeartRateImportCard: View {
    @Bindable var model: HeartRateImportModel
    let sessions: [HeartRatePast.Session]
    let heart: HeartRateController
    let disabled: Bool

    private struct Key: Hashable {
        var eventId: Int
        var days: [String]
        var isOn: Bool
    }

    var body: some View {
        if !sessions.isEmpty {
            let days = model.days(sessions)
            TECard {
                VStack(alignment: .leading, spacing: 12) {
                    Toggle(isOn: $model.isOn) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Add heart rate")
                                .teStyle(.h3)
                                .foregroundStyle(Color(.textStrong))
                            Text("From Apple Health, matched by the date and time in the file name.")
                                .teStyle(.sm)
                                .foregroundStyle(Color(.textMuted))
                        }
                    }
                    .tint(Color(.accent))
                    .disabled(disabled)
                    .accessibilityIdentifier("reviewHeartRate")
                    if model.isOn {
                        ForEach(days) { day in section(day, titled: days.count > 1) }
                        if days.isEmpty {
                            note("The file names have a date this event can't have, and it ran more than one day, so nothing says which day each recording was.")
                        }
                        if days.contains(where: hasReadings) {
                            note("The shaded blocks are your recordings. Your heart rate should be up inside them. If it's up beside them, the car's clock was off, so move the blocks until they fit.")
                            HeartRateClockControl(shift: model.shift, zone: model.zone, disabled: disabled) { model.move(by: $0) }
                        }
                    }
                }
            }
            // Not a `.task(id:)`: a day more would cancel the read of the others.
            .onChange(of: Key(eventId: sessions[0].eventId, days: days.map(\.id), isOn: model.isOn), initial: true) {
                guard model.isOn else { return }
                let eventId = sessions[0].eventId
                Task {
                    await model.remember(eventId: eventId) { await heart.clockShift(eventId: $0) }
                    for day in days { await model.read(day, heart) }
                }
            }
        }
    }

    private func hasReadings(_ day: HeartRateImportModel.Day) -> Bool {
        if case .read(let readout) = model.found[day.id] { return !readout.samples.isEmpty }
        return false
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .teStyle(.sm)
            .foregroundStyle(Color(.textMuted))
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private func section(_ day: HeartRateImportModel.Day, titled: Bool) -> some View {
        if titled {
            Text(EventDates.fmtDate(day.id))
                .teStyle(.bodyStrong)
                .foregroundStyle(Color(.textStrong))
        }
        if day.usesEventDate {
            note("The file name has a date this event can't have, so the app uses \(EventDates.fmtDate(day.id)) with the file's time.")
        }
        switch model.found[day.id] {
        case nil, .reading:
            ProgressView("Reading Apple Health…").frame(maxWidth: .infinity)
        case .failed(let why):
            TEErrorBanner(message: "Couldn't read Apple Health. \(why)")
            Button("Try again") { Task { await model.read(day, heart) } }
                .buttonStyle(TEButtonStyle(kind: .quiet))
        case .beyondAccess(let date):
            note("Track Evolution can read your heart rate only from \(date.formatted(date: .abbreviated, time: .omitted)) on, so it can't tell whether there is any for this day. You can share more in the Health app, under your profile, Privacy, Apps.")
        case .read(let readout):
            if !readout.samples.isEmpty {
                HeartRateDayChart(readout: readout, recordings: day.sessions.compactMap(model.range), base: base(day), zone: model.zone)
            }
            Text(HeartRateImportModel.foundText(model.count(day, readout), of: day.sessions.count))
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("reviewHeartRateFound")
        }
    }

    /// The day's recordings before the clock was moved, which the chart stays on.
    private func base(_ day: HeartRateImportModel.Day) -> ClosedRange<Double>? {
        let ranges = day.sessions.compactMap { s in
            HeartRatePast.start(of: s, in: model.zone).map { ($0.ms, $0.ms + HeartRatePast.spanMs(s)) }
        }
        guard let low = ranges.map(\.0).min(), let high = ranges.map(\.1).max(), high > low else { return nil }
        return low...high
    }
}
