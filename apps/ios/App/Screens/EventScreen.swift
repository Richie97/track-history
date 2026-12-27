import SwiftUI
import TrackEvolutionKit
import UniformTypeIdentifiers

/// A track day: what the car did, session by session.
///
/// `viewEvent` in `public/app.js` is the reference for behavior and copy. Built on
/// `List` rather than a `ScrollView` specifically for swipe-to-delete on laps and
/// sessions — the web app has a Delete button per row because it has no gesture to
/// reach for, and porting that button instead of the gesture would be porting the
/// workaround.
///
/// The per-day **setup notebook** is here since NS-40 (`SetupNotebookCard`), with
/// the tire-pressure loop under it: a sheet is filled in at the car, between
/// sessions. The setup-vs-lap-times diff stays web-only
/// (`docs/specs/native/README.md`). The lap *recorder* is native, and its entry
/// point is the "Add a session" card at the bottom, alongside video import and hand
/// entry — one card, because they are three answers to one question.
struct EventScreen: View {
    let eventId: Int

    @Environment(AuthController.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(RecordingController.self) private var recorder
    @Environment(\.dismiss) private var dismiss
    @Environment(\.layout) private var layout
    @Environment(\.dynamicTypeSize) private var typeSize
    /// Optional: only the driver's own page reads it (NS-63).
    @Environment(HeartRateController.self) private var heart: HeartRateController?
    /// A student's event, read-only, when a coach opens it (NS-38): every write
    /// control below — the menus, the swipes, the checklist, the lap entry, the
    /// "Add a session" card and the drop target — hides under it.
    @Environment(\.logbookOwner) private var owner

    @State private var model: EventModel?
    /// The event's coach comments (NS-52), read beside the detail through the
    /// unscoped client — the read-only seam's one exception.
    @State private var comments: CommentsModel?
    /// The page's one form sheet: a session's label and notes, or the share
    /// sheet for the event or one session (NS-48). One `.sheet` for all of them,
    /// because two `.sheet`s on one view is the watchdog crash AGENTS.md lists —
    /// and the page's only sheet since NS-51 made the lap overlay a push.
    @State private var formSheet: FormSheet?

    private enum FormSheet: Identifiable {
        case editSession(Session)
        case share(ItemShareTarget)
        /// The AI Coach (#320), below expanded width — above it, the
        /// conversation is the side column instead.
        case aiCoach(AICoachConversation)

        var id: String {
            switch self {
            case .editSession(let session): "edit-\(session.id)"
            case .share(let target): "share-\(target.id)"
            case .aiCoach: "ai-coach"
            }
        }
    }
    /// The open AI Coach conversation (#320): the sheet's, or — at expanded
    /// width — the side column's, in place of the analysis.
    @State private var aiCoach: AICoachConversation?
    @State private var confirmingDeleteEvent = false
    /// The session whose heart rate is about to be deleted (NS-63).
    @State private var deletingHeartRate: Session?
    /// The session the analysis column is showing (NS-34 ticket 3).
    @State private var selectedChannelSessionId: Int?
    /// Whether a clip is being dragged over the page (NS-34 ticket 5).
    @State private var isDropTargeted = false
    /// Whether the "Add a session" card's hand-entry form is expanded.
    ///
    /// Collapsed by default: recording and importing are the two ways laps normally
    /// arrive, and an always-open three-field form under them made the card read as a
    /// form with two buttons above it rather than as three ways in.
    @State private var manualEntryOpened = false
    /// The setup notebook starts collapsed, as on the web; this holds it open
    /// across the pushed setup form and the reload a saved sheet causes.
    @State private var setupNotebookOpen = false

    // Typed text is held on the router rather than in `@State`, so crossing
    // 840pt — which swaps the shell and tears this view down — keeps it (epic
    // #277, ticket 1; see `AppRouter.heldFields`). Keyed by this page's route.
    private var route: Route { .event(eventId) }

    private func held(_ key: String) -> Binding<String> {
        Binding(
            get: { router.heldText(route, key) },
            set: { router.hold($0, key, route) }
        )
    }

    private static let checklistKey = "checklistItem"
    private static let sessionKeys = (label: "sessionLabel", laps: "sessionLaps", notes: "sessionNotes")
    private static func appendKey(_ sessionId: Int) -> String { "appendLaps.\(sessionId)" }

    /// Open when asked, and also whenever something is already typed in it — a
    /// page rebuilt across the breakpoint reopens the form it was filling in.
    private var showingManualEntry: Bool {
        manualEntryOpened
            || !router.heldText(route, Self.sessionKeys.label).isEmpty
            || !router.heldText(route, Self.sessionKeys.laps).isEmpty
            || !router.heldText(route, Self.sessionKeys.notes).isEmpty
    }

    var body: some View {
        TELoadable(state: model?.state ?? .loading, retry: { await model?.load() }) {
            if let model, let detail = model.detail {
                page(model, detail)
                    // The best lap's session, ready to read: a Pro user with
                    // channel data sees analysis the moment the page opens rather
                    // than an empty column asking to be filled.
                    .task(id: detail.sessions.map(\.id)) {
                        if selectedChannelSessionId == nil {
                            selectedChannelSessionId = Self.defaultChannelSession(detail.sessions)?.id
                        }
                    }
            }
        }
        .loadsHeartRate(model)
        // Drop a clip from Files onto the page to import it (NS-34 ticket 5).
        //
        // On the whole page rather than on the "Add a session" card at the bottom
        // of it: a drag is held in one hand across a screen you cannot scroll
        // with the other, so a target you have to reach is a target you drop
        // beside. The page already knows which event it is, which is the only
        // thing the drop has to say.
        .onDrop(of: [.movie, .vbo, .commaSeparatedText], isTargeted: $isDropTargeted) { providers in
            acceptDroppedClip(providers)
        }
        .overlay {
            if isDropTargeted && !owner.isReadOnly {
                RoundedRectangle(cornerRadius: TERadius.md)
                    .strokeBorder(Color(.accent), lineWidth: 2)
                    .padding(4)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .navigationTitle(model?.event?.trackName ?? "Event")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let model, model.detail != nil, !owner.isReadOnly {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button {
                            router.push(.eventForm(.edit(model.eventId)))
                        } label: {
                            Label("Edit event", systemImage: "pencil")
                        }
                        Button {
                            formSheet = .share(.event(model.eventId))
                        } label: {
                            Label("Share…", systemImage: "square.and.arrow.up")
                        }
                        .accessibilityIdentifier("shareEvent")
                        Button(role: .destructive) {
                            confirmingDeleteEvent = true
                        } label: {
                            Label("Delete event", systemImage: "trash")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                    .accessibilityLabel("Event actions")
                    .accessibilityIdentifier("eventMenu")
                }
            }
        }
        .task {
            if model == nil {
                let model = EventModel(api: auth.api.scoped(to: owner), eventId: eventId)
                self.model = model
                let comments = CommentsModel(api: auth.api, owner: owner, eventId: eventId, viewerId: auth.me?.user.id)
                self.comments = comments
                await model.load()
                await loadComments()
            }
        }
        // Back from a page pushed over this one — a day's setup sheet, the event
        // form — which wrote to this event: read it again. The first appearance
        // has no detail yet and is the `.task` above's.
        .onAppear {
            if model?.detail != nil {
                Task {
                    await model?.reload()
                    await loadComments()
                }
            }
        }
        .task(id: model?.state) {
            // An event created offline is renumbered when its create flushes; follow
            // it rather than staying parked on an id the server never had.
            if case .failed = model?.state { await model?.adoptResolvedId() }
        }
        .onChange(of: model?.isDeleted ?? false) { _, deleted in
            if deleted { dismiss() }
        }
        .confirmationDialog(
            "Delete this session's heart rate?",
            isPresented: Binding(get: { deletingHeartRate != nil }, set: { if !$0 { deletingHeartRate = nil } }),
            titleVisibility: .visible,
            presenting: deletingHeartRate
        ) { session in
            Button("Delete heart rate", role: .destructive) { deleteHeartRate(session) }
            Button("Keep", role: .cancel) {}
        } message: { _ in
            Text("Your phone won't add it again. The originals stay in Apple Health or Health Connect.")
        }
        .confirmationDialog(
            "Delete this event and all its sessions and laps?",
            isPresented: $confirmingDeleteEvent,
            titleVisibility: .visible
        ) {
            Button("Delete event", role: .destructive) {
                Task { await model?.deleteEvent() }
            }
            Button("Keep", role: .cancel) {}
        }
        .sheet(item: $formSheet, onDismiss: {
            if !isTwoColumn {
                aiCoach?.stop()
                aiCoach = nil
            }
        }) { sheet in
            switch sheet {
            case .editSession(let session):
                SessionEditSheet(session: session) { label, notes in
                    await model?.updateSession(id: session.id, label: label, notes: notes) ?? false
                }
            case .share(let target):
                ItemShareSheet(target: target)
            case .aiCoach(let conversation):
                AICoachSheet(conversation: conversation)
            }
        }
    }

    /// Read the comments and, when an unread one is shown here, mark them read.
    ///
    /// Only a session-level one: this page shows those whole, but a lap's only
    /// as a count on its row — "1 unread" there is the point of the count, and
    /// marking it read before anyone opened the lap would take it away. The
    /// server's `/seen` marks the whole event, so it waits for something here
    /// to have been read; the lap page marks its own.
    private func loadComments() async {
        guard let comments else { return }
        await comments.load()
        guard comments.comments.contains(where: { $0.lapId == nil && !$0.mine && !$0.seen }) else { return }
        await auth.noteCommentsSeen(await comments.markSeen())
    }

    // MARK: - The page

    /// One column, or the page beside its analysis (NS-34 ticket 3).
    ///
    /// The right column is a **sibling of the `List`**, never a row in it. That is
    /// the constraint `LapChannelChart` documents rather than a layout preference:
    /// a Swift Charts chart of that many marks inside a `List` row never settles.
    /// Putting the panel in the list to save a column is precisely the bug that
    /// note exists to prevent.
    @ViewBuilder
    private func page(_ model: EventModel, _ detail: EventDetail) -> some View {
        if let analysisWidth {
            HStack(spacing: 0) {
                list(model, detail)
                    // The measurement goes **inside** the frame on both columns.
                    // Outside it, `measuringPaneWidth()`'s `GeometryReader` is
                    // greedy and the fixed width stops deciding anything: the
                    // `HStack` sees two flexible children and hands each exactly
                    // half the pane, so the analysis column got a slot that had
                    // nothing to do with the width it had been given — 80pt of
                    // dead background beside it on a full window, and 90pt of it
                    // off the side of the screen with the sidebar showing.
                    .measuringPaneWidth()
                    .frame(maxWidth: .infinity)
                Divider()
                Group {
                    // The AI Coach takes the side column while it is open
                    // (#320), so the page it talks about stays in view;
                    // closing it gives the analysis back.
                    if let aiCoach {
                        AICoachPanel(
                            conversation: aiCoach,
                            onClose: { closeAICoach() },
                            onOpenSettings: {
                                closeAICoach()
                                auth.aiCoach.focusSettings = true
                                router.push(.settings)
                            }
                        )
                    } else {
                        AnalysisColumn(
                            detail: detail,
                            selectedSessionId: $selectedChannelSessionId,
                            comments: comments,
                            heart: model.heart
                        )
                    }
                }
                .measuringPaneWidth()
                .frame(width: analysisWidth)
            }
        } else {
            list(model, detail)
        }
    }

    // MARK: - The AI Coach (#320)

    /// Open the AI Coach: the side column at expanded width, a sheet below it.
    private func openAICoach(_ launch: AICoachLaunch) {
        aiCoach?.stop()
        let conversation = AICoachConversation(
            launch: launch, api: auth.api, store: auth.aiCoach, entitlement: auth.entitlement,
            onUnauthorized: { [auth] in auth.handleUnauthorized() }
        )
        aiCoach = conversation
        if !isTwoColumn { formSheet = .aiCoach(conversation) }
    }

    private func closeAICoach() {
        aiCoach?.stop()
        aiCoach = nil
    }

    /// Whether an entry point is offered: your own logbook only — never a
    /// coach's view of a student (NS-38) — and only for rows the server knows.
    private func aiCoachContext(_ entry: AICoach.Entry, _ ids: AICoach.Ids) -> AICoach.Context? {
        owner.isReadOnly ? nil : AICoach.coachContext(entry, ids)
    }

    /// *Debrief this session*: a kept reply is appended to the session's notes.
    @ViewBuilder
    private func debriefRow(_ model: EventModel, _ session: Session) -> some View {
        if !session.laps.isEmpty,
           let context = aiCoachContext(.session, .init(eventId: model.eventId, sessionId: session.id)) {
            row {
                AICoachButton(entry: .session) {
                    openAICoach(AICoachLaunch(
                        entry: .session, context: context,
                        subtitle: session.label ?? AICoach.entry(.session).title
                    ) { [auth] reply in
                        let current = model.detail?.sessions.first { $0.id == session.id }?.notes
                        let notes = AICoach.appendCoachNote(current, reply, Date())
                        try await auth.api.updateSession(id: session.id, SessionPatch(notes: .set(notes)))
                        await model.reload()
                    })
                }
            }
        }
    }

    /// *What should I work on next time?*: a kept reply goes to the event's notes.
    @ViewBuilder
    private func nextTimeRow(_ model: EventModel, _ event: Event) -> some View {
        if event.lapCount > 0,
           let context = aiCoachContext(.event, .init(eventId: model.eventId, trackId: event.trackId)) {
            row {
                AICoachButton(entry: .event) {
                    openAICoach(AICoachLaunch(
                        entry: .event, context: context, subtitle: "\(event.trackName) — next time"
                    ) { [auth] reply in
                        var patch = EventPatch()
                        patch.notes = .set(AICoach.appendCoachNote(model.event?.notes, reply, Date()))
                        try await auth.api.updateEvent(id: model.eventId, patch)
                        await model.reload()
                    })
                }
            }
        }
    }

    /// Two columns only where there is width for both to be worth having.
    private var isTwoColumn: Bool { analysisWidth != nil }

    /// How wide the analysis column gets, or nil for one column.
    ///
    /// Just under half, with a floor and a ceiling. The floor is what a track map
    /// over a stack of channel charts needs before it stops being readable; the
    /// ceiling stops the left column being squeezed on a very wide window, where
    /// the extra room is better spent on the page than on a wider chart.
    ///
    /// Measured against **this page's own column** rather than the window's
    /// class, which is `sideColumnWidth`'s whole subject: an iPad in portrait is
    /// an expanded window with a 683pt detail pane once the sidebar is showing,
    /// and two columns do not go into that. There it is one column, the trace
    /// returns to the list, and the channel panel opens as the sheet it is at
    /// every other narrow width — the layout the pane actually has room for.
    private var analysisWidth: CGFloat? {
        layout.sideColumnWidth(fraction: 0.46, minimum: 380, maximum: 620)
    }

    private func list(_ model: EventModel, _ detail: EventDetail) -> some View {
        List {
            summarySection(model, detail.event)
            if let error = model.writeError {
                row { TEErrorBanner(message: error) }
            }
            // The prep checklist is never shared with a coach (NS-38) — the
            // server sends it as null — and the rest of it is a write.
            if !owner.isReadOnly {
                checklistSection(model, detail.event)
                // The setup notebook (NS-40), above the sessions as on the web.
                // Not shared with a coach (NS-38), so a read-only page has none.
                setupSection(model, detail)
            }
            // At expanded width the trace moves to the analysis column, so the map
            // and the charts of the session you are reading are in one eyeline —
            // which is the whole point of the column.
            if !isTwoColumn {
                traceSection(detail)
            }
            paceSection(detail)
            ForEach(detail.sessions) { session in
                sessionSection(model, session)
            }
            if detail.sessions.isEmpty {
                row { TEEmpty("No sessions recorded yet.") }
            }
            if !owner.isReadOnly {
                addSessionSection(model, detail.event)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background(Color(.bgPage))
        .refreshable { await model.load() }
    }

    /// A plain content row: no separator, no inset, transparent — the design system's
    /// cards supply their own surface.
    private func row<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        content()
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 5, leading: TESpacing.pageGutter, bottom: 5, trailing: TESpacing.pageGutter))
    }

    @ViewBuilder
    private func summarySection(_ model: EventModel, _ event: Event) -> some View {
        row {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(event.trackName) — \(EventDates.fmtDate(event.startDate))")
                    .teStyle(.h1)
                    .foregroundStyle(Color(.textStrong))
                TEMeta([
                    [event.club, event.runGroup].compactMap { $0 }.joined(separator: " · "),
                    event.car,
                    conditionsText(event)
                ])
            }
        }

        if EventDates.isUpcoming(event.startDate), let countdown = EventDates.fmtCountdown(event.startDate) {
            row {
                TECard(padding: 14) {
                    // A coach can't log anything here; the sessions are the
                    // driver's to add (NS-38).
                    Group {
                        if owner.isReadOnly {
                            Text("**\(countdown)** — sessions show up here once they're logged.")
                        } else {
                            Text("**\(countdown)** — log sessions here once you're back from the track.")
                        }
                    }
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textBody))
                }
            }
        }

        row {
            VStack(alignment: .leading, spacing: 6) {
                TEStatRow(tiles: [
                    TEStatTile(label: "Best time", value: LapTime.fmtMs(event.bestMs), monospaced: true),
                    TEStatTile(label: "Days", value: fmtDays(event.days)),
                    TEStatTile(label: "Laps recorded", value: "\(event.lapCount)"),
                    TEStatTile(label: "Consistency", value: LapTime.fmtConsistency(event.consistency))
                ] + costTiles(event))
                // What the day cost (#147, NS-40), line by line. One event's own
                // total is free; the roll-ups across events are Pro. A coach's
                // view sends the items null, so it says nothing there.
                if let breakdown = SetupNotebook.costBreakdown(event) {
                    Text(breakdown)
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textMuted))
                        .accessibilityIdentifier("costBreakdown")
                }
            }
        }

        if let notes = event.notes, !notes.isEmpty {
            row {
                TECard(padding: 14) {
                    Text(notes)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textBody))
                        .accessibilityIdentifier("eventNotes")
                }
            }
        }

        nextTimeRow(model, event)
    }

    /// The *Cost* tile, when anything was entered — an uncosted day has no tile
    /// rather than "$0".
    private func costTiles(_ event: Event) -> [TEStatTile] {
        guard let total = Costs.fmtSpend(event.costCents) else { return [] }
        return [TEStatTile(label: "Cost", value: total)]
    }

    // MARK: - Setup notebook

    @ViewBuilder
    private func setupSection(_ model: EventModel, _ detail: EventDetail) -> some View {
        let pro = Entitlement.canUseSetups(auth.entitlement)
        let vehicle = model.garageVehicle
        Section {
            row {
                SetupNotebookCard(
                    event: detail.event,
                    setups: detail.setups,
                    baseline: detail.setupBaseline,
                    sessions: detail.sessions,
                    parts: vehicle?.parts ?? [],
                    targetHotPsi: vehicle?.targetHotPsi,
                    units: auth.units,
                    pro: pro,
                    expanded: $setupNotebookOpen,
                    onOpenDay: { day in
                        router.push(.setupForm(eventId: model.eventId, day: day, startFrom: nil))
                    },
                    onOpenCar: detail.event.vehicleId.map { id in { router.push(.vehicle(id)) } },
                    onRecordHots: { day, sheet in
                        Task {
                            if await model.saveSetup(day: day, sheet) { Haptics.confirm() }
                        }
                    },
                    onSetNextCold: { day, sheet in
                        router.push(.setupForm(eventId: model.eventId, day: day, startFrom: sheet))
                    }
                )
            }
            // The notebook names its part references from the garage, and the
            // loop reads the car's target hot pressure there.
            .task(id: pro) { if pro { await model.loadGarage() } }
        } header: {
            header("Setup notebook")
        }
    }

    private func conditionsText(_ event: Event) -> String? {
        Self.conditionsText(event, units: auth.units)
    }

    /// Temperature and conditions read as one phrase, like `fmtConditions`.
    /// Static so the shared-item page (NS-48) words its header the same way.
    static func conditionsText(_ event: Event, units: UnitSystem) -> String? {
        let condition = event.conditions?.label
        // Stored whole °F, shown in the account's system.
        let temp: String? = event.tempF == nil ? nil : Units.fmtTemp(event.tempF, units)
        let parts = [condition, temp].compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    // MARK: - Prep checklist

    /// Shown while the event is ahead, and afterwards only if a list exists — a past
    /// event shouldn't grow a prep panel it never had.
    @ViewBuilder
    private func checklistSection(_ model: EventModel, _ event: Event) -> some View {
        let items = event.checklist
        if EventDates.isUpcoming(event.startDate) || items != nil {
            Section {
                ForEach(Array((items ?? []).enumerated()), id: \.offset) { index, item in
                    row {
                        Button {
                            var next = items ?? []
                            next[index].done.toggle()
                            Haptics.select()
                            Task { await model.setChecklist(next) }
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: item.done ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(item.done ? Color(.accentInk) : Color(.textFaint))
                                Text(item.text)
                                    .teStyle(.body)
                                    .foregroundStyle(item.done ? Color(.textFaint) : Color(.textBody))
                                    .strikethrough(item.done, color: Color(.textFaint))
                                Spacer()
                            }
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                    }
                    .swipeActions {
                        Button(role: .destructive) {
                            var next = items ?? []
                            next.remove(at: index)
                            Task { await model.setChecklist(next) }
                        } label: {
                            Label("Remove", systemImage: "trash")
                        }
                    }
                }

                row {
                    HStack(spacing: 8) {
                        TextField("Add item…", text: held(Self.checklistKey))
                            .teInput()
                            .submitLabel(.done)
                            .onSubmit { addChecklistItem(model, items ?? []) }
                        Button("Add") { addChecklistItem(model, items ?? []) }
                            .teStyle(.bodyStrong)
                            .foregroundStyle(Color(.accentInk))
                            .disabled(router.heldText(route, Self.checklistKey).trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }

                if items?.isEmpty ?? true {
                    row {
                        // The user's own list when they have one (Settings → Prep
                        // checklist), else the app's built-in default.
                        Button(auth.hasCustomChecklistTemplate ? "Use my list" : "Use default list") {
                            let template = auth.checklistTemplate
                            Task {
                                await model.setChecklist(
                                    template.map { ChecklistItem(text: $0, done: false) }
                                )
                            }
                        }
                        .buttonStyle(TEButtonStyle(kind: .quiet))
                        .accessibilityIdentifier("useChecklistTemplate")
                    }
                }
            } header: {
                header("Prep checklist")
            }
        }
    }

    private func addChecklistItem(_ model: EventModel, _ items: [ChecklistItem]) {
        let text = router.heldText(route, Self.checklistKey).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        router.hold("", Self.checklistKey, route)
        Task { await model.setChecklist(items + [ChecklistItem(text: text, done: false)]) }
    }

    // MARK: - Best lap trace

    /// The racing line of the session holding the fastest lap, among those that
    /// stored a trace (an import, or a phone recording).
    @ViewBuilder
    private func traceSection(_ detail: EventDetail) -> some View {
        if let session = Self.tracedSession(detail.sessions), let best = session.bestLapMs {
            let markers = Self.limitMarkers(session)
            Section {
                row {
                    TECard {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Text("Brighter is faster")
                                    .teStyle(.xs)
                                    .foregroundStyle(Color(.textFaint))
                                Spacer()
                                TETime(ms: best, emphasized: true)
                                OpenOnMapButton(route: .trackMap(source: .session(eventId: detail.id, sessionId: session.id)))
                            }
                            TrackMapView(
                                trace: session.trace ?? [], markers: markers,
                                marks: comments?.mapFractions(session) ?? []
                            )
                                .frame(height: 220)
                            LimitLegend(markers: markers)
                        }
                    }
                }
            } header: {
                header("Best lap trace")
            }
        }
    }

    /// ", 2 comments, 1 unread" on a lap row's spoken label, or nothing.
    static func commentsSpoken(_ count: Comments.Count?) -> String {
        let text = Comments.commentCountText(count)
        return text.isEmpty ? "" : ", \(text)"
    }

    /// Where the best lap hit its limit (#188), for the trace map.
    ///
    /// The stored trace is the **best lap only**, so the runs come from that
    /// lap's channel entry: placing another lap's runs on it would put marks
    /// where that lap never was. Other laps get the shaded bands on the channel
    /// panel's distance axis instead, which is the same constraint the web works
    /// under.
    static func limitMarkers(_ session: Session) -> [Limits.Marker] {
        guard let channels = session.channels, !channels.laps.isEmpty, let trace = session.trace else {
            return []
        }
        let matched = ChannelGraphs.matchLapsToChannels(session.laps, channels.laps).filter(\.hasChannels)
        guard let bestRow = matched.min(by: { $0.lap.timeMs < $1.lap.timeMs }) else { return [] }
        return Limits.limitMarkers(channels.laps[bestRow.chIdx], channels.dStepM, trace)
    }

    /// Among sessions with a usable trace, the one holding the event's fastest lap.
    static func tracedSession(_ sessions: [Session]) -> Session? {
        sessions
            .filter { ($0.trace?.count ?? 0) >= 10 && !$0.laps.isEmpty }
            .min { ($0.bestLapMs ?? .max) < ($1.bestLapMs ?? .max) }
    }

    // MARK: - Pace through the day

    /// Every lap of the event in running order. The web app has no equivalent — it
    /// charts progress *across* events — but a day's laps in order is the question
    /// you actually ask on the drive home.
    @ViewBuilder
    private func paceSection(_ detail: EventDetail) -> some View {
        let laps = detail.sessions.flatMap(\.lapTimesMs)
        if laps.count >= 3 {
            Section {
                row {
                    TECard {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Down is faster")
                                .teStyle(.xs)
                                .foregroundStyle(Color(.textFaint))
                            // No `xLabel`: the axis then labels each mark with the
                            // nearest real lap, rather than interpolating positions
                            // into laps that don't exist ("Lap 0").
                            ProgressChart(
                                points: laps.enumerated().map { index, ms in
                                    .init(x: Double(index + 1), label: "Lap \(index + 1)", ms: ms)
                                },
                                unit: "laps"
                            )
                        }
                    }
                }
            } header: {
                header("Lap times")
            }
        }
    }

    // MARK: - Heart rate (NS-63)

    /// The session's figures, with its average heart rate at the end when it has
    /// one: the figure a once-a-minute source is good for.
    static func statItems(_ session: Session, units: UnitSystem, heart: [Int: EventHeartRate.Lap]) -> [SessionStat] {
        var items = session.statItems(units: units)
        if let stat = HeartRate.heartStat(session.laps, heart) {
            items.append(SessionStat(key: "heart", label: "Heart rate", value: "\(stat.avg) avg", note: stat.source))
        }
        return items
    }

    /// A lap's own figure, or nil for one with too few readings.
    static func heartText(_ lap: Lap, _ heart: [Int: EventHeartRate.Lap]) -> String? {
        heart[lap.id].flatMap { HeartRate.heartText($0.readings, lap.timeMs) }
    }

    static func lapSpoken(_ lap: Lap, comments: Comments.Count?, heart: String?) -> String {
        var spoken = "Lap \(String(lap.lapNum)) · \(LapTime.fmtMs(lap.timeMs))"
        if lap.clip != nil { spoken += ", has video" }
        spoken += commentsSpoken(comments)
        if let heart { spoken += ", heart rate \(heart)" }
        return spoken
    }

    private func hasHeartRate(_ model: EventModel, _ session: Session) -> Bool {
        session.laps.contains { model.heart[$0.id] != nil }
    }

    private func deleteHeartRate(_ session: Session) {
        guard let heart else { return }
        Task {
            do { try await heart.delete(sessionId: session.id) } catch { model?.writeError = heartRateFailure(error) }
        }
    }

    // MARK: - Sessions

    private func sessionSection(_ model: EventModel, _ session: Session) -> some View {
        Section {
            row {
                SessionStatsStrip(
                    items: Self.statItems(session, units: auth.units, heart: model.heart), laps: session.lapTimesMs
                )
            }
            if let heart, heart.shows(in: owner), let note = heart.note(sessionId: session.id) {
                row {
                    Text(note)
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textMuted))
                        .accessibilityIdentifier("heartRateNote-\(session.id)")
                }
            }
            if let notes = session.notes, !notes.isEmpty {
                row {
                    Text(notes)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textBody))
                        .accessibilityIdentifier("sessionNotes-\(session.id)")
                }
            }

            debriefRow(model, session)

            channelSection(session)

            // Only when there is something to show: an empty view in a `List`
            // row is still a row, a blank one 44 pt tall under every session.
            if let comments, comments.loaded, !comments.threads(sessionId: session.id).isEmpty {
                row { SessionCommentsBlock(model: comments, session: session) }
            }

            ForEach(session.laps) { lap in
                row {
                    // Every lap is a door (#267): its detail holds the racing line
                    // (for the lap the trace was drawn from), its own traces and
                    // the way into the compare. A push, not a sheet — it is a
                    // place you go and come back from.
                    Button {
                        router.push(owner.link(.lap(eventId: model.eventId, sessionId: session.id, lapId: lap.id)))
                    } label: {
                        let heartText = Self.heartText(lap, model.heart)
                        // At the largest sizes a column beside the time is a word
                        // wide, so the heart rate has the row's width under it.
                        let heartBelow = typeSize.isAccessibilitySize
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                // `String(...)` for the same reason as the copyright year in
                                // Settings: a lap number is an identifier, not a quantity, and
                                // `Text`'s number formatting would render lap 1024 as "1,024".
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Lap \(String(lap.lapNum))")
                                        .teStyle(.sm)
                                        .foregroundStyle(Color(.textMuted))
                                    // Under the number rather than after the time,
                                    // so the times still line up down the page.
                                    if let heartText, !heartBelow {
                                        HeartRateLine(text: heartText)
                                    }
                                }
                                Spacer()
                                if let count = comments?.counts.byLap[lap.id] {
                                    // Coach comments on the lap (NS-52), accented
                                    // while one is unread.
                                    Text("💬 \(count.count)")
                                        .teStyle(.xs)
                                        .foregroundStyle(count.unread > 0 ? Color(.accentInk) : Color(.textMuted))
                                }
                                if lap.clip != nil {
                                    // A best-lap video (NS-45) plays on the lap's page.
                                    Text("▶")
                                        .teStyle(.xs)
                                        .foregroundStyle(Color(.accentInk))
                                }
                                if lap.timeMs == session.bestLapMs {
                                    Text("★")
                                        .teStyle(.xs)
                                        .foregroundStyle(Color(.accentInk))
                                }
                                TETime(ms: lap.timeMs, emphasized: lap.timeMs == session.bestLapMs)
                                Image(systemName: "chevron.right")
                                    .teStyle(.xs)
                                    .foregroundStyle(Color(.textFaint))
                            }
                            if let heartText, heartBelow {
                                HeartRateLine(text: heartText)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    // "Lap 3 · 2:01.240", the web's row text — and deliberately not
                    // the chips' "Lap 3, 2:01.240", so a test that queries the compare
                    // sheet's chips by label cannot land on the row underneath it.
                    .accessibilityLabel(
                        Self.lapSpoken(lap, comments: comments?.counts.byLap[lap.id], heart: Self.heartText(lap, model.heart))
                    )
                    .accessibilityIdentifier("lap-\(lap.id)")
                }
                .swipeActions {
                    // There is no lap-edit endpoint, so a mistyped lap is deleted and
                    // retyped — which is also what the web app offers.
                    if !owner.isReadOnly {
                        Button(role: .destructive) {
                            Task { await model.deleteLap(id: lap.id) }
                        } label: {
                            Label("Delete", systemImage: "trash")
                        }
                    }
                }
            }

            if !owner.isReadOnly {
                appendLapsRow(model, session)
            }
        } header: {
            sessionHeader(model, session)
        }
    }

    private func appendLapsRow(_ model: EventModel, _ session: Session) -> some View {
            row {
                HStack(spacing: 8) {
                    TextField(
                        "Add laps: 2:01.24, 2:03.1 …",
                        text: held(Self.appendKey(session.id))
                    )
                    .teInput()
                    .keyboardType(.numbersAndPunctuation)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .onSubmit { appendLaps(model, session) }
                    Button("Add") { appendLaps(model, session) }
                        .teStyle(.bodyStrong)
                        .foregroundStyle(Color(.accentInk))
                        .disabled(router.heldText(route, Self.appendKey(session.id)).isEmpty)
                }
            }
    }

    private func sessionHeader(_ model: EventModel, _ session: Session) -> some View {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(session.label ?? "Session")
                    .teStyle(.h2)
                    .foregroundStyle(Color(.textStrong))
                if let best = session.bestLapMs {
                    Text("best \(LapTime.fmtMs(best)) · \(fmtCount(session.laps.count, "lap"))")
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textMuted))
                } else {
                    Text("No laps")
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textFaint))
                }
                // The air this session was driven in (#191) — context for the
                // times under it, so it rides in the header as a tag rather than
                // joining the stats line. Only what this session's own recording
                // measured: the event's typed figure is on the event header and
                // is not repeated down the page.
                if let ambientC = SessionConditions.sessionAmbientC(session) {
                    Text(SessionConditions.tempText(ambientC, SessionConditions.Units(auth.units)))
                        .teStyle(.xxs)
                        .foregroundStyle(Color(.textMuted))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(Color(.heat).opacity(0.14), in: .capsule)
                        .accessibilityLabel("Ambient \(SessionConditions.tempText(ambientC, SessionConditions.Units(auth.units)))")
                }
                Spacer()
                if !owner.isReadOnly {
                    Menu {
                        Button {
                            formSheet = .editSession(session)
                        } label: {
                            Label("Edit label & notes", systemImage: "pencil")
                        }
                        Button {
                            formSheet = .share(.session(session.id))
                        } label: {
                            Label("Share…", systemImage: "square.and.arrow.up")
                        }
                        if hasHeartRate(model, session) {
                            Button(role: .destructive) {
                                deletingHeartRate = session
                            } label: {
                                Label("Delete heart rate", systemImage: "heart.slash")
                            }
                        }
                        Button(role: .destructive) {
                            Task { await model.deleteSession(id: session.id) }
                        } label: {
                            Label("Delete session", systemImage: "trash")
                        }
                    } label: {
                        // A 44pt square (the HIG minimum) around a bare glyph that
                        // is a few points tall: the target is what a thumb has to
                        // find, not what the eye does. Centred on the title's text
                        // rather than sitting on its baseline, and pulled back in
                        // vertically so the header doesn't grow by the difference.
                        Image(systemName: "ellipsis")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundStyle(Color(.textMuted))
                            .frame(width: 44, height: 44)
                            .contentShape(.rect)
                    }
                    .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 6 }
                    .padding(.vertical, -10)
                    .padding(.trailing, -10)
                    .accessibilityLabel("Session actions")
                }
            }
            .textCase(nil)
            .padding(.top, 12)
            .padding(.bottom, 4)
            .padding(.horizontal, TESpacing.pageGutter)
            // Same reason as `header(_:)`: pinned headers need an opaque background.
            .background(Color(.bgPage))
            .listRowInsets(EdgeInsets())
    }

    /// The way into the lap overlay, for sessions that carry per-lap channel data —
    /// imports only, so most sessions never show it. Absent rather than empty when
    /// there is nothing to draw: a session recorded on the phone has laps but no
    /// channels, and a door onto an empty room is worse than no door.
    ///
    /// The charts themselves open as a sheet rather than expanding in place; see
    /// `LapChannelChart` for why that isn't only a layout preference.
    @ViewBuilder
    private func channelSection(_ session: Session) -> some View {
        let present = session.channels.map { ChannelGraphs.presentChannels($0) } ?? []
        if !present.isEmpty {
            let selected = isTwoColumn && selectedChannelSessionId == session.id
            row {
                Button {
                    // The same control, two meanings, decided by whether there is
                    // a column to put the answer in (NS-34): at expanded width it
                    // *selects* the session the analysis column shows, and below
                    // that it pushes the session's two-lap stage (NS-51) — once a
                    // sheet, before the stage put video above the charts.
                    if isTwoColumn {
                        selectedChannelSessionId = session.id
                    } else {
                        router.push(owner.link(.sessionCompare(eventId: model?.eventId ?? eventId, sessionId: session.id, lapId: nil)))
                    }
                } label: {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            // "Compare" rather than "Channel graphs" since #267: a
                            // single lap's traces are on its own page now, and what
                            // this opens is the laps against each other.
                            Text("Compare laps")
                                .teStyle(.bodyStrong)
                                .foregroundStyle(Color(.textStrong))
                            Text("\(present.map(\.label).joined(separator: " · ")) vs distance")
                                .teStyle(.xs)
                                .foregroundStyle(Color(.textMuted))
                        }
                        Spacer(minLength: 8)
                        // A chevron promises a push, which is not what this does
                        // once the answer appears beside it.
                        Image(systemName: isTwoColumn ? "chart.xyaxis.line" : "chevron.right")
                            .teStyle(.xs)
                            .foregroundStyle(Color(selected ? .accentInk : .textFaint))
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        Color(selected ? .accentTint : .surfaceCard),
                        in: .rect(cornerRadius: TERadius.md)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: TERadius.md)
                            .strokeBorder(
                                Color(selected ? .accent : .borderHairline),
                                lineWidth: selected ? 2 : 1
                            )
                    )
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("channelGraphs")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }

    /// The session the analysis column opens on: the one holding the event's best
    /// lap, among those that actually stored channels.
    ///
    /// Channels only ever come from an import or a phone recording, so most
    /// sessions have none and are not candidates at all. Nil is a perfectly
    /// ordinary answer — an event of hand-entered laps has nothing to analyse —
    /// and the column says so rather than sitting empty.
    static func defaultChannelSession(_ sessions: [Session]) -> Session? {
        sessions
            .filter { session in
                session.channels.map { !ChannelGraphs.presentChannels($0).isEmpty } ?? false
            }
            .compactMap { session -> (Session, Int)? in
                guard let best = session.bestLapMs else { return nil }
                return (session, best)
            }
            .min { $0.1 < $1.1 }?
            .0
    }

    private func appendLaps(_ model: EventModel, _ session: Session) {
        let text = router.heldText(route, Self.appendKey(session.id))
        guard !text.isEmpty else { return }
        Task {
            if await model.appendLaps(sessionId: session.id, text: text) {
                router.hold("", Self.appendKey(session.id), route)
                Haptics.confirm()
            }
        }
    }

    // MARK: - Add a session

    /// The one place laps get into an event, with the three ways side by side:
    /// record them, pull them out of a video, or type them in.
    ///
    /// These used to be three stacked cards, which made "how do I add a session" a
    /// question with three separate-looking answers spread down the page. Hand entry
    /// is collapsed because it is the fallback of the three — and because an open
    /// three-field form pushed the other two options out of one screenful.
    private func addSessionSection(_ model: EventModel, _ event: Event) -> some View {
        Section {
            row {
                TECard {
                    VStack(alignment: .leading, spacing: 16) {
                        if Platform.eventPageOffersRecorder(runsOnMac: Platform.runsOnMac) {
                            recorderOption(event)
                        } else {
                            recordOnPhoneNote
                        }
                        Divider().overlay(Color(.borderHairline))
                        importOption(event)
                        Divider().overlay(Color(.borderHairline))
                        manualOption(model)
                    }
                }
            }
        } header: {
            header("Add a session")
        }
    }

    // MARK: - Recorder entry point

    /// The live lap recorder (NS-17). Doubles as the way back into a running
    /// recording and the recovery path for an unsaved one — and opening it from this
    /// event is what adopts an event-less recording into it.
    private func recorderOption(_ event: Event) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Record laps with your phone")
                .teStyle(.h3)
                .foregroundStyle(Color(.textStrong))
            Text("Start before heading out, stow the phone, stop back in the paddock — laps are timed from GPS.")
                .teStyle(.xs)
                .foregroundStyle(Color(.textMuted))
            Button(recorderCallToAction(event)) {
                router.push(.record(eventId: recorderTargetEvent(event)), at: layout.layoutClass)
            }
            .buttonStyle(TEButtonStyle(kind: recorderIsBusy ? .accent : .quiet))
            // The label changes with the recorder's state, so tests reach
            // it by identifier instead.
            .accessibilityIdentifier("recordEntry")
        }
    }

    /// The recorder's slot on a Mac (epic #230): the same heading, a sentence
    /// where the button was.
    ///
    /// A Mac has Wi-Fi location and no GPS, so it does not record; but a card that
    /// silently lost one of its three doors would leave the reader wondering where
    /// recording went, so the slot says where it is. The laps land on this event
    /// because a recording saved on the phone syncs to the same account.
    private var recordOnPhoneNote: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Record laps with your iPhone")
                .teStyle(.h3)
                .foregroundStyle(Color(.textStrong))
            Text("A Mac has no GPS — record with the iPhone app and the laps land here.")
                .teStyle(.xs)
                .foregroundStyle(Color(.textMuted))
        }
        .accessibilityIdentifier("recordOnPhoneNote")
    }

    private var recorderIsBusy: Bool {
        if recorder.isRecording { return true }
        if case .stopped = recorder.phase { return recorder.recording != nil }
        return false
    }

    private func recorderCallToAction(_ event: Event) -> String {
        if recorder.isRecording {
            let attached = recorder.recording?.eventIdValue
            if attached == event.id { return "Recording — open" }
            if attached == nil { return "Recording — attach to this event" }
            return "Recording (other event)"
        }
        if case .stopped = recorder.phase, recorder.recording != nil {
            return "Review unsaved recording"
        }
        return "Start recording"
    }

    /// A recording already attached elsewhere opens *its* event, not this one — the
    /// alternative would silently steal it.
    private func recorderTargetEvent(_ event: Event) -> Int? {
        if recorder.isRecording, let attached = recorder.recording?.eventIdValue, attached != event.id {
            return attached
        }
        return event.id
    }

    // MARK: - Video import entry point

    /// The page's own drop handler: a clip lands, and the importer opens on this
    /// event.
    private func acceptDroppedClip(_ providers: [NSItemProvider]) -> Bool {
        // A student's event takes no import: it is read-only (NS-38).
        guard !owner.isReadOnly else { return false }
        return Self.droppedClip(from: providers) { url in
            router.push(.importVideo(eventId: eventId, incoming: url), at: layout.layoutClass)
        }
    }

    /// A clip dragged onto the page (NS-34 ticket 5).
    ///
    /// **In place where the system allows it**, via `loadInPlaceFileRepresentation`
    /// — the drop is a third door onto NS-30's importer and inherits its first
    /// rule, that the video is not copied. `loadFileRepresentation`, the obvious
    /// sibling, always materialises the whole clip into the sandbox before handing
    /// anything back, which for a 4 GB track-day recording is minutes of waiting
    /// for bytes the parsers never read.
    ///
    /// Both of its outcomes have to be handled, and the second is the one that
    /// bites. The URL it yields is valid **only inside the callback**:
    ///
    /// - *In place* — a drag from Files — the URL is the file itself, and opening
    ///   its security scope here is precisely what extends it past the callback.
    ///   `DroppedClip` holds that scope until the import has read it.
    /// - *Not in place*, which is what a provider that cannot share the original
    ///   does: the copy has **already been made** by the time we are called, and
    ///   the system deletes it the instant we return. Moving it out is then the
    ///   only way to keep it, and within one container a move is a rename, so it
    ///   costs nothing on top of a copy nobody asked for. `DroppedClip` deletes
    ///   that one when it is finished with, since it is ours.
    ///
    /// Static and routerless so all of that can be tested — a drag session between
    /// two apps is not something a simulator can be made to perform, but
    /// everything after the drop lands is ordinary code.
    static func droppedClip(
        from providers: [NSItemProvider],
        // `@Sendable @MainActor` because the item provider answers on a queue of
        // its own choosing and the opening has to happen back on the main actor:
        // the closure crosses one boundary and is called on the other side of it.
        then open: @escaping @Sendable @MainActor (URL) -> Void
    ) -> Bool {
        // A clip, a .vbo log or a Track Precision .csv — the importer tells them
        // apart by name.
        let accepted = [UTType.movie.identifier, UTType.vbo.identifier, UTType.commaSeparatedText.identifier]
        guard let (provider, type) = providers.lazy.compactMap({ provider in
            accepted.first(where: provider.hasItemConformingToTypeIdentifier).map { (provider, $0) }
        }).first
        else { return false }
        // The clip's real name, for the review's "Imported from …" note: a copy
        // the system made carries a name of its own invention.
        let suggested = provider.suggestedName
        provider.loadInPlaceFileRepresentation(forTypeIdentifier: type) { url, isInPlace, _ in
            guard let url else { return }
            if isInPlace, url.startAccessingSecurityScopedResource() {
                Task { @MainActor in
                    DroppedClip.shared.hold(url, scoped: true, temporary: false)
                    open(url)
                }
                return
            }
            guard let kept = try? Self.keepBeforeItIsDeleted(url, named: suggested) else { return }
            Task { @MainActor in
                DroppedClip.shared.hold(kept, scoped: false, temporary: true)
                open(kept)
            }
        }
        return true
    }

    /// Move a copy the provider made into somewhere it will still exist a moment
    /// from now, under the clip's own name.
    private static func keepBeforeItIsDeleted(_ url: URL, named suggested: String?) throws -> URL {
        let directory = URL(fileURLWithPath: NSTemporaryDirectory())
            .appendingPathComponent("dropped-clips", isDirectory: true)
        var name = suggested ?? url.lastPathComponent
        if URL(fileURLWithPath: name).pathExtension.isEmpty {
            name += ".\(url.pathExtension)"
        }
        // A directory per drop, so the file can keep its own name — which is what
        // the imported session's notes end up quoting.
        let box = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: box, withIntermediateDirectories: true)
        let kept = box.appendingPathComponent(name)
        do {
            try FileManager.default.moveItem(at: url, to: kept)
        } catch {
            try FileManager.default.copyItem(at: url, to: kept)
        }
        return kept
    }

    /// Lap times out of a video or a `.vbo` log already on the phone (NS-30). The
    /// rest of the desk-bound logger long tail stays on the web app
    /// (`docs/specs/native/README.md`).
    private func importOption(_ event: Event) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Import a video")
                .teStyle(.h3)
                .foregroundStyle(Color(.textStrong))
            Text("PDR, GoPro and SmartyCam video, .vbo logs and Track Precision .csv. The file stays on this device.")
                .teStyle(.xs)
                .foregroundStyle(Color(.textMuted))
            Button("Import video") {
                router.push(.importVideo(eventId: event.id, incoming: nil), at: layout.layoutClass)
            }
            .buttonStyle(TEButtonStyle(kind: .quiet))
            .accessibilityIdentifier("importEntry")
        }
    }

    // MARK: - Hand entry

    @ViewBuilder
    private func manualOption(_ model: EventModel) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Enter lap times by hand")
                .teStyle(.h3)
                .foregroundStyle(Color(.textStrong))
            if showingManualEntry {
                TEField(label: "Session label") {
                    TextField("Day 1 — Session 2", text: held(Self.sessionKeys.label))
                        .teInput()
                }
                TEField(
                    label: "Lap times",
                    hint: "Comma, space or newline separated. Formats: 2:01.24 · 2:01 · 121.24 (seconds)"
                ) {
                    TextField("2:03.55, 2:01.24, 2:02.61", text: held(Self.sessionKeys.laps), axis: .vertical)
                        .teInput()
                        .keyboardType(.numbersAndPunctuation)
                        .autocorrectionDisabled()
                        .lineLimit(2...5)
                }
                TEField(label: "Session notes") {
                    TextField("Traffic, tire pressures, line changes…", text: held(Self.sessionKeys.notes))
                        .teInput()
                }
                Button("Add session") {
                    Task {
                        if await model.addSession(
                            label: router.heldText(route, Self.sessionKeys.label),
                            notes: router.heldText(route, Self.sessionKeys.notes),
                            laps: router.heldText(route, Self.sessionKeys.laps)
                        ) {
                            for key in [Self.sessionKeys.label, Self.sessionKeys.laps, Self.sessionKeys.notes] {
                                router.hold("", key, route)
                            }
                            manualEntryOpened = false
                            Haptics.confirm()
                        }
                    }
                }
                .buttonStyle(TEButtonStyle(kind: .accent))
                .accessibilityIdentifier("addSessionSubmit")
            } else {
                Text("Timing sheet from the instructor, or laps off a stopwatch.")
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textMuted))
                Button("Enter lap times") { manualEntryOpened = true }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
                    .accessibilityIdentifier("manualEntry")
            }
        }
    }

    /// A section heading. `.listStyle(.plain)` pins headers while you scroll, so this
    /// carries the page background — without it the content scrolls *through* the
    /// heading and the two overlap into unreadable mush.
    private func header(_ title: String) -> some View {
        Text(title)
            .teStyle(.h2)
            .foregroundStyle(Color(.textStrong))
            .textCase(nil)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 12)
            .padding(.bottom, 4)
            .padding(.horizontal, TESpacing.pageGutter)
            .background(Color(.bgPage))
            .listRowInsets(EdgeInsets())
    }
}

/// Rename a session, or edit its notes. The two fields edit together, and only
/// what changed is sent (`EventModel.sessionPatch`): `PUT /sessions/:id` writes
/// only the keys present since NS-40, and an emptied field clears.
struct SessionEditSheet: View {
    let session: Session
    let save: (String, String) async -> Bool

    @Environment(\.dismiss) private var dismiss
    @State private var label: String
    @State private var notes: String
    @State private var isSaving = false

    init(session: Session, save: @escaping (String, String) async -> Bool) {
        self.session = session
        self.save = save
        _label = State(initialValue: session.label ?? "")
        _notes = State(initialValue: session.notes ?? "")
    }

    var body: some View {
        NavigationStack {
            TEPage {
                TEField(label: "Session label") {
                    TextField("Day 1 — Session 2", text: $label)
                        .teInput()
                }
                TEField(label: "Session notes") {
                    TextField("Traffic, tire pressures, line changes…", text: $notes, axis: .vertical)
                        .teInput()
                        .lineLimit(3...6)
                }
            }
            .navigationTitle("Edit session")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isSaving ? "Saving…" : "Save") {
                        isSaving = true
                        Task {
                            if await save(label, notes) { dismiss() }
                            isSaving = false
                        }
                    }
                    .disabled(isSaving)
                }
            }
        }
    }
}

// MARK: - Session stats strip

/// A session's stats as a wrapping row of small labelled figures, led by a
/// sparkline of its lap times — the web's `sessionStatsHtml`. It used to be one
/// " · "-joined sentence, which read as a paragraph of numbers.
struct SessionStatsStrip: View {
    let items: [SessionStat]
    let laps: [Int]

    /// Two points are a line, not a shape (`SPARK_MIN_LAPS`).
    static let SPARK_MIN_LAPS = 3

    /// Every cell's content is this tall, so the strip's boxes line up
    /// whatever they hold — a figure, a figure with a note, or the sparkline.
    @ScaledMetric(relativeTo: .body) private var contentHeight: CGFloat = 22

    var body: some View {
        let spark = laps.count >= Self.SPARK_MIN_LAPS
        let figures = items.filter { !$0.text }
        // Sentences go on their own lines under the strip: one long sentence
        // must not make a cell taller than its neighbours.
        let notes = items.filter(\.text)
        if spark || !items.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                if spark || !figures.isEmpty {
                    FlowRow(spacing: 8) {
                        if spark {
                            cell("Lap times") {
                                LapSparkline(laps: laps).frame(width: 96)
                            }
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel(Self.sparkSpoken(laps))
                        }
                        ForEach(figures) { item in
                            cell(item.label) {
                                HStack(alignment: .firstTextBaseline, spacing: 5) {
                                    Text(item.value)
                                        .teStyle(.bodyStrong)
                                        .monospacedDigit()
                                        .foregroundStyle(Color(.textStrong))
                                    if let note = item.note {
                                        Text(note)
                                            .teStyle(.xs)
                                            .foregroundStyle(item.tone == .warn ? Color(.dangerInk) : item.tone == .good ? Color(.accentInk) : Color(.textMuted))
                                    }
                                }
                                .lineLimit(1)
                                .fixedSize()
                            }
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel(item.spoken)
                        }
                    }
                }
                ForEach(notes) { item in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(item.label.uppercased())
                            .teStyle(.eyebrow)
                            .foregroundStyle(Color(.textMuted))
                            .frame(width: 64, alignment: .leading)
                        Text(item.value)
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textBody))
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(item.spoken)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("sessionStats")
        }
    }

    static func sparkSpoken(_ laps: [Int]) -> String {
        let best = (laps.firstIndex(of: laps.min() ?? 0) ?? 0) + 1
        return "Lap times across the session, \(laps.count) laps; best was lap \(best)"
    }

    private func cell<Content: View>(_ label: String, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased())
                .teStyle(.eyebrow)
                .foregroundStyle(Color(.textMuted))
            content()
                .frame(height: contentHeight)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Color(.surfaceRaised), in: .rect(cornerRadius: TERadius.sm))
        .overlay(RoundedRectangle(cornerRadius: TERadius.sm).stroke(Color(.borderHairline), lineWidth: 1))
    }
}

/// Lap times across a session: one point per lap, **slower plotted higher**
/// (the progress chart's rule — down is faster), the best lap dotted.
struct LapSparkline: View {
    let laps: [Int]

    var body: some View {
        Canvas { context, size in
            guard laps.count >= 2, let lo = laps.min(), let hi = laps.max() else { return }
            let pad: CGFloat = 3
            let span = CGFloat(max(hi - lo, 1))
            let stepX = (size.width - pad * 2) / CGFloat(laps.count - 1)
            let points = laps.enumerated().map { i, ms in
                CGPoint(
                    x: pad + CGFloat(i) * stepX,
                    y: pad + (1 - CGFloat(ms - lo) / span) * (size.height - pad * 2)
                )
            }
            var path = Path()
            path.addLines(points)
            context.stroke(path, with: .color(Color(.chartDim)), style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
            if let best = laps.firstIndex(of: lo) {
                let p = points[best]
                context.fill(Path(ellipseIn: CGRect(x: p.x - 3, y: p.y - 3, width: 6, height: 6)), with: .color(Color(.chartLine)))
            }
        }
    }
}
