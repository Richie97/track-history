import SwiftUI
import TrackEvolutionKit
import UniformTypeIdentifiers

/// Settings → Heart rate → *Sync rates* (NS-63 ticket 4): heart rate for sessions
/// imported earlier, an event at a time.
///
/// Nothing is stored until the driver has seen the event's recordings against that
/// day's heart rate: the times are from file names, so from a clock somebody set
/// by hand.
struct HeartRatePastScreen: View {
    @Environment(HeartRateController.self) private var heart
    @Environment(\.dismiss) private var dismiss
    @State private var model = HeartRatePastModel()

    var body: some View {
        NavigationStack {
            TEPage { content }
                .background(Color(.bgPage))
                .navigationTitle("Sync rates")
                .navigationBarTitleDisplayMode(.inline)
                .navigationDestination(for: Int.self) { HeartRatePastEventScreen(eventId: $0, model: model) }
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Done") { dismiss() }
                            .accessibilityIdentifier("heartRatePastDone")
                    }
                }
        }
        .task { await model.load(heart) }
    }

    @ViewBuilder
    private var content: some View {
        if let events = model.events {
            if events.isEmpty {
                Text("None of your imported sessions has a date and time in its recording's file name. A Corvette or Cadillac PDR video does; a GoPro one doesn't.")
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                    .accessibilityIdentifier("heartRatePastEmpty")
            } else {
                Text("Choose an event to compare its recordings with your heart rate that day, then add it to the laps.")
                    .teStyle(.body)
                    .foregroundStyle(Color(.textBody))
                HeartRateRecordingsCard(model: model, asks: !model.unplaced.isEmpty)
                ForEach(events) { event in
                    NavigationLink(value: event.id) { row(event) }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("heartRatePastEvent-\(event.id)")
                }
            }
        } else if let error = model.loadError {
            TEErrorBanner(message: error)
            Button("Try again") { Task { await model.load(heart) } }
                .buttonStyle(TEButtonStyle(kind: .quiet))
        } else {
            ProgressView().frame(maxWidth: .infinity)
        }
    }

    private func row(_ event: HeartRatePastModel.Event) -> some View {
        TECard {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(event.trackName)
                        .teStyle(.bodyStrong)
                        .foregroundStyle(Color(.textStrong))
                    Text("\(EventDates.fmtDate(event.startDate)) · \(Self.summary(event))")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .imageScale(.small)
                    .foregroundStyle(Color(.textFaint))
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    static func summary(_ event: HeartRatePastModel.Event) -> String {
        let all = HeartRatePastModel.count(event.sessions.count, "recording")
        let done = event.sessions.filter(\.hasHeartRate).count
        return done == 0 ? all : done == event.sessions.count ? "\(all), all with heart rate" : "\(all), \(done) with heart rate"
    }
}

/// One event: its recordings laid over the day's heart rate, the clock to line them
/// up with, and *Add*.
private struct HeartRatePastEventScreen: View {
    let eventId: Int
    let model: HeartRatePastModel
    @Environment(HeartRateController.self) private var heart

    var body: some View {
        TEPage {
            if let event = model.event(eventId) { content(event) }
        }
        .background(Color(.bgPage))
        .navigationTitle(model.event(eventId)?.trackName ?? "Event")
        .navigationBarTitleDisplayMode(.inline)
        .task { if let event = model.event(eventId) { await model.read(event, heart) } }
    }

    @ViewBuilder
    private func content(_ event: HeartRatePastModel.Event) -> some View {
        if model.usesEventDate(event) {
            Text("The file names have a date this event can't have, so the car's date was wrong. The app uses \(EventDates.fmtDate(event.startDate)) with the files' times.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
        }
        switch model.found[eventId] {
        case nil where model.span(event) == nil:
            Text("The file names have a date this event can't have, and it ran more than one day, so nothing says which day each recording was.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
        case nil, .reading:
            ProgressView("Reading Apple Health…").frame(maxWidth: .infinity)
        case .failed(let why):
            TEErrorBanner(message: "Couldn't read Apple Health. \(why)")
            Button("Try again") { Task { await model.read(event, heart) } }
                .buttonStyle(TEButtonStyle(kind: .quiet))
        case .beyondAccess(let date):
            Text("Track Evolution can read your heart rate only from \(date.formatted(date: .abbreviated, time: .omitted)) on, so it can't tell whether there is any for this event. You can share more in the Health app, under your profile, Privacy, Apps.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
                .accessibilityIdentifier("heartRatePastBeyond")
        case .read(let readout):
            clock(event, readout)
            sessions(event)
            add(event)
            HeartRateRecordingsCard(model: model, asks: event.sessions.contains { !$0.isReady })
        }
    }

    // MARK: - The clock

    private func clock(_ event: HeartRatePastModel.Event, _ readout: HeartRateReadout) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Do they line up?")
                    .teStyle(.h3)
                    .foregroundStyle(Color(.textStrong))
                Text("The shaded blocks are your recordings, at the times in their file names. Your heart rate should be up inside them. If it's up beside them, the car's clock was off, so move the blocks until they fit.")
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                    .fixedSize(horizontal: false, vertical: true)
                HeartRateDayChart(
                    readout: readout,
                    recordings: event.sessions.compactMap { s in
                        model.startMs(s).map { $0...($0 + max(HeartRatePast.spanMs(s), 1)) }
                    },
                    // The heart rate stays where it is while the blocks move.
                    base: model.span(event), zone: model.zone
                )
                HeartRateClockControl(shift: model.shift(eventId), zone: model.zone, disabled: model.isWorking) {
                    model.move(eventId, by: $0)
                }
            }
        }
    }

    // MARK: - The recordings

    private func sessions(_ event: HeartRatePastModel.Event) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(event.sessions) { session in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title(session))
                            .teStyle(.bodyStrong)
                            .foregroundStyle(Color(.textStrong))
                        Text(foundText(session))
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textMuted))
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("heartRatePastSession-\(session.id)")
                }
            }
        }
    }

    private func title(_ session: HeartRatePast.Session) -> String {
        let name = session.label ?? session.file
        guard let ms = model.startMs(session) else { return name }
        return "\(name), from \(HeartRateDayChart.clock(ms, model.zone))"
    }

    private func foundText(_ session: HeartRatePast.Session) -> String {
        guard model.startMs(session) != nil else { return "Its date can't be worked out." }
        guard let average = model.average(session) else {
            return model.isBeyondAccess(session)
                ? "Older than the heart rate you share with the app." : "No heart rate found at that time."
        }
        let found = "~\(average.bpm) avg while recording, from \(average.source)"
        if session.hasHeartRate { return "\(found). On its laps." }
        return session.isReady ? "\(found)." : "\(found). Its laps need the recording."
    }

    // MARK: - Adding

    @ViewBuilder
    private func add(_ event: HeartRatePastModel.Event) -> some View {
        let sessions = model.addable(event)
        if let result = model.results[eventId], !result.isEmpty {
            Text(result)
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
                .accessibilityIdentifier("heartRatePastResult")
        }
        if !sessions.isEmpty {
            Button(model.progress ?? Self.addTitle(sessions)) { Task { await model.add(event, heart) } }
                .buttonStyle(TEButtonStyle(kind: .accent))
                .disabled(model.isWorking)
                .accessibilityIdentifier("heartRatePastAdd")
        } else if event.sessions.allSatisfy({ model.average($0) == nil }) {
            Text("No heart rate found at these times. Check that you wore your watch or ring that day, and that Track Evolution can read Heart Rate in the Health app.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
        }
    }

    static func addTitle(_ sessions: [HeartRatePast.Session]) -> String {
        let verb = sessions.allSatisfy(\.hasHeartRate) ? "Replace" : "Add"
        return "\(verb) heart rate for \(HeartRatePastModel.count(sessions.count, "session"))"
    }
}

/// Moves the recordings by hours and minutes, for a car's clock that was off.
struct HeartRateClockControl: View {
    let shift: Int
    let zone: TimeZone
    var disabled = false
    let move: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(HeartRatePastModel.shiftText(shift))
                .teStyle(.bodyStrong)
                .foregroundStyle(Color(.textStrong))
                .accessibilityIdentifier("heartRatePastShift")
            stepper("Hours", 60)
            stepper("Minutes", 1)
            Text("Times are \(zone.localizedName(for: .generic, locale: .current) ?? zone.identifier). Averages hold up if the clock is still a minute out. Where on the lap your heart rate rose doesn't.")
                .teStyle(.xs)
                .foregroundStyle(Color(.textFaint))
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func stepper(_ name: String, _ minutes: Int) -> some View {
        Stepper {
            Text(name).teStyle(.sm).foregroundStyle(Color(.textBody))
        } onIncrement: {
            move(minutes)
        } onDecrement: {
            move(-minutes)
        }
        .disabled(disabled)
        .accessibilityValue(HeartRatePastModel.shiftText(shift))
        .accessibilityIdentifier("heartRatePast\(name)")
    }
}

/// Asks for the recordings of sessions imported before the app kept where in the
/// file each lap began.
private struct HeartRateRecordingsCard: View {
    let model: HeartRatePastModel
    /// Whether anything on this page still needs one.
    let asks: Bool
    @Environment(HeartRateController.self) private var heart
    @State private var showingFiles = false
    @State private var showingPhotos = false

    var body: some View {
        // What came of the last pick outlives the need for one: with every lap
        // found, the note is all that's left to say.
        if asks || model.pickedNote != nil || model.pickError != nil {
            TECard {
                VStack(alignment: .leading, spacing: 12) {
                    if asks { ask }
                    if let note = model.pickedNote {
                        Text(note)
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textBody))
                            .accessibilityIdentifier("heartRatePastPicked")
                    }
                    if let error = model.pickError { TEErrorBanner(message: error) }
                }
            }
        }
    }

    @ViewBuilder
    private var ask: some View {
        Text("\(HeartRatePastModel.count(model.unplaced.count, "session")) \(model.unplaced.count == 1 ? "needs its" : "need their") recording")
            .teStyle(.h3)
            .foregroundStyle(Color(.textStrong))
        Text("These were imported before the app kept where in the video each lap began. Choose the videos again and it finds the laps in them. They're read on this phone and not uploaded.")
            .teStyle(.sm)
            .foregroundStyle(Color(.textMuted))
            .fixedSize(horizontal: false, vertical: true)
        if let progress = model.progress {
            HStack(spacing: 10) {
                ProgressView()
                Text(progress).teStyle(.sm).foregroundStyle(Color(.textMuted))
            }
        } else {
            filesButton
            photosButton
        }
    }

    // One presentation modifier to a view, as on the import screen.
    private var filesButton: some View {
        Button("Choose from Files") { showingFiles = true }
            .buttonStyle(TEButtonStyle(kind: .quiet))
            .accessibilityIdentifier("heartRatePastFiles")
            .fileImporter(
                isPresented: $showingFiles,
                allowedContentTypes: [.mpeg4Movie, .quickTimeMovie, .movie, .vbo, .commaSeparatedText],
                allowsMultipleSelection: true
            ) { result in
                switch result {
                case .success(let urls):
                    Task { await model.place(urls.map { PickedVideo(name: $0.lastPathComponent, url: $0) }, heart) }
                case .failure(let error):
                    model.pickError = error.localizedDescription
                }
            }
    }

    private var photosButton: some View {
        Button("Choose from Photos") {
            Task {
                if await PhotoLibraryVideos.authorize() {
                    showingPhotos = true
                } else {
                    model.pickError = PickerFailure.photoAccessDenied.message
                }
            }
        }
        .buttonStyle(TEButtonStyle(kind: .quiet))
        .accessibilityIdentifier("heartRatePastPhotos")
        .sheet(isPresented: $showingPhotos) {
            PhotoVideoPicker(
                onPicked: { ids in
                    showingPhotos = false
                    Task { await model.placeFromPhotos(ids, heart) }
                },
                onCancel: { showingPhotos = false }
            )
            .ignoresSafeArea()
        }
    }
}

/// The hours around an event's recordings: heart rate as a mean a minute, and a
/// block for each recording. A `Canvas`, because it is one line and some
/// rectangles, and Swift Charts takes badly to marks of two kinds
/// (`ProgressChart`).
struct HeartRateDayChart: View {
    let readout: HeartRateReadout
    let recordings: [ClosedRange<Double>]
    /// The recordings' span before the clock was moved.
    let base: ClosedRange<Double>?
    let zone: TimeZone

    private static let HOUR = 3_600_000.0
    /// A hole longer than this is a hole in the line.
    private static let BREAK_MS = 5 * 60_000.0

    /// Hours on each side of where the files put the recordings. Few sizes, so that
    /// moving the clock moves the blocks and leaves the line where it is.
    private static let MARGINS_H = [2.0, 4, 8, 13]

    /// The narrowest that shows the blocks with half an hour to spare.
    static func domain(base: ClosedRange<Double>?, recordings: [ClosedRange<Double>]) -> ClosedRange<Double>? {
        guard let low = recordings.map(\.lowerBound).min(), let high = recordings.map(\.upperBound).max() else { return base }
        let base = base ?? low...high
        for hours in MARGINS_H {
            let out = (base.lowerBound - hours * HOUR)...(base.upperBound + hours * HOUR)
            if out.lowerBound <= low - HOUR / 2, out.upperBound >= high + HOUR / 2 { return out }
        }
        return min(base.lowerBound, low - HOUR)...max(base.upperBound, high + HOUR)
    }

    var body: some View {
        if let domain = Self.domain(base: base, recordings: recordings) {
            let minutes = HeartRatePast.minutes(readout, from: domain.lowerBound, to: domain.upperBound)
            VStack(alignment: .leading, spacing: 4) {
                Canvas { context, size in
                    let width = domain.upperBound - domain.lowerBound
                    func x(_ ms: Double) -> CGFloat { size.width * (ms - domain.lowerBound) / width }
                    for r in recordings {
                        let rect = CGRect(x: x(r.lowerBound), y: 0, width: max(2, x(r.upperBound) - x(r.lowerBound)), height: size.height)
                        context.fill(Path(rect), with: .color(Color(.accent).opacity(0.25)))
                    }
                    guard let low = minutes.map(\.bpm).min(), let high = minutes.map(\.bpm).max() else { return }
                    // Never so close that a resting hour looks like an effort.
                    let range = max(high - low, 30)
                    func y(_ bpm: Double) -> CGFloat { 4 + (size.height - 8) * (1 - (bpm - low) / range) }
                    var path = Path()
                    for (i, m) in minutes.enumerated() {
                        let p = CGPoint(x: x(m.ms), y: y(m.bpm))
                        if i > 0, m.ms - minutes[i - 1].ms <= Self.BREAK_MS {
                            path.addLine(to: p)
                        } else {
                            // A minute alone still shows, as a dot.
                            path.addEllipse(in: CGRect(x: p.x - 0.75, y: p.y - 0.75, width: 1.5, height: 1.5))
                            path.move(to: p)
                        }
                    }
                    context.stroke(path, with: .color(Color(.chartLine)), style: .init(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
                }
                .frame(height: 140)
                HStack {
                    Text(Self.clock(domain.lowerBound, zone))
                    Spacer()
                    Text(Self.clock(domain.upperBound, zone))
                }
                .teStyle(.xxs)
                .foregroundStyle(Color(.textFaint))
            }
            .accessibilityElement()
            .accessibilityLabel("Heart rate around your recordings")
            .accessibilityValue(Self.spoken(minutes, recordings))
        }
    }

    static func clock(_ ms: Double, _ zone: TimeZone) -> String {
        Date(timeIntervalSince1970: ms / 1000)
            .formatted(Date.FormatStyle(date: .omitted, time: .shortened, timeZone: zone))
    }

    /// The question the picture asks, in numbers: is it higher inside than out?
    static func spoken(_ minutes: [HeartRatePast.Minute], _ recordings: [ClosedRange<Double>]) -> String {
        func mean(_ list: [HeartRatePast.Minute]) -> Int? {
            list.isEmpty ? nil : Int((list.map(\.bpm).reduce(0, +) / Double(list.count)).rounded())
        }
        let inside = mean(minutes.filter { m in recordings.contains { $0.contains(m.ms) } })
        let outside = mean(minutes.filter { m in !recordings.contains { $0.contains(m.ms) } })
        guard inside != nil || outside != nil else { return "No heart rate" }
        return "\(inside.map { "\($0) average" } ?? "None") during recordings, \(outside.map { "\($0) average" } ?? "none") outside them"
    }
}
