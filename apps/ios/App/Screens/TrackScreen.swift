import SwiftUI
import TrackEvolutionKit

/// One circuit over time: the progress chart, the goal you're chasing, the course
/// notes you reread the night before, and every event you've run here.
///
/// `viewTrack` in `public/app.js` is the reference. The **setup-vs-lap-times table
/// is deferred** with the rest of the garage feature and is absent rather than
/// stubbed; so is the two-event lap overlay (`viewCompare`). The two-lap telemetry
/// compare (`viewLapCompare`, #165) *is* here, as a sheet, and so is the
/// **Corners** card (NS-59) under the chart, whose rows open that same compare
/// on their own two laps. The leaderboard is
/// **not** a section of this page any more — it is `LeaderboardScreen`, behind a
/// button, for the reason stated there.
struct TrackScreen: View {
    let trackId: Int

    @Environment(AuthController.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(\.layout) private var layout
    /// A student's track, read-only, when a coach opens it (NS-38): the goal,
    /// the course notes, the add-event door, the leaderboard and the share link
    /// are all the owner's, and hide.
    @Environment(\.logbookOwner) private var owner

    @State private var model: TrackModel?
    @State private var showingCompareLaps = false
    /// The two laps the compare opens on when a Corners row asked for it
    /// (NS-59); nil is the compare's own default picks.
    @State private var comparePick: CornerTrendCard.ComparePick?

    /// How wide the compare column gets, or nil for the sheet.
    ///
    /// The event page's numbers, because it is the same kind of content: two laps
    /// of channel traces need the width a track map and its charts need.
    /// Measured against this page's own column rather than the window's class,
    /// for the reason `sideColumnWidth` states.
    private var compareWidth: CGFloat? {
        layout.sideColumnWidth(fraction: 0.46, minimum: 380, maximum: 620)
    }

    var body: some View {
        TELoadable(state: model?.state ?? .loading, retry: { await model?.load() }) {
            if let model, let track = model.track {
                // At expanded width the compare opens in a **column beside** the
                // page rather than as a sheet over it (NS-34 ticket 3). The view
                // is the same `CompareLapsScreen`; only its container changes,
                // which is the whole claim the ticket makes about it.
                if let compareWidth, showingCompareLaps {
                    HStack(spacing: 0) {
                        content(model, track)
                            // Inside the frame on both columns — see the note on
                            // `EventScreen.page`: a greedy `GeometryReader` around
                            // a fixed frame splits the row in half instead.
                            .measuringPaneWidth()
                            .frame(maxWidth: .infinity)
                        Divider()
                        compareColumn
                            .measuringPaneWidth()
                            .frame(width: compareWidth)
                    }
                } else {
                    content(model, track)
                }
            }
        }
        .navigationTitle(model?.track?.name ?? "Track")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if model == nil {
                let model = TrackModel(api: auth.api.scoped(to: owner), trackId: trackId, readOnly: owner.isReadOnly)
                self.model = model
                await model.load()
            }
        }
    }

    /// The compare as a sheet — only where there is no room for it as a column.
    ///
    /// "Where there is room" is `compareWidth`, the same value the column is
    /// drawn from, so the two can never both be showing the same compare — which
    /// is what a width check there and a class check here would eventually allow.
    /// Out of the compare to another screen (#342): close it, then go.
    private func leaveCompare(_ route: Route) {
        showingCompareLaps = false
        router.push(route, at: layout.layoutClass)
    }

    private var compareSheet: Binding<Bool> {
        .init(
            get: { showingCompareLaps && compareWidth == nil },
            set: { showingCompareLaps = $0 }
        )
    }

    /// The compare as this page's right-hand column, with a way to close it —
    /// a sheet has a swipe-down and a column has nothing, so it needs one.
    private var compareColumn: some View {
        // The screen already titles itself, so the column adds only the way out
        // — overlaid rather than stacked above, which would push its heading down
        // and put two headings in a row.
        CompareLapsScreen(
            trackId: trackId, trackName: model?.track?.name, preselect: comparePick, onNavigate: leaveCompare
        )
            // A second row's compare while the column is open is a new pair,
            // and the screen seeds its picks once.
            .id(comparePick)
            .overlay(alignment: .topTrailing) {
                Button {
                    showingCompareLaps = false
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .teStyle(.h3)
                        .foregroundStyle(Color(.textFaint))
                        .padding(TESpacing.pageGutter)
                }
                .accessibilityLabel("Close the comparison")
            }
            .background(Color(.bgPage))
            .accessibilityIdentifier("compareColumn")
    }

    private func content(_ model: TrackModel, _ track: Track) -> some View {
        // The screen's editable fields (notes, the goal, the dry-only filter) live on
        // the model, so the bindings come from it rather than from local @State — one
        // owner for the page's state, and a re-load can't leave a stale copy behind.
        @Bindable var model = model
        return TEPage {
            VStack(alignment: .leading, spacing: 4) {
                Text(track.name)
                    .teStyle(.h1)
                    .foregroundStyle(Color(.textStrong))
                HStack(spacing: 6) {
                    Text("Personal best")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                    TETime(ms: model.personalBest, emphasized: true)
                    Text("· \(fmtCount(model.events.count, "event"))\(model.dryOnly ? " (dry)" : "")")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                    // How much the track climbs and falls (#191), from whatever
                    // telemetry has been imported here. Context, not coaching —
                    // one line, and no more.
                    if !model.elevationLine(auth.units).isEmpty {
                        Text("· \(model.elevationLine(auth.units))")
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textMuted))
                    }
                }
                // What this track has cost across its past events (#147, NS-40)
                // — a roll-up, so Pro; each event's own total stays free. Every
                // past event, dry-only filter or not: a rain weekend still cost
                // the entry fee.
                if Entitlement.canViewSpend(auth.entitlement), let spent = SetupNotebook.spentLine(model.allEvents) {
                    Text(spent)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                        .accessibilityIdentifier("trackSpent")
                }
            }

            chartCard(model, track)
            // Where the lap time came from, corner by corner (NS-59) — in the
            // web panel's place, under the chart. The owner's alone: corner
            // trends join no share and no coach view.
            if !owner.isReadOnly {
                cornersCard(model)
            }
            if !owner.isReadOnly {
                goalCard(model, track)
            }

            // Web parity: offered whenever any event here has laps — the screen
            // explains itself when none of them stored telemetry channels.
            if model.hasComparableLaps {
                Button("Compare two laps") {
                    comparePick = nil
                    showingCompareLaps = true
                }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
                    .accessibilityHint("Pick two laps with telemetry and see where the time is gained or lost")
            }

            // The leaderboard is its own screen rather than a section here: this
            // page is the driver's own history, and a board they may not care
            // about was costing it a screen of space. Offered for every catalog
            // track — before the driver is on it, and before they have been here
            // at all. A push, not a sheet: it is a place you go, and the lap it
            // opens is the sheet.
            // Never in a student's logbook: the drivers on a board consented to be
            // seen by drivers at the track, not by someone's coach (NS-38).
            if track.catalogId != nil, !owner.isReadOnly {
                Button("Leaderboard") { router.push(.leaderboard(trackId: trackId)) }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
                    .accessibilityHint("Best device-timed laps by other drivers at this track — opt-in only")
                    .accessibilityIdentifier("trackLeaderboard")
            }

            // The page title already says which track, so the button doesn't repeat
            // it — a circuit name with a layout suffix wraps to three lines.
            if !owner.isReadOnly {
                Button("+ Add event here") {
                    router.push(.eventForm(.new(presetTrack: track.name)))
                }
                .buttonStyle(TEButtonStyle(kind: .accent))
                .accessibilityLabel("Add event at \(track.name)")
            }

            if let error = model.writeError {
                TEErrorBanner(message: error)
            }

            if !owner.isReadOnly {
                courseNotes(model)
            }

            TESectionHeader("Events", detail: model.dryOnly ? "dry only" : nil)
            if model.events.isEmpty {
                TEEmpty(model.dryOnly ? "No dry events logged here." : "No events at this track yet.")
            } else {
                ForEach(model.events) { event in
                    TENavCard(route: .event(event.id), identifier: "trackEventCard") {
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(EventDates.fmtDate(event.startDate))
                                    .teStyle(.bodyStrong)
                                    .foregroundStyle(Color(.textStrong))
                                TEMeta([
                                    fmtDays(event.days),
                                    event.club,
                                    event.runGroup,
                                    event.conditions?.label
                                ])
                            }
                            Spacer(minLength: 8)
                            VStack(alignment: .trailing, spacing: 2) {
                                TETime(ms: event.bestMs)
                                Text(LapTime.fmtConsistency(event.consistency))
                                    .teStyle(.xxs)
                                    .foregroundStyle(Color(.textFaint))
                            }
                        }
                    }
                }
            }
        }
        .refreshable {
            await model.load()
            if !owner.isReadOnly {
                await model.loadCorners(entitled: Entitlement.canViewCornerTrends(auth.entitlement))
            }
        }
        // The screen's one modal presentation — a second `.sheet` on this view
        // would be the SwiftUI hazard that takes the app down with a watchdog
        // "lost connection" rather than a stack trace. The leaderboard lap used
        // to share this sheet; it now opens from `LeaderboardScreen`, which has
        // its own.
        //
        // Where there is no room for a second column the compare stays the sheet
        // it has always been: there is nowhere to put one, and a half-width lap
        // comparison is a worse comparison rather than a smaller one.
        .sheet(isPresented: compareSheet) {
            CompareLapsScreen(
                trackId: trackId, trackName: track.name, preselect: comparePick, onNavigate: leaveCompare
            )
        }
        .toolbar {
            if !owner.isReadOnly, let url = model.shareURL(serverURL: auth.server.url) {
                ToolbarItem(placement: .topBarTrailing) {
                    // A real share sheet, not the web app's copy-to-clipboard
                    // fallback: sending a run-group organizer your times is the
                    // reason the share link exists.
                    ShareLink(item: url) {
                        Image(systemName: "square.and.arrow.up")
                    }
                }
            }
        }
    }

    /// What the driver wants to reread the night before — theirs alone.
    private func courseNotes(_ model: TrackModel) -> some View {
        @Bindable var model = model
        return VStack(alignment: .leading, spacing: TESpacing.gridGap) {
            TESectionHeader("Course notes")
            TECard {
                VStack(alignment: .leading, spacing: 10) {
                    TEField(label: "Notes to reread the night before") {
                        TextField(
                            "T1: brake at the 300 board, 4th gear\nT5a: patience — late apex, track out over the curb…",
                            text: $model.notes,
                            axis: .vertical
                        )
                        .teInput()
                        .lineLimit(5...12)
                    }
                    HStack(spacing: 12) {
                        Button(model.isSavingNotes ? "Saving…" : "Save notes") {
                            Task { await model.saveNotes() }
                        }
                        .buttonStyle(TEButtonStyle(kind: .quiet))
                        .disabled(model.isSavingNotes || !model.notesChanged)
                        if model.notesSaved {
                            Text("Saved.")
                                .teStyle(.xs)
                                .foregroundStyle(Color(.textMuted))
                        }
                    }
                }
            }

        }
    }

    // MARK: - Corners (NS-59)

    /// The Corners card, or what stands in its place: the Pro offer for a free
    /// account (which never calls the route) and for a 402, a spinner while the
    /// first answer is on its way, the message and *Try again* when it failed.
    private func cornersCard(_ model: TrackModel) -> some View {
        let entitled = Entitlement.canViewCornerTrends(auth.entitlement)
        return Group {
            if !entitled || model.corners == .locked {
                // A 402 is an offer, not an error — and never the sync banner.
                ProUpsellCard(
                    title: "Corner trends",
                    blurb: "Minimum speed and time through every corner, across all your events here — see where the lap time came from, and which corner still has some left."
                )
            } else {
                switch model.corners {
                case .ready(let trends):
                    CornersCard(
                        trends: trends,
                        units: auth.units,
                        expanded: model.cornersExpanded,
                        onToggle: {
                            withAnimation(.snappy) { model.cornersExpanded.toggle() }
                        },
                        selected: model.selectedCorner,
                        onSelect: { model.selectedCorner = model.selectedCorner == $0 ? nil : $0 },
                        onPickCar: { choice in Task { await model.pickCornersCar(choice) } },
                        onCompare: { pick in
                            comparePick = pick
                            showingCompareLaps = true
                        }
                    )
                case .failed(let message):
                    TECard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Corners")
                                .teStyle(.h3)
                                .foregroundStyle(Color(.textStrong))
                            TEErrorBanner(message: message)
                            TERetryButton { await model.loadCorners(entitled: entitled) }
                        }
                    }
                case .loading, .locked:
                    TECard {
                        HStack {
                            Text("Corners")
                                .teStyle(.h3)
                                .foregroundStyle(Color(.textStrong))
                            Spacer()
                            ProgressView()
                        }
                    }
                }
            }
        }
        // Keyed on the tier, so buying Pro from the offer above loads the card
        // it was standing in for.
        .task(id: entitled) { await model.loadCorners(entitled: entitled) }
    }

    // MARK: - Chart

    private func chartCard(_ model: TrackModel, _ track: Track) -> some View {
        @Bindable var model = model
        let points = model.chartPoints
        return TECard {
            VStack(alignment: .leading, spacing: 12) {
                if points.count < 2 {
                    // One point is a dot, not a trend: the card stays, saying
                    // when the chart begins, and so does the Dry only toggle
                    // below — which may be what took the points away.
                    TEEmpty(title: nil, "The chart starts once two events here have a lap time.", compact: true)
                        .accessibilityIdentifier("trackChartWaits")
                } else {
                    HStack {
                        Text("Best lap per event — down is faster")
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textFaint))
                        Spacer()
                    }
                    ProgressChart(
                        points: points,
                        goalMs: track.goalMs,
                        band: model.conditionsBand,
                        xLabel: { EventDates.fmtDate(EventDates.isoString(from: Date(timeIntervalSince1970: $0))) },
                        unit: "events"
                    )
                    // The wash's key: pale is the coolest event in view, deep the
                    // hottest. Absent when the band is, which is most young logbooks.
                    if let band = model.conditionsBand {
                        ConditionsKey(band: band)
                    }
                }
                // Only offered once something here was logged as damp/wet/mixed:
                // "Dry only" keeps a rain weekend from reading as regression, and it
                // hides events *known* not to be dry — unlabelled history stays.
                if model.hasWetData {
                    Toggle("Dry only", isOn: $model.dryOnly)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textBody))
                        .tint(Color(.accent))
                }
            }
        }
    }

    // MARK: - Goal

    private func goalCard(_ model: TrackModel, _ track: Track) -> some View {
        @Bindable var model = model
        return TECard {
            VStack(alignment: .leading, spacing: 10) {
                TEField(label: "Goal lap", hint: "The time you're chasing here — drawn on the chart above") {
                    HStack(spacing: 8) {
                        TextField("e.g. 1:59.0", text: $model.goalText)
                            .teInput()
                            .keyboardType(.numbersAndPunctuation)
                            .autocorrectionDisabled()
                        Button("Save") { Task { await model.saveGoal() } }
                            .teStyle(.bodyStrong)
                            .foregroundStyle(Color(.accentInk))
                        if track.goalMs != nil {
                            Button("Clear") { Task { await model.clearGoal() } }
                                .teStyle(.bodyStrong)
                                .foregroundStyle(Color(.textMuted))
                        }
                    }
                }
                if let status = model.goalStatus {
                    Text(status.text)
                        .teStyle(.sm)
                        .foregroundStyle(status.met ? Color(.positive) : Color(.textMuted))
                }
            }
        }
    }
}

/// The track page's **Corners** card (NS-59): every corner here across every
/// event with telemetry in one car — the headline pair, a row per corner, and
/// under an opened row its visits, the corner on the map and *Compare these
/// laps*.
///
/// The server computed every figure (`GET /api/tracks/:id/corners`); the Kit's
/// `CornerTrendCard` chooses and words them, pinned to the `track-corners`
/// golden; this lays them out. Two lines a row rather than the web's five
/// columns, so a phone shows the same numbers without a sideways scroll.
///
/// **Collapsed by default**, as the web's `<details>` is and as the setup
/// notebook is on the event page: a dozen rows of figures would otherwise sit
/// between the chart and the events on every visit. Closed, it is its title
/// and one line saying what is inside. Whether it is open is the model's to
/// hold, so picking a car or coming back from the compare finds it as it was
/// left, and a fresh visit to the page finds it closed.
private struct CornersCard: View {
    let trends: CornerTrends
    let units: UnitSystem
    let expanded: Bool
    let onToggle: () -> Void
    /// The opened row's corner number.
    let selected: Int?
    let onSelect: (Int) -> Void
    let onPickCar: (CornerTrends.VehicleChoice) -> Void
    let onCompare: (CornerTrendCard.ComparePick) -> Void

    private var current: CornerTrends.TrendVehicle? {
        trends.vehicles.first { $0.vehicleId == trends.vehicleId }
    }

    var body: some View {
        TECard {
            VStack(alignment: .leading, spacing: 12) {
                toggle
                if expanded {
                    carPicker
                    if trends.corners.isEmpty {
                        // Under two usable events for this car. The picker above
                        // stays: another car may have a trend.
                        TEEmpty(title: nil, CornerTrendCard.emptyText(trends), compact: true)
                            .accessibilityIdentifier("cornersEmpty")
                    } else {
                        table
                    }
                }
            }
        }
    }

    /// What the closed card says is inside, the web's summary line:
    /// "GR86 · 12 corners · 5 events", or that there is no trend yet.
    private var summary: String {
        let inside = trends.corners.isEmpty
            ? "no trend yet"
            : "\(fmtCount(trends.corners.count, "corner")) · \(fmtCount(trends.events.count, "event"))"
        return [current.map(CornerTrendCard.carName), inside].compactMap(\.self).joined(separator: " · ")
    }

    /// The row the card collapses to — the setup notebook's toggle, under this
    /// card's own title. `.plain`, because the card is one `List` row and a
    /// default-styled button there would take the whole row as its hit area.
    private var toggle: some View {
        Button(action: onToggle) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("Corners")
                        .teStyle(.h3)
                        .foregroundStyle(Color(.textStrong))
                    Spacer(minLength: 8)
                    Text(expanded ? "Hide" : "Show")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.accentInk))
                    Image(systemName: "chevron.down")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Color(.accentInk))
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                Text(summary)
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Corners")
        .accessibilityValue("\(summary), \(expanded ? "shown" : "hidden")")
        .accessibilityHint(expanded ? "Hides the corners." : "Shows the corners.")
        .accessibilityIdentifier("cornersToggle")
    }

    /// The car, with more than one to pick from. Outside the table's single
    /// accessibility element, so the picker stays an ordinary control.
    @ViewBuilder private var carPicker: some View {
        if trends.vehicles.count > 1 {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Car")
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                Menu {
                    ForEach(trends.vehicles, id: \.self) { vehicle in
                        Button("\(CornerTrendCard.carName(vehicle)) · \(fmtCount(vehicle.events, "event"))") {
                            onPickCar(.init(vehicle))
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(current.map(CornerTrendCard.carName) ?? "Car")
                        Image(systemName: "chevron.down")
                    }
                    .teStyle(.sm)
                    .foregroundStyle(Color(.accentInk))
                }
                .accessibilityLabel("Car: \(current.map(CornerTrendCard.carName) ?? "none")")
                .accessibilityIdentifier("cornersCar")
                Spacer(minLength: 0)
            }
        }
    }

    private var table: some View {
        let rows = CornerTrendCard.rows(trends, units)
        let headline = CornerTrendCard.headline(trends)
        let opened = trends.corners.first { $0.n == selected }
        return VStack(alignment: .leading, spacing: 12) {
            if headline.gained != nil || headline.left != nil {
                VStack(alignment: .leading, spacing: 4) {
                    if let gained = headline.gained {
                        headlineLine("Most gained", gained, color: Color(.positive))
                    }
                    if let left = headline.left {
                        headlineLine("Most left", left, color: Color(.textStrong))
                    }
                }
            }
            VStack(alignment: .leading, spacing: 0) {
                ForEach(rows) { row in
                    Divider()
                    Button { onSelect(row.n) } label: { rowLabel(row) }
                        .buttonStyle(.plain)
                    if let opened, opened.n == row.n {
                        openedRow(opened)
                    }
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(CornerTrendCard.footer(trends))
                Text(CornerTrendCard.NUMBERING_NOTE)
            }
            .teStyle(.xs)
            .foregroundStyle(Color(.textFaint))
        }
        // One element (the NS-34 rule): the rows are dozens of bare numbers to
        // swipe through otherwise. Each row, and the opened row's compare, is a
        // named action calling what its tap calls.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Corner trends")
        .accessibilityValue(spoken(opened))
        .accessibilityIdentifier("cornersCard")
        .accessibilityActions {
            ForEach(rows) { row in
                Button(row.n == selected ? "Close \(row.label)" : "Show \(row.label)'s visits") {
                    onSelect(row.n)
                }
            }
            if let opened, let pick = CornerTrendCard.comparePick(opened, trends) {
                Button("Compare these laps for \(CornerTrendCard.cornerLabel(opened.n))") { onCompare(pick) }
            }
        }
    }

    private func headlineLine(_ label: String, _ text: String, color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(label)
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
            Text(text)
                .teStyle(.bodyStrong)
                .foregroundStyle(color)
        }
    }

    private func rowLabel(_ row: CornerTrendCard.Row) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .center, spacing: 8) {
                Text(row.label)
                    .teStyle(.bodyStrong)
                    .foregroundStyle(Color(.textStrong))
                Spacer(minLength: 8)
                // Slower plotted higher, the best visit dotted: the progress
                // chart's rule, over this corner's dry visits.
                LapSparkline(laps: row.trend)
                    .frame(width: 56, height: 20)
                Text(row.verdict)
                    .teStyle(.sm)
                    .monospacedDigit()
                    .foregroundStyle(row.isBest ? Color(.positive) : Color(.textBody))
                    .frame(minWidth: 64, alignment: .trailing)
                Image(systemName: row.n == selected ? "chevron.up" : "chevron.down")
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textFaint))
            }
            Text("\(row.speed) · \(row.time)")
                .teStyle(.xs)
                .monospacedDigit()
                .foregroundStyle(Color(.textMuted))
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// Under an opened row: every event's visit, the corner on the racing line
    /// when the reference lap's session stored one, and the compare.
    private func openedRow(_ corner: CornerTrends.Corner) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 6) {
                ForEach(CornerTrendCard.visits(corner, trends, units)) { visit in
                    GridRow {
                        Text([visit.date, visit.conditions].compactMap(\.self).joined(separator: " · "))
                            .foregroundStyle(Color(.textMuted))
                        Text(visit.speed)
                            .monospacedDigit()
                            .foregroundStyle(Color(.textBody))
                            .gridColumnAlignment(.trailing)
                        Text(visit.isBest ? "\(visit.time) · best" : visit.time)
                            .monospacedDigit()
                            .foregroundStyle(visit.isBest ? Color(.positive) : Color(.textBody))
                            .gridColumnAlignment(.trailing)
                    }
                }
            }
            .teStyle(.xs)
            if let line = trends.line {
                CornerMap(line: line, corner: corner)
            }
            if let pick = CornerTrendCard.comparePick(corner, trends) {
                Button("Compare these laps") { onCompare(pick) }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
                    .accessibilityIdentifier("cornersCompare")
            }
        }
        .padding(.bottom, 12)
    }

    /// The whole table read out, and the opened row's visits after it.
    private func spoken(_ opened: CornerTrends.Corner?) -> String {
        var text = CornerTrendCard.spoken(trends, units) + ". " + CornerTrendCard.NUMBERING_NOTE
        if let opened {
            let visits = CornerTrendCard.visits(opened, trends, units).map { visit in
                [visit.date, visit.conditions, visit.speed, visit.isBest ? "\(visit.time), best" : visit.time]
                    .compactMap(\.self)
                    .joined(separator: ", ")
            }
            text += " \(CornerTrendCard.cornerLabel(opened.n)) by event: "
                + visits.joined(separator: ". ").replacingOccurrences(of: "—", with: "no figure")
        }
        return text
    }
}

/// The reference lap's racing line with one corner's stretch of it marked
/// (NS-59). Its own small canvas rather than `TrackMapView`: that one paints a
/// trace by speed, and this line carries none — only where the road goes and
/// how far along the lap each point is.
private struct CornerMap: View {
    let line: CornerTrends.Line
    let corner: CornerTrends.Corner

    var body: some View {
        Canvas { context, size in
            let points = line.points.filter { $0.count >= 2 }
            guard points.count >= 2, let map = TraceMap(
                trace: points.map { Geo.Projected(t: 0, x: $0[0], y: $0[1]) },
                width: size.width, height: size.height, padding: 12
            ) else { return }
            func path(_ metres: [[Double]]) -> Path {
                var out = Path()
                out.addLines(metres.map { point in
                    let view = map.viewPoint(x: point[0], y: point[1])
                    return CGPoint(x: view.x, y: view.y)
                })
                return out
            }
            context.stroke(
                path(points), with: .color(Color(.chartDim)),
                style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)
            )
            let mark = CornerTrendCard.cornerLine(line, startM: corner.startM, endM: corner.endM)
            if mark.count >= 2 {
                context.stroke(
                    path(mark), with: .color(Color(.accent)),
                    style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round)
                )
            }
        }
        .frame(height: 150)
        // Drawn, not read: the card's spoken value already names the corner.
        .accessibilityHidden(true)
    }
}

/// A track page's data, its goal, and its notes.
@MainActor
@Observable
final class TrackModel {
    private let api: APIClient
    let trackId: Int

    private(set) var state: LoadState = .loading
    private(set) var track: Track?
    private(set) var allEvents: [Event] = []
    var writeError: String?

    /// Hides events *known* to be damp/wet/mixed. Unlabelled history stays, because
    /// "no conditions recorded" is not the same as "not dry".
    var dryOnly = false

    var goalText = ""
    var notes = ""
    private var savedNotes = ""
    private(set) var isSavingNotes = false
    private(set) var notesSaved = false

    /// A coach's view of a student's track (NS-38), which words a missing
    /// track as the student's logbook rather than "your".
    let readOnly: Bool

    /// The Corners card (NS-59). Its own state rather than part of `state`: a
    /// Pro read that fails, or is refused, must not take the page with it.
    enum CornersState: Equatable {
        case loading
        /// A free account, or a 402: the offer stands in the card's place.
        case locked
        case ready(CornerTrends)
        case failed(String)
    }

    private(set) var corners: CornersState = .loading
    /// Which car's trend is asked for; `.latest` until the driver picks one.
    private(set) var cornersCar: CornerTrends.VehicleChoice = .latest
    /// The opened row's corner number, which is also the one marked on the map.
    var selectedCorner: Int?
    /// Whether the Corners card is open. Closed on every fresh visit to the
    /// page; kept while the page lives, so picking a car does not shut it.
    var cornersExpanded = false

    init(api: APIClient, trackId: Int, readOnly: Bool = false) {
        self.api = api
        self.trackId = trackId
        self.readOnly = readOnly
    }

    func load() async {
        do {
            async let tracks = api.tracks()
            async let events = api.events(trackId: trackId)
            let loaded = try await (tracks: tracks, events: events)
            guard let found = loaded.tracks.first(where: { $0.id == trackId }) else {
                state = .failed(
                    readOnly ? "That track isn't in this logbook any more." : "That track isn't in your logbook any more.",
                    retryable: false
                )
                return
            }
            track = found
            allEvents = loaded.events
            goalText = found.goalMs.map { LapTime.fmtMs($0) } ?? ""
            savedNotes = found.notes ?? ""
            notes = savedNotes
            state = .ready
            // The share link is the owner's: a coach's client has no `/me` for
            // the student to ask (NS-38).
            if api.scopePrefix == nil {
                shareSlug = (try? await api.me())?.user.shareSlug
            }
        } catch let error as APIError {
            state = .failed(error.message)
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    /// The corner trends for the chosen car. Never asked for a coach (the
    /// route is not on the coach mount) nor for a free account, whose answer
    /// is known to be a 402. Reads through the offline cache like the page's
    /// other reads, so the card a driver opened in the paddock is still there
    /// with no signal.
    func loadCorners(entitled: Bool) async {
        guard !readOnly else { return }
        guard entitled else {
            corners = .locked
            return
        }
        // A reload keeps the card on screen rather than flashing a spinner.
        if case .ready = corners {} else { corners = .loading }
        do {
            let trends = try await api.cornerTrends(trackId: trackId, vehicleId: cornersCar)
            if let selectedCorner, !trends.corners.contains(where: { $0.n == selectedCorner }) {
                self.selectedCorner = nil
            }
            corners = .ready(trends)
        } catch let error as APIError where error.isProRequired {
            corners = .locked
        } catch let error as APIError {
            corners = .failed(error.message)
        } catch {
            corners = .failed(error.localizedDescription)
        }
    }

    /// Another car's trend. Its corner numbers are its own, so the opened row closes.
    func pickCornersCar(_ choice: CornerTrends.VehicleChoice) async {
        cornersCar = choice
        selectedCorner = nil
        await loadCorners(entitled: true)
    }

    /// Newest first, as the server returns them.
    var events: [Event] {
        dryOnly ? allEvents.filter { $0.conditions == nil || $0.conditions == .dry } : allEvents
    }

    var hasWetData: Bool {
        allEvents.contains { $0.conditions != nil && $0.conditions != .dry }
    }

    /// Whether the two-lap compare is worth offering: any event here has laps.
    /// Channel data can't be known from the list — the compare screen's empty
    /// state covers a track whose laps carry none, same as the web.
    var hasComparableLaps: Bool {
        allEvents.contains { $0.lapCount > 0 }
    }

    var personalBest: Int? {
        events.compactMap(\.bestMs).min()
    }

    /// Chronological, and only events that set a time the chart can place — the
    /// server does the same for `Track.series`. The band's cells are built from
    /// this same list so the two line up one for one; deriving them separately
    /// is how an unparseable date shifts every event's shading by one.
    var plottedEvents: [Event] {
        events
            .filter { $0.bestMs != nil && EventDates.date(fromISO: $0.startDate) != nil }
            .sorted { $0.startDate < $1.startDate }
    }

    var chartPoints: [ProgressChart.Point] {
        plottedEvents.compactMap { event in
            guard let best = event.bestMs, let date = EventDates.date(fromISO: event.startDate) else {
                return nil
            }
            // Time-proportional x, like the web chart: a two-year gap should look
            // like a gap, not like the next event along.
            return .init(
                x: date.timeIntervalSince1970,
                label: EventDates.fmtDate(event.startDate),
                ms: best
            )
        }
    }

    /// The ambient wash behind the chart (#191) — nil when too few events here
    /// carry a temperature, or when they were all run in much the same air.
    var conditionsBand: SessionConditions.Band? {
        SessionConditions.conditionsBand(plottedEvents)
    }

    /// The track's elevation change, from every event at it — the dry-only
    /// filter has nothing to do with the hill.
    func elevationLine(_ units: UnitSystem) -> String {
        SessionConditions.elevationText(SessionConditions.trackElevationM(allEvents), SessionConditions.Units(units))
    }

    /// How the personal best stands against the goal, in the web app's words.
    var goalStatus: (text: String, met: Bool)? {
        guard let goal = track?.goalMs else { return nil }
        guard let pb = personalBest else { return ("Not yet beaten", false) }
        if pb <= goal {
            return ("Goal beaten by \(LapTime.fmtDelta(goal - pb).replacingOccurrences(of: "+", with: "")) ✓", true)
        }
        return ("\(LapTime.fmtDelta(pb - goal)) to goal", false)
    }

    var notesChanged: Bool { notes != savedNotes }

    // MARK: - Writes

    func saveGoal() async {
        let raw = goalText.trimmingCharacters(in: .whitespaces)
        if raw.isEmpty {
            await clearGoal()
            return
        }
        guard let ms = LapTime.parseTime(raw), ms > 0 else {
            writeError = "Couldn't parse \"\(raw)\" — use 1:59.0"
            return
        }
        var patch = TrackPatch()
        patch.goalMs = .set(ms)
        await write(patch)
    }

    func clearGoal() async {
        goalText = ""
        var patch = TrackPatch()
        patch.goalMs = .set(nil)
        await write(patch)
    }

    func saveNotes() async {
        isSavingNotes = true
        notesSaved = false
        var patch = TrackPatch()
        patch.notes = .set(notes.isEmpty ? nil : notes)
        await write(patch)
        isSavingNotes = false
        notesSaved = writeError == nil
    }

    private func write(_ patch: TrackPatch) async {
        writeError = nil
        do {
            try await api.updateTrack(id: trackId, patch)
            await load()
        } catch let error as APIError {
            writeError = error.message
        } catch {
            writeError = error.localizedDescription
        }
    }

    /// The public link to this track on your share page, when you have one. nil
    /// otherwise — there is nothing to share until a slug exists, and offering a
    /// share button that produces a 404 is worse than offering none.
    func shareURL(serverURL: URL) -> URL? {
        guard let slug = shareSlug else { return nil }
        return URL(string: "\(serverURL.absoluteString)/share/\(slug)#/track/\(trackId)")
    }

    /// The share slug from `/me`. Read separately from the page's own load, because a
    /// missing slug must not cost you the track page.
    private(set) var shareSlug: String?
}
