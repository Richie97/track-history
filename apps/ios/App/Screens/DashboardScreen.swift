import SwiftUI
import TrackEvolutionKit

/// The logbook's front page: what's next, what you've done, and how fast you were.
///
/// `viewDashboard` in `public/app.js` is the reference for behavior and copy. One
/// deliberate difference: pull-to-refresh is `.refreshable`, not
/// `public/js/pull-refresh.js`'s hand-built approximation of it.
///
/// The garage has its own tab (NS-37). What is left of it here is one line under
/// the next-event hero when that event's car has something due — and the Garage
/// tab's badge, which this screen feeds because it is the one on screen at
/// launch. `GET /api/garage` is fetched independently of the rest and its failure
/// is swallowed: it is Pro, and a free or offline first launch still gets the
/// whole logbook rather than an error page about a feature they may not use.
struct DashboardScreen: View {
    @Environment(AuthController.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(RecordingController.self) private var recorder
    @Environment(\.layout) private var layout

    @State private var model: DashboardModel?
    @State private var showingDiscardConfirmation = false
    /// Bumped when the Wrapped banner is dismissed, so the body re-reads the
    /// per-season flag it keeps in `UserDefaults`.
    @State private var wrappedDismissals = 0

    var body: some View {
        TELoadable(state: model?.state ?? .loading, retry: { await model?.load() }) {
            if let model {
                content(model)
            }
        }
        // The title stays for what reads it — the back button on every pushed
        // screen and VoiceOver's name for the bar — while what the bar *draws*
        // is the brand below.
        .navigationTitle("Track Evolution")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            // The web topbar's `.brand` (`appLogoHtml()` + "Track Evolution" in
            // `shell()`) and Android's `DashboardTopBar`: the mark at the web
            // header's 26px beside the wordmark at its 17px semibold, which is
            // also the size of an inline navigation title. A large title has no
            // room for a mark — the bar owns its layout — so the dashboard joins
            // every other screen at inline, and the brand becomes the bar's
            // principal item. Only the dashboard draws it: inner screens lead
            // with their own title and a back affordance.
            //
            // **Leading, not centred**, which is what the other two clients do:
            // the web's `.brand` opens the topbar and Android's `DashboardTopBar`
            // opens its row. It stays the *principal* item and is stretched to the
            // leading edge rather than moving to `.topBarLeading`, because the
            // principal slot is also what suppresses the centred title — take the
            // brand out of it and the bar draws "Track Evolution" in the middle
            // with the wordmark beside it, saying the name twice.
            // The principal slot is emptied rather than left unset. It is what
            // suppresses the centred title, and the title itself cannot go — it
            // is the label every pushed screen's back button carries — so
            // dropping the item would draw "Track Evolution" in the middle of the
            // bar with the wordmark beside it, saying the name twice.
            ToolbarItem(placement: .principal) {
                Color.clear.frame(width: 0, height: 0).accessibilityHidden(true)
            }
            ToolbarItem(placement: .topBarLeading) {
                HStack(spacing: 9) {
                    BrandMark(size: 26)
                    Text("Track Evolution")
                        .teStyle(.h2)
                        .foregroundStyle(Color(.textStrong))
                        .fixedSize()
                }
                // On iOS 26 the bar wraps this item in a Liquid Glass capsule sized
                // to its content, and the disc landed flush against the capsule's
                // curve on both sides. Padding here goes *inside* the glass — the
                // capsule grows with it — so this is the breathing room, not a
                // shift of the item along the bar. 2pt still read as cramped, the
                // wordmark's last letter close against the curve; 8 gives both
                // ends the same air as the gap between the disc and the word.
                .padding(.horizontal, 8)
                // Hidden rather than combined into a header: the bar is *already*
                // named "Track Evolution" by `navigationTitle`, so an element
                // repeating it is a second announcement of the same thing — and
                // `.isHeader` would put that repeat in VoiceOver's heading rotor.
                // Measured on a simulator: the bar exposed the name three times
                // with the combined header, twice without it, and once before the
                // brand existed at all. Two is the floor while the wordmark is
                // drawn, since the title itself cannot go — it is the label every
                // pushed screen's back button carries.
                .accessibilityHidden(true)
            }
            // The one way to add anything: an event, laps from a file, or a
            // recording. The web's top-bar + and Android's are the same menu.
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        openFromList(.eventForm(.new(presetTrack: nil)))
                    } label: {
                        Label("Add event", systemImage: "calendar.badge.plus")
                    }
                    .accessibilityIdentifier("addMenuEvent")
                    // Import with no event picked (NS-57): the review places
                    // each file by where it was driven.
                    Button {
                        openFromList(.importVideo(eventId: nil, incoming: nil))
                    } label: {
                        Label("Import laps", systemImage: "square.and.arrow.down")
                    }
                    .accessibilityIdentifier("dashboardImport")
                    // Only when the recorder is idle — a live recording has the
                    // always-visible banner and an unsaved one its card — and
                    // never on a Mac (epic #230), which has no GPS.
                    if Platform.dashboardOffersRecorder(runsOnMac: Platform.runsOnMac, recorderIdle: recorder.phase == .idle) {
                        Button {
                            openFromList(.record(eventId: model?.todaysEvent?.id))
                        } label: {
                            Label("Record laps", systemImage: "record.circle")
                        }
                        .accessibilityIdentifier("dashboardRecord")
                        .accessibilityLabel(Self.recordLabel(model?.todaysEvent))
                    }
                } label: {
                    Image(systemName: "plus")
                }
                .accessibilityLabel("Add")
                .accessibilityIdentifier("addMenu")
            }
            ToolbarItem(placement: .topBarTrailing) {
                // The web app's account dropdown, which carries Settings, the theme
                // toggle and sign-out. All three live on the settings screen here —
                // a popover menu duplicating them would be two places to change.
                Button {
                    openFromList(.settings)
                } label: {
                    Image(systemName: "person.crop.circle")
                }
                .accessibilityLabel("Account")
            }
        }
        .task {
            if model == nil {
                let model = DashboardModel(api: auth.api)
                self.model = model
                await model.load()
                router.garageAlertCount = Garage.garageAlerts(model.garage).count
                auth.setCommentsUnread(model.commentsUnread)
                // Beside the garage, and like it allowed to fail.
                await auth.inbox.refresh()
                // Only once the dashboard is on screen: this is a background warm-up
                // for the paddock, and it must never delay first paint.
                await model.warmCache()
            }
        }
    }

    @ViewBuilder
    private func content(_ model: DashboardModel) -> some View {
        if model.events.isEmpty {
            // First run (#344): no tiles reading 0 / 0 / 0 and no empty Tracks
            // heading — one card saying where a logbook starts. The recording
            // banner stays above it, since a first-day recording is exactly the
            // unsaved one it exists to keep in view.
            TEPage {
                recordingBanner
                welcomeCard(model)
            }
            .refreshable { await model.load() }
        } else {
            logbook(model)
        }
    }

    /// The web's `.panel.welcome`, plus the recorder the web doesn't have.
    private func welcomeCard(_ model: DashboardModel) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 10) {
                BrandMark(size: 36)
                    .accessibilityHidden(true)
                Text("Welcome to Track Evolution")
                    .teStyle(.h2)
                    .foregroundStyle(Color(.textStrong))
                    .accessibilityAddTraits(.isHeader)
                Text(Self.welcomeText)
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                    .fixedSize(horizontal: false, vertical: true)
                // Side by side where they all fit on one line each, else stacked at
                // full width: in the iPad sidebar the row is a phone's width and
                // "Add your first event" would otherwise wrap onto two lines. An
                // `HStack` can't be the first candidate — its ideal width is the
                // two labels' sum, and it then splits the row evenly, so a row
                // that "fits" still wraps the longer label in its half.
                ViewThatFits(in: .horizontal) {
                    EqualWidthRow(spacing: TESpacing.gridGap) { welcomeButtons }
                    VStack(spacing: 10) { welcomeButtons }
                }
                .padding(.top, 4)
                // Where the recorder has the third button, a file from a camera
                // or a lap timer is a line; it is in the + menu too.
                if offersRecorder {
                    welcomeLine("Import laps from a file", .importVideo(eventId: nil, incoming: nil), "welcomeImport")
                }
                // The import is on the web (NS-64), so this says where.
                welcomeLine("Have past track days in a spreadsheet?", .spreadsheetHelp, "welcomeSpreadsheet")
                // For a driver who has never been on track — the guide on
                // the docs site, as the web's and Android's cards link it, read
                // in the app's own web view rather than Safari.
                welcomeLine("New to track days? Start here", .trackDaysGuide, "welcomeTrackDaysGuide")
            }
        }
        .accessibilityIdentifier("welcomeCard")
    }

    private func welcomeLine(_ text: String, _ route: Route, _ identifier: String) -> some View {
        Button {
            openFromList(route)
        } label: {
            HStack(spacing: 4) {
                Text(text)
                    .multilineTextAlignment(.leading)
                Image(systemName: "chevron.right")
                    .accessibilityHidden(true)
            }
            .teStyle(.sm)
            .foregroundStyle(Color(.accentInk))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier)
    }

    private var offersRecorder: Bool {
        Platform.dashboardOffersRecorder(runsOnMac: Platform.runsOnMac, recorderIdle: recorder.phase == .idle)
    }

    /// Three at most (NS-64): add, record — or, with no recorder to offer,
    /// import — and look around.
    @ViewBuilder
    private var welcomeButtons: some View {
        Button("Add your first event") { openFromList(.eventForm(.new(presetTrack: nil))) }
            .buttonStyle(TEButtonStyle(kind: .accent))
            .accessibilityIdentifier("welcomeAddEvent")
        if offersRecorder {
            Button("Record laps") { openFromList(.record(eventId: nil)) }
                .buttonStyle(TEButtonStyle(kind: .quiet))
                .accessibilityIdentifier("welcomeRecord")
                .accessibilityLabel(Self.recordLabel(nil))
        } else {
            // Start a logbook from files, no event typed first (NS-57).
            Button("Import laps") { openFromList(.importVideo(eventId: nil, incoming: nil)) }
                .buttonStyle(TEButtonStyle(kind: .quiet))
                .accessibilityIdentifier("welcomeImport")
        }
        Button("See a sample logbook") { openFromList(.sample(page: .home)) }
            .buttonStyle(TEButtonStyle(kind: .quiet))
            .accessibilityIdentifier("welcomeSample")
    }

    /// The web's and Android's words.
    static let welcomeText = "Add a track day, past or coming up. The track and the date are enough to start."

    private func logbook(_ model: DashboardModel) -> some View {
        TEPage {
            recordingBanner

            if let year = model.wrappedYear, !Self.wrappedDismissed(year, tick: wrappedDismissals) {
                wrappedBanner(year)
            }

            if let feed = auth.inbox.feed, auth.inbox.unread > 0 {
                UnreadCommentsCard(feed: feed) { openFromList($0) }
            }

            if let hero = model.heroEvent {
                heroCard(hero)
                heroGarageLine(model, hero)
            }

            TEStatRow(tiles: [
                TEStatTile(label: "Events", value: "\(model.totals?.events ?? model.events.count)"),
                TEStatTile(label: "Track days", value: "\(model.totals?.trackDays ?? 0)"),
                TEStatTile(label: "Tracks", value: "\(model.tracksWithData.count)")
            ])

            if !model.alsoUpcoming.isEmpty {
                TESectionHeader("Also upcoming")
                ForEach(model.alsoUpcoming) { event in
                    TENavCard(route: .event(event.id), identifier: "upcomingCard", listPane: true) {
                        Text(event.trackName)
                            .teStyle(.h3)
                            .foregroundStyle(Color(.textStrong))
                        if let countdown = EventDates.fmtCountdown(event.startDate) {
                            Text(countdown)
                                .teStyle(.sm)
                                .foregroundStyle(Color(.accentInk))
                        }
                        TEMeta([EventDates.fmtDate(event.startDate), event.club, checklistProgress(event)])
                    }
                }
            }

            TESectionHeader("Tracks")
            if model.tracksWithData.isEmpty {
                // Only upcoming events so far: a track joins the list once an
                // event at it has started.
                TEEmpty("Your tracks show up here once an event at one has started.")
            } else {
                // One card per row on a phone, filling the width above it — the
                // web's `.cards` grid (NS-34).
                TECardGrid(items: model.tracksWithData) { track in
                    TrackCard(track: track)
                }
            }
        }
        .refreshable {
            await model.load()
            router.garageAlertCount = Garage.garageAlerts(model.garage).count
            auth.setCommentsUnread(model.commentsUnread)
            await auth.inbox.refresh()
        }
    }

    /// Open a route from the list pane.
    ///
    /// A route that `ownsTheWindow` is presented over everything at expanded width,
    /// and everything else replaces the detail — the rule lives on the router
    /// (`AppRouter.coversTheWindow`), shared with the event page's doors. At
    /// compact and medium both branches collapse to what this screen has always
    /// done, because the dashboard is the stack's root there.
    private func openFromList(_ route: Route) {
        router.open(route, at: layout.layoutClass)
    }

    /// Where the laps are going to land, said out loud. The button can't carry a
    /// subtitle without pushing the fold down on every day that isn't a track day,
    /// but a screen reader can have the whole sentence for free.
    private static func recordLabel(_ event: Event?) -> String {
        guard let event else { return "Record laps. No event today — the recording is saved to one afterwards." }
        return "Record laps at \(event.trackName)"
    }

    // MARK: - Season Wrapped (NS-36)

    /// The November reveal — the web's `wrappedHeroHtml`. Opens the story over the
    /// whole window at every width, not only at expanded like `openFromList`: a
    /// story is full-screen on a phone too, and a cover is the one presentation
    /// that looks the same everywhere.
    private func wrappedBanner(_ year: Int) -> some View {
        HStack(spacing: 12) {
            Button {
                router.presentFullWindow(.wrapped(year: year))
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("SEASON WRAPPED")
                        .teStyle(.eyebrow)
                        .opacity(0.75)
                    Text("Your \(String(year)) Wrapped is ready →")
                        .font(.system(size: 18, weight: .semibold))
                        .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("dashboardWrapped")
            Button {
                UserDefaults.standard.set(true, forKey: Self.wrappedDismissKey(year))
                wrappedDismissals += 1
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 14, weight: .semibold))
                    .frame(width: 32, height: 32)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Hide the \(String(year)) Wrapped reminder")
        }
        .foregroundStyle(Color(.accentContrast))
        .padding(.horizontal, 20)
        .padding(.vertical, 16)
        .background(Color(.accent), in: .rect(cornerRadius: TERadius.lg))
    }

    /// Dismissed for the season, on this device — a per-viewer convenience, the
    /// web's localStorage flag. `tick` only makes the read depend on the counter.
    private static func wrappedDismissed(_ year: Int, tick _: Int) -> Bool {
        UserDefaults.standard.bool(forKey: wrappedDismissKey(year))
    }

    private static func wrappedDismissKey(_ year: Int) -> String { "wrapped-dismissed-\(year)" }

    // MARK: - The next event

    /// The nearest upcoming event, with its countdown and prep progress — the web
    /// app's `heroEventHtml`.
    private func heroCard(_ event: Event) -> some View {
        Button {
            openFromList(.event(event.id))
        } label: {
            TECard {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Next event")
                        .teStyle(.eyebrow)
                        .foregroundStyle(Color(.accentInk))
                    Text(event.trackName)
                        .teStyle(.h1)
                        .foregroundStyle(Color(.textStrong))
                    TEMeta([EventDates.fmtDate(event.startDate), event.club, event.runGroup])
                    if let countdown = EventDates.fmtCountdown(event.startDate) {
                        Text(countdown)
                            .teStyle(.hero)
                            .foregroundStyle(Color(.textStrong))
                    }
                    if let checklist = event.checklist, !checklist.isEmpty {
                        checklistRing(checklist)
                    }
                }
            }
        }
        .buttonStyle(.plain)
        // One tap target, so one accessibility element — and the label says the whole
        // thing in one breath, because "what's next, how long have I got, and is the
        // car ready" is a single question. Left as separate elements, the progress ring
        // reads as an unexplained fraction.
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("heroEvent")
        .accessibilityLabel(Self.heroLabel(event))
    }

    private static func heroLabel(_ event: Event) -> String {
        var parts = [
            "Next event: \(event.trackName)",
            EventDates.fmtCountdown(event.startDate) ?? EventDates.fmtDate(event.startDate)
        ]
        if let checklist = event.checklist, !checklist.isEmpty {
            parts.append("prep checklist \(checklist.filter(\.done).count) of \(checklist.count) done")
        }
        return parts.joined(separator: ", ")
    }

    private func checklistRing(_ items: [ChecklistItem]) -> some View {
        let done = items.filter(\.done).count
        let open = items.filter { !$0.done }
        return HStack(spacing: 12) {
            ZStack {
                Circle()
                    .stroke(Color(.surfaceRaised), lineWidth: 7)
                Circle()
                    .trim(from: 0, to: Double(done) / Double(items.count))
                    .stroke(Color(.accent), style: .init(lineWidth: 7, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text(verbatim: "\(done)/\(items.count)")
                    .teStyle(.xxs)
                    .foregroundStyle(Color(.textStrong))
            }
            .frame(width: 56, height: 56)

            VStack(alignment: .leading, spacing: 2) {
                Text("Prep checklist")
                    .teStyle(.bodyStrong)
                    .foregroundStyle(Color(.textStrong))
                Text(
                    open.isEmpty
                        ? "All done ✓"
                        : "Still open: " + open.prefix(2).map(\.text).joined(separator: ", ")
                            + (open.count > 2 ? " +\(open.count - 2) more" : "")
                )
                .teStyle(.xs)
                .foregroundStyle(Color(.textMuted))
            }
        }
        .padding(.top, 4)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Prep checklist, \(done) of \(items.count) done")
    }

    private func checklistProgress(_ event: Event) -> String? {
        guard let checklist = event.checklist, !checklist.isEmpty else { return nil }
        return "checklist \(checklist.filter(\.done).count)/\(checklist.count)"
    }

    // MARK: - The garage, in one line

    /// The next event's car, when something on it needs attention first — the
    /// web's `heroGarageHtml`. The one thing the dashboard still says about the
    /// garage now that the garage has its own tab; tapping it opens the car there.
    @ViewBuilder
    private func heroGarageLine(_ model: DashboardModel, _ event: Event) -> some View {
        if let vehicleId = event.vehicleId,
           let vehicle = model.garage.first(where: { $0.id == vehicleId }) {
            let alerts = Garage.garageAlerts([vehicle])
            if let first = alerts.first {
                let more = alerts.count - 1
                let line = "\(first.part.kind.label) \(first.status == .due ? "due" : "due soon") on the \(vehicle.name)"
                    + (more > 0 ? " · +\(more) more" : "")
                Button {
                    router.show(.vehicle(vehicle.id))
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "wrench.and.screwdriver")
                        Text(line)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.right")
                            .teStyle(.xs)
                    }
                    .teStyle(.sm)
                    .foregroundStyle(first.status.ink)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(.surfaceCard), in: .rect(cornerRadius: TERadius.md))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("heroGarage")
            }
        }
    }

    // MARK: - The recording that no event page can reach

    /// A CarPlay-started recording with no event yet, or a stopped one still unsaved.
    /// Surfaced here because otherwise nothing in the app mentions it and a session's
    /// laps quietly rot on disk. Mirrors the web dashboard's `recBanner`.
    @ViewBuilder
    private var recordingBanner: some View {
        if recorder.isRecording, recorder.recording?.eventIdValue == nil {
            banner(
                title: "● Recording track session",
                hint: "No event for today yet — create it now or after you stop; the recording attaches when you open the event.",
                action: "+ Add event",
                route: .eventForm(.new(presetTrack: nil))
            )
        } else if let stopped = stoppedRecording {
            if let eventId = stopped.eventIdValue {
                banner(
                    title: "Unsaved track recording",
                    hint: "Review it to save the laps to its event, or discard it.",
                    action: "Review & save",
                    route: .record(eventId: eventId),
                    discardable: true
                )
            } else {
                banner(
                    title: "Unsaved track recording",
                    hint: "Create its event to pick the start/finish line and save the laps, or discard it.",
                    action: "+ Add event",
                    route: .eventForm(.new(presetTrack: nil)),
                    discardable: true
                )
            }
        }
    }

    private var stoppedRecording: Recording? {
        guard case .stopped = recorder.phase else { return nil }
        return recorder.recording
    }

    /// `discardable` offers the way out alongside the way forward: an unsaved
    /// recording you've decided not to keep can be thrown away from here, without
    /// creating an event for it just to reach a discard button. Destructive, so it
    /// asks first — the trace is the only copy.
    private func banner(
        title: String,
        hint: String,
        action: String,
        route: Route,
        discardable: Bool = false
    ) -> some View {
        TECard(padding: 14) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) {
                    Image(systemName: "stopwatch")
                        .foregroundStyle(Color(.accentInk))
                    Text(title)
                        .teStyle(.bodyStrong)
                        .foregroundStyle(Color(.textStrong))
                }
                Text(hint)
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textMuted))
                HStack(spacing: TESpacing.gridGap) {
                    Button(action) { openFromList(route) }
                        .buttonStyle(TEButtonStyle(kind: .accent))
                    if discardable {
                        Button("Discard") { showingDiscardConfirmation = true }
                            .buttonStyle(TEButtonStyle(kind: .danger))
                            .accessibilityIdentifier("dashboardDiscardRecording")
                    }
                }
            }
        }
        .confirmationDialog(
            "Discard this recording?",
            isPresented: $showingDiscardConfirmation,
            titleVisibility: .visible
        ) {
            Button("Discard", role: .destructive) { recorder.discard() }
            Button("Keep", role: .cancel) {}
        } message: {
            Text("The GPS trace is deleted from this device and can't be recovered.")
        }
    }
}

/// The dashboard's data. One place that knows which lists come from where, so the
/// view is layout only.
@MainActor
@Observable
final class DashboardModel {
    private let api: APIClient

    private(set) var state: LoadState = .loading
    private(set) var totals: Totals?
    private(set) var tracks: [Track] = []
    private(set) var events: [Event] = []
    private(set) var garage: [GarageVehicle] = []
    /// `/me`'s unread count, handed to the account so Settings agrees.
    private(set) var commentsUnread: Int?

    init(api: APIClient) {
        self.api = api
    }

    /// Four requests, in parallel — all four read through the offline cache, so
    /// this works in the paddock as long as the dashboard has been seen once.
    ///
    /// The garage is the one that's allowed to fail. It is a section of this
    /// screen rather than the screen itself, and failing the whole dashboard
    /// because a user's empty garage 500'd would be the wrong trade.
    func load() async {
        async let garageList = try? api.garage()
        do {
            async let account = api.me()
            async let trackList = api.tracks()
            async let eventList = api.events()
            let loaded = try await (me: account, tracks: trackList, events: eventList)
            totals = loaded.me.totals
            commentsUnread = loaded.me.user.commentsUnread
            tracks = loaded.tracks
            events = loaded.events
            state = .ready
        } catch let error as APIError {
            state = .failed(error.message)
        } catch {
            state = .failed(error.localizedDescription)
        }
        garage = await garageList ?? []
    }

    func warmCache() async {
        await api.warmCache(for: events)
    }

    /// Tracks you've actually driven, most recent first — the web app's `withData`.
    var tracksWithData: [Track] {
        tracks
            .filter { $0.eventCount > 0 }
            .sorted { ($0.lastDate ?? "") > ($1.lastDate ?? "") }
    }

    /// Soonest first, so the hero is the next thing happening.
    var upcoming: [Event] {
        events.filter { EventDates.isUpcoming($0.startDate) }
            .sorted { $0.startDate < $1.startDate }
    }

    var heroEvent: Event? { upcoming.first }

    /// The event a recording started from the dashboard attaches to.
    ///
    /// Deliberately `RemoteRecording.pickRecordingEvent` — the *same* rule CarPlay
    /// uses — so a session started on the phone and one started from the head unit
    /// can never disagree about where the laps belong. It reads the already-loaded
    /// event list, so the button costs no request and works offline.
    ///
    /// nil means record unattached, which is a normal outcome rather than a failure:
    /// the event often doesn't exist until after the session is driven, and
    /// `recordingBanner` above offers the recording to the first event that opens it.
    var todaysEvent: Event? {
        RemoteRecording.pickRecordingEvent(events, todayIso: RemoteRecording.localTodayIso())
    }
    var alsoUpcoming: [Event] { Array(upcoming.dropFirst()) }

    /// The season the November banner promotes, when this driver drove in it —
    /// `WrappedStory.wrappedSeason` (the Kit's port of the web's reveal window)
    /// over the viewer's local day, and nil for a year with no past event.
    var wrappedYear: Int? {
        guard let year = WrappedStory.wrappedSeason(Date()) else { return nil }
        let prefix = "\(year)-"
        return events.contains { !EventDates.isUpcoming($0.startDate) && $0.startDate.hasPrefix(prefix) } ? year : nil
    }
}

/// One track's card on the dashboard: its name, its best lap and its counts.
///
/// It carried a sparkline of best lap per event too, until that came off every
/// client: a track usually holds two or three visits, and two points is a dot
/// and a dot rather than a trend. What the chart cost was the card's own
/// layout — the text column and the plot negotiating for a width neither could
/// state — and with it gone the card is a stack of three things.
struct TrackCard: View {
    let track: Track

    var body: some View {
        TENavCard(route: .track(track.id), identifier: "trackCard", listPane: true) {
            VStack(alignment: .leading, spacing: 4) {
                Text(track.name)
                    .teStyle(.h3)
                    // Two lines whether it needs them or not, so every card in the
                    // list is the same height rather than a ragged row — and two is
                    // what a name with its layout suffix ("… — Grand West") takes.
                    .lineLimit(2, reservesSpace: true)
                    .foregroundStyle(Color(.textStrong))
                // One line, shrinking to fit rather than wrapping: the monospaced
                // digits make a wrapped time worse, because each fragment looks
                // deliberate. The same rule `TEStatTile` has carried since NS-25.
                // Still earned without the chart beside it — a long name in a
                // narrow list-pane column is enough to break the time on its own.
                Text(LapTime.fmtMs(track.bestMs))
                    .teStyle(.lapTimeHero)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .foregroundStyle(Color(.textStrong))
                TEMeta([
                    fmtCount(track.eventCount, "event"),
                    fmtCount(track.trackDays, "day"),
                    EventDates.fmtDate(track.lastDate)
                ])
            }
        }
    }
}

/// Children side by side in equal columns. Its ideal width is the *widest*
/// child's times the count, so as `ViewThatFits`'s first candidate it is chosen
/// only when every child fits its column on one line.
private struct EqualWidthRow: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let gaps = spacing * CGFloat(subviews.count - 1)
        let ideal = subviews.map { $0.sizeThatFits(.unspecified) }
        let width = proposal.width ?? (ideal.map(\.width).max() ?? 0) * CGFloat(subviews.count) + gaps
        let column = (width - gaps) / CGFloat(subviews.count)
        let height = subviews.map { $0.sizeThatFits(ProposedViewSize(width: column, height: nil)).height }.max() ?? 0
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard !subviews.isEmpty else { return }
        let gaps = spacing * CGFloat(subviews.count - 1)
        let column = (bounds.width - gaps) / CGFloat(subviews.count)
        for (i, subview) in subviews.enumerated() {
            subview.place(
                at: CGPoint(x: bounds.minX + CGFloat(i) * (column + spacing), y: bounds.minY),
                anchor: .topLeading,
                proposal: ProposedViewSize(width: column, height: nil)
            )
        }
    }
}
