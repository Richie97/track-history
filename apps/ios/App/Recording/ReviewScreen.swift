import SwiftUI
import TrackEvolutionKit

/// Turn telemetry into sessions: pick the start/finish line, check the laps,
/// choose the event, save.
///
/// One screen for two sources, because the web app funnels both into one
/// `reviewResults` (`public/js/import/ui.js`): a stopped phone recording (NS-17)
/// and a video imported from Files or Photos (NS-30). What differs is small and
/// stays behind `Source` — a recording can be discarded and stays checkpointed on
/// disk until it is saved or explicitly discarded, including if the save fails; an
/// import has nothing to keep, and can be several clips at once.
struct ReviewScreen: View {
    /// What is being reviewed.
    enum Source {
        /// The app-global recorder's stopped recording.
        case recording
        /// Clips picked and parsed by `TelemetryImporter`.
        case imported([ImportedClip])
    }

    var source: Source = .recording
    /// The event an import came from, pre-selected in the picker below. A
    /// recording gets this from its own checkpoint instead.
    var preferredEventId: Int?
    /// An import begun from the New Event form: there is no event to save onto,
    /// so the picker stands down and "save" hands the drafts to the form through
    /// `AppRouter.stagedSessions` — the form posts them after `POST /events`.
    var forNewEvent = false
    /// An import with no event picked (NS-57): each file is placed by where it
    /// was driven and the batch is grouped into events, one card each. The
    /// event picker stands down. Never with `forNewEvent`.
    var auto = false
    /// Where to go once the recording is discarded — see `RecordingScreen.onFinish`
    /// — and, for a new-event import, once its sessions are staged.
    var onFinish: (() -> Void)?

    @Environment(RecordingController.self) private var recorder
    @Environment(AuthController.self) private var auth
    /// Optional: the `-recorder` debug launch shows this screen with no router
    /// installed, and only a new-event import ever reads it.
    @Environment(AppRouter.self) private var router: AppRouter?
    @Environment(\.dismiss) private var dismiss

    @State private var model: ReviewModel?
    @State private var showingDiscardConfirmation = false
    /// The New Event form pushed over this screen by *Save to a new event*
    /// (#344). This screen stays underneath it, so backing out of the form
    /// comes back to the review with nothing lost.
    @State private var creatingEvent = false
    /// The dates the sessions handed to that form carry, so the event it
    /// creates is dated from them rather than from today (`NewEventDates`).
    @State private var newEventSpan: NewEventDates.Span?

    private var isRecording: Bool {
        if case .recording = source { return true }
        return false
    }

    var body: some View {
        ScrollView {
            if let model {
                content(model)
            } else {
                ProgressView().padding(40)
            }
        }
        .background(Color(.bgPage))
        .navigationTitle(isRecording ? "Review recording" : "Review import")
        .task {
            if model == nil {
                let model = ReviewModel(
                    api: auth.api,
                    recorder: isRecording ? recorder : nil,
                    source: source,
                    preferredEventId: preferredEventId,
                    forNewEvent: forNewEvent,
                    auto: auto && !forNewEvent
                )
                model.units = auth.units
                model.entitlement = auth.entitlement
                model.clipStorage = auth.me?.user.clips
                model.clipUploader = isRecording ? nil : AppServices.clips
                let heart = AppServices.heart
                model.heart = heart
                if !isRecording, heart.isAvailable, heart.isOn, heart.phoneAsked { model.heartImport = HeartRateImportModel() }
                self.model = model
                await model.load()
            }
        }
        .confirmationDialog(
            "Discard this recording?",
            isPresented: $showingDiscardConfirmation,
            titleVisibility: .visible
        ) {
            Button("Discard", role: .destructive) {
                recorder.discard()
                // Out of the recorder entirely, not back one step onto a Start button.
                if let onFinish { onFinish() } else { dismiss() }
            }
            Button("Keep", role: .cancel) {}
        } message: {
            Text("The GPS trace is deleted from this device and can't be recovered.")
        }
        .navigationDestination(isPresented: $creatingEvent) {
            EventFormScreen(target: .new(presetTrack: nil), presetSpan: newEventSpan) { id, posted in
                finishNewEvent(id, posted: posted)
            }
        }
        // Back from the form without creating: the event may exist anyway if a
        // session failed after it was created, and then it belongs in the picker
        // rather than being offered a second time.
        .onChange(of: creatingEvent) { _, open in
            if !open { Task { await model?.reloadEvents() } }
        }
    }

    /// *Save to a new event*: the drafts go to the form through the same
    /// hand-off a new-event import uses, and the form is pushed over this screen.
    private func saveToNewEvent(_ model: ReviewModel) {
        guard let router else { return }
        router.stagedSessions = model.stagedDrafts()
        model.stageClips()
        model.stageHeartRate()
        newEventSpan = NewEventDates.span(model.stagedDates())
        creatingEvent = true
    }

    /// The event exists and the form has posted what it was given. A recording
    /// is forgotten only if its session was among those posted — the driver may
    /// have removed it on the form — and then the event opens where the
    /// recorder or the importer was.
    private func finishNewEvent(_ id: Int, posted: [SessionDraft]) {
        if isRecording, let model, model.stagedDrafts().contains(where: { posted.contains($0) }) {
            recorder.finishSaving()
        }
        guard let router else { return }
        router.dismissFullWindow()
        router.path = [.event(id)]
    }

    @ViewBuilder
    private func content(_ model: ReviewModel) -> some View {
        VStack(alignment: .leading, spacing: TESpacing.gridGap) {
            if model.items.isEmpty {
                TECard {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(isRecording ? "Not enough to time" : "Nothing to import")
                            .teStyle(.h3)
                            .foregroundStyle(Color(.textStrong))
                        Text(
                            isRecording
                                ? """
                                This recording is too short to derive laps from — it needs \
                                at least 30 fixes over a minute of driving.
                                """
                                : "None of the files you picked carried telemetry."
                        )
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                    }
                }
            } else if model.auto {
                groupedSummary(model)
                ForEach(Array(model.venuePickers.enumerated()), id: \.offset) { index, picker in
                    venuePickerCard(model, index: index, picker: picker)
                }
                ForEach(model.groups) { group in
                    groupCard(model, group)
                }
                clipRow(model)
                heartRow(model)
                groupedSaveCard(model)
            } else {
                if model.needsLinePick {
                    pickerCard(model)
                }
                ForEach(Array(model.items.enumerated()), id: \.element.id) { index, item in
                    itemCard(model, index: index, item: item)
                }
                clipRow(model)
                heartRow(model)
                saveCard(model)
            }

            if isRecording {
                Button("Discard recording") { showingDiscardConfirmation = true }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
            }
        }
        .padding(TESpacing.pageGutter)
    }

    // MARK: - Cards

    private func pickerCard(_ model: ReviewModel) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 10) {
                Text("Start/finish line")
                    .teStyle(.eyebrow)
                    .foregroundStyle(Color(.textMuted))
                Text(model.lineFrom.map { ReviewModel.knownLineHint($0) } ?? model.pickerHint)
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                    .accessibilityIdentifier("reviewPickerHint")

                LinePickerView(
                    trace: model.pickTrace,
                    pickedIndex: Binding(
                        get: { model.pickedIndex },
                        set: { model.pick($0) }
                    ),
                    knownGate: model.knownGate
                )
                .frame(height: 280)

                if let guidance = model.guidance {
                    Text(guidance)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.dangerInk))
                }
            }
        }
    }

    // MARK: - A grouped review (NS-57)

    /// The batch in one line, what has been saved so far, and the files that
    /// came to nothing — `auto.js`'s first panel.
    private func groupedSummary(_ model: ReviewModel) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 8) {
                Text(model.groupedHeadline)
                    .teStyle(.h3)
                    .foregroundStyle(Color(.textStrong))
                    .accessibilityIdentifier("groupedSummary")
                Text("Each file is placed by where it was driven. Check the track and the dates, then save.")
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                ForEach(Array(model.savedGroups.enumerated()), id: \.offset) { _, saved in
                    Text("Saved: \(saved.name) · \(saved.dates)")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textBody))
                }
                ForEach(model.items.filter { $0.error != nil }) { item in
                    Text(item.file)
                        .teStyle(.h3)
                        .foregroundStyle(Color(.textStrong))
                    TEErrorBanner(message: item.error ?? "")
                }
                ForEach(model.emptyItems) { item in
                    Text("\(item.file) · no complete laps found")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                }
                if let failure = model.placesFailure, !model.placesLoaded {
                    Text(failure)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                    TERetryButton(retry: { await model.loadPlaces() })
                } else if !model.placesLoaded {
                    ProgressView()
                }
            }
        }
    }

    /// One venue's start/finish picker: a line picked at one place means
    /// nothing at another.
    private func venuePickerCard(_ model: ReviewModel, index: Int, picker: ReviewModel.VenuePicker) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 10) {
                Text("Start/finish line")
                    .teStyle(.eyebrow)
                    .foregroundStyle(Color(.textMuted))
                Text(model.venuePickerHint(index))
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                    .accessibilityIdentifier("venuePickerHint\(index)")
                LinePickerView(
                    trace: picker.pickTrace,
                    pickedIndex: Binding(
                        get: { model.venuePickers.indices.contains(index) ? model.venuePickers[index].pickedIndex : nil },
                        set: { model.pickVenue(index, $0) }
                    ),
                    knownGate: picker.lineFrom != nil ? picker.gate : nil
                )
                .frame(height: 280)
                ForEach(model.pendingItems(picker)) { item in
                    Text("\(item.file) · \(item.parsed?.gps?.count ?? 0) GPS points, no laps yet")
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textMuted))
                }
            }
        }
    }

    /// One event the import will make or join.
    private func groupCard(_ model: ReviewModel, _ group: TrackLocate.Group) -> some View {
        let editing = group.track == nil || model.editing.contains(group.key)
        return TECard {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(group.track?.name ?? "Which track is this?")
                            .teStyle(.h3)
                            .foregroundStyle(Color(.textStrong))
                        Text(TrackLocate.groupDatesText(group) { EventDates.fmtDate($0) })
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textMuted))
                    }
                    Spacer()
                    if group.track != nil, !editing {
                        Button("Change") { model.editGroup(group.key) }
                            .teStyle(.sm)
                            .foregroundStyle(Color(.accentInk))
                            .accessibilityIdentifier("groupChange:\(group.key)")
                    }
                }
                Text(model.groupLine(group))
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                if editing {
                    GroupTrackPicker(group: group) { model.chooseTrack(group.key, $0) }
                }
                if let error = model.groupErrors[group.key] {
                    TEErrorBanner(message: error)
                }
                ForEach(group.itemIds, id: \.self) { index in
                    if model.items.indices.contains(index) {
                        groupFile(model, index: index)
                    }
                }
            }
        }
        .accessibilityIdentifier("group:\(group.key)")
    }

    /// One file on a card: its include switch, its laps, its label.
    @ViewBuilder
    private func groupFile(_ model: ReviewModel, index: Int) -> some View {
        let item = model.items[index]
        if let parsed = item.parsed {
            Divider()
            HStack(alignment: .firstTextBaseline) {
                Toggle(
                    "",
                    isOn: Binding(
                        get: { model.items[index].include },
                        set: { model.setInclude(index, $0) }
                    )
                )
                .labelsHidden()
                .accessibilityLabel("Include \(item.file)")
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.file)
                        .teStyle(.h3)
                        .foregroundStyle(Color(.textStrong))
                    Text(model.fileLine(parsed))
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textMuted))
                }
                Spacer()
            }
            Text(parsed.laps.map { "\($0.estimated ? "~" : "")\(LapTime.fmtMs($0.timeMs))" }.joined(separator: "  "))
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
            if let metrics = model.metrics(for: parsed) {
                Text(metrics)
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textMuted))
            }
            if let note = model.lapNote(for: parsed) {
                Text(note)
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textFaint))
            }
            TextField(
                "Session label",
                text: Binding(
                    get: { model.items[index].label },
                    set: { model.items[index].label = $0 }
                )
            )
            .textFieldStyle(.roundedBorder)
        }
    }

    private func groupedSaveCard(_ model: ReviewModel) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 12) {
                if let error = model.saveError {
                    Text(error)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.dangerInk))
                }
                Button(model.isSaving ? "Saving…" : model.saveTitle) {
                    Task {
                        if await model.saveGroups() {
                            if let onFinish { onFinish() } else { dismiss() }
                        }
                    }
                }
                .buttonStyle(TEButtonStyle(kind: .accent))
                .disabled(!model.canSave)
                .accessibilityIdentifier("reviewSave")
            }
        }
    }

    private func itemCard(_ model: ReviewModel, index: Int, item: ReviewItem) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 10) {
                if !item.file.isEmpty {
                    HStack(alignment: .firstTextBaseline) {
                        if model.items.count > 1 {
                            Toggle(
                                "",
                                isOn: Binding(
                                    get: { model.items[index].include },
                                    set: {
                                    model.items[index].include = $0
                                    model.items[index].includeTouched = true
                                }
                                )
                            )
                            .labelsHidden()
                            .disabled(item.parsed?.laps.isEmpty ?? true)
                            .accessibilityLabel("Include \(item.file)")
                        }
                        Text(item.file)
                            .teStyle(.h3)
                            .foregroundStyle(Color(.textStrong))
                        Spacer()
                    }
                    if let meta = model.meta(for: item) {
                        Text(meta)
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textMuted))
                    }
                }

                if let error = item.error {
                    TEErrorBanner(message: error)
                }

                if let parsed = item.parsed {
                    HStack {
                        Text("\(parsed.laps.count) lap\(parsed.laps.count == 1 ? "" : "s")")
                            .teStyle(.eyebrow)
                            .foregroundStyle(Color(.textMuted))
                        Spacer()
                        if model.isPersonalBest(item) {
                            Text("Personal best")
                                .teStyle(.xxs)
                                .foregroundStyle(Color(.accentContrast))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(Color(.accent), in: .capsule)
                        }
                    }

                    if parsed.laps.isEmpty {
                        Text(model.noLapsHint(for: parsed))
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textMuted))
                    } else {
                        ForEach(Array(parsed.laps.enumerated()), id: \.offset) { lapIndex, lap in
                            HStack {
                                // `String(...)`: a lap number is an identifier, so it must
                                // not pick up the locale's grouping separator the way a
                                // count should. Same as the event page's lap rows.
                                Text("Lap \(String(lapIndex + 1))")
                                    .teStyle(.sm)
                                    .foregroundStyle(Color(.textMuted))
                                Spacer()
                                // The `~` marks a derived time, exactly as the web
                                // app renders an estimated lap.
                                Text("\(lap.estimated ? "~" : "")\(LapTime.fmtMs(lap.timeMs))")
                                    .teStyle(.lapTime)
                                    .foregroundStyle(
                                        lap.timeMs == model.bestLapMs(item)
                                            ? Color(.accentInk) : Color(.textStrong)
                                    )
                            }
                        }
                        if let note = model.lapNote(for: parsed) {
                            Text(note)
                                .teStyle(.xs)
                                .foregroundStyle(Color(.textFaint))
                        }
                    }

                    if let metrics = model.metrics(for: parsed) {
                        Text(metrics)
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textMuted))
                    }

                    TextField(
                        "Session label",
                        text: Binding(
                            get: { model.items[index].label },
                            set: { model.items[index].label = $0 }
                        )
                    )
                    .textFieldStyle(.roundedBorder)
                }
            }
        }
    }

    /// *Save best-lap video* (NS-45): one switch for the review, on every time
    /// it opens; locked as the Pro offer for a free account, never hidden; off
    /// and disabled, in words, once storage is full. Not drawn at all when no
    /// included item is a video with a lap to cut.
    ///
    /// With a PDR whose every lap would save more than its best (NS-50) the row
    /// is *Save lap videos* and carries a Best lap / Every lap choice, starting
    /// on Best lap in every review; Every lap is drawn disabled, in words, when
    /// it alone would go over the storage.
    @ViewBuilder
    private func clipRow(_ model: ReviewModel) -> some View {
        switch model.clipOffer {
        case .none:
            EmptyView()
        case .locked:
            ProUpsellCard(
                title: "Save best-lap video — Pro",
                blurb: "A clip of each session's fastest lap, played on its lap page."
            )
        case .full, .on:
            TECard {
                VStack(alignment: .leading, spacing: 10) {
                    Toggle(isOn: Binding(get: { model.savesVideo }, set: { model.saveVideo = $0 })) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(LapClips.clipRowTitle(model.offersEveryLap))
                                .teStyle(.h3)
                                .foregroundStyle(Color(.textStrong))
                            Text(model.clipOfferWords)
                                .teStyle(.sm)
                                .foregroundStyle(Color(.textMuted))
                        }
                    }
                    .tint(Color(.accent))
                    .disabled(model.clipOffer == .full)
                    .accessibilityIdentifier("reviewSaveVideo")

                    // A segmented picker can't draw one segment disabled (SwiftUI
                    // ignores `.disabled` on a segment), so when Every lap alone
                    // would go over the storage there is no choice to draw: the
                    // row says why instead.
                    if model.everyLapFull {
                        Text(LapClips.everyLapFullText(model.clipStorage))
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textFaint))
                            .accessibilityIdentifier("reviewEveryLapFull")
                    } else if model.offersEveryLap, model.clipOffer == .on {
                        Picker(
                            "Which laps",
                            selection: Binding(get: { model.clipScope }, set: { model.pickClipScope($0) })
                        ) {
                            Text("Best lap").tag(LapClips.Scope.best)
                            Text("Every lap").tag(LapClips.Scope.every)
                        }
                        .pickerStyle(.segmented)
                        .disabled(!model.savesVideo)
                        .accessibilityIdentifier("reviewClipScope")
                    }
                }
            }
        }
    }

    /// *Add heart rate* (NS-63): only on an import, only with the switch on and
    /// this phone asked, and only when a file's name says when it was recorded.
    @ViewBuilder
    private func heartRow(_ model: ReviewModel) -> some View {
        if let heart = model.heartImport, let controller = model.heart {
            HeartRateImportCard(model: heart, sessions: model.heartSessions, heart: controller, disabled: model.isSaving)
        }
    }

    private func saveCard(_ model: ReviewModel) -> some View {
        TECard {
            VStack(alignment: .leading, spacing: 12) {
                Text("Save to")
                    .teStyle(.eyebrow)
                    .foregroundStyle(Color(.textMuted))

                if model.forNewEvent {
                    // Started from the New Event form: the event is the one being
                    // typed, so there is nothing to pick.
                    Text("The event you're creating. These sessions are added to it when you tap Create event.")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                } else if model.events.isEmpty {
                    if let failure = model.loadFailure {
                        Text(failure)
                            .teStyle(.sm)
                            .foregroundStyle(Color(.textMuted))
                    } else {
                        Text(
                            "No events yet. Make one for this and the "
                                + (isRecording ? "recording is" : "sessions are")
                                + " saved with it."
                        )
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                    }
                } else {
                    Picker("Event", selection: Binding(get: { model.eventId }, set: { model.eventId = $0 })) {
                        ForEach(model.events) { event in
                            Text("\(event.trackName) · \(event.startDate)").tag(Optional(event.id))
                        }
                    }
                    .pickerStyle(.menu)
                    .tint(Color(.accentInk))
                }

                if isRecording {
                    TextField(
                        "Notes (optional)",
                        text: Binding(get: { model.notes }, set: { model.notes = $0 }),
                        axis: .vertical
                    )
                    .textFieldStyle(.roundedBorder)
                    .lineLimit(2...4)
                }

                if let error = model.saveError {
                    Text(error)
                        .teStyle(.sm)
                        .foregroundStyle(Color(.dangerInk))
                    if isRecording {
                        Text("The recording is still here — nothing was lost. Try again when you have signal.")
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textFaint))
                    }
                }

                if model.offersNewEvent, router != nil {
                    // In place of a Save with nowhere to save to (#344).
                    Button("Save to a new event") { saveToNewEvent(model) }
                        .buttonStyle(TEButtonStyle(kind: .accent))
                        .disabled(!model.hasSomethingToSave)
                        .accessibilityIdentifier("reviewSaveToNewEvent")
                } else {
                    Button(model.isSaving ? "Saving…" : model.saveTitle) {
                        if model.forNewEvent {
                            // Nothing to post onto yet: the same drafts `save()` would
                            // send go to the form, which sends them once the event exists.
                            router?.stagedSessions += model.stagedDrafts()
                            model.stageClips()
                            model.stageHeartRate()
                            Haptics.confirm()
                            if let onFinish { onFinish() } else { dismiss() }
                            return
                        }
                        Task {
                            if await model.save() { dismiss() }
                        }
                    }
                    .buttonStyle(TEButtonStyle(kind: .accent))
                    .disabled(!model.canSave)
                    .accessibilityIdentifier("reviewSave")
                }
            }
        }
    }
}

/// A card's track question (NS-57): the candidates as choices, and a name to
/// type — the web's select-plus-input, inline on the card.
private struct GroupTrackPicker: View {
    let group: TrackLocate.Group
    let onChoose: (String) -> Void

    @State private var name = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(group.candidates.enumerated()), id: \.offset) { _, candidate in
                Button(candidate.name) { onChoose(candidate.name) }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
            }
            HStack {
                TextField(group.candidates.isEmpty ? "Name this track" : "Another track…", text: $name)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("groupName:\(group.key)")
                Button("Use") { onChoose(name) }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                    .accessibilityIdentifier("groupNameUse:\(group.key)")
            }
        }
    }
}

/// One thing being reviewed: a recording, or one clip out of an import.
struct ReviewItem: Identifiable {
    let id: UUID
    /// The file's name. Empty for a phone recording, which has no file.
    var file: String
    var parsed: ParsedTelemetry?
    /// Why this clip yielded nothing.
    var error: String?
    /// Whether it gets saved as a session.
    var include: Bool
    /// Whether the driver has changed `include` by hand. Until they do, a line
    /// pick that produces laps re-checks the clip — the web app's rule, where a
    /// disabled checkbox defaults back to checked once there is something to save.
    var includeTouched = false
    var label: String
    /// The video, kept readable until save or discard, for the best-lap cut
    /// (NS-45). Nil for a recording and for a logger file.
    var source: ClipSource?
    var fileBytes: Int?
    /// The event this item's session was saved onto, in a grouped review
    /// (NS-57): a saved item leaves the cards, and a retry never posts it twice.
    var savedTo: Int?
    /// The event created for this item's group on an attempt whose session
    /// then failed (NS-57), so a retry posts onto it rather than making a second.
    var eventId: Int?
}

/// The review screen's state: the picked line, the laps it yields, and the save.
@MainActor
@Observable
final class ReviewModel {
    private let api: APIClient
    /// nil for an import — only a live recording has a checkpoint to keep, and
    /// only it can be discarded.
    private let recorder: RecordingController?
    private let source: ReviewScreen.Source
    private let preferredEventId: Int?
    /// See `ReviewScreen.forNewEvent`: no event picker, no event fetch, and the
    /// drafts go to the form instead of the server.
    let forNewEvent: Bool
    /// An import with no event picked (NS-57): see `ReviewScreen.auto`.
    let auto: Bool
    /// The unit system the import summary and the notes line are written in —
    /// the account's, set by the screen. A note is text, so the top speed in it is
    /// written once, in the system chosen at import time, like the web's.
    var units: UnitSystem = Units.DEFAULT_UNITS
    /// The account's tier and lap-video storage, set by the screen from the
    /// cached `/me` — what `LapClips.clipOffer` decides the video row from.
    var entitlement: Entitlement?
    var clipStorage: ClipStorage?
    /// Where a saved import's best laps are cut and uploaded. Nil for a
    /// recording, which has no video.
    var clipUploader: ClipUploader?
    /// Where a saved session's clock goes, for heart rate (NS-63).
    var heart: HeartRateController?
    /// An import's clock is the car's, so the driver lines it up here first. Nil
    /// for a recording, and while heart rate is off.
    var heartImport: HeartRateImportModel?
    /// *Save best-lap video*: on every time a review opens (NS-45 — the
    /// default the driver asked for always holds, so it is never remembered
    /// as off).
    var saveVideo = true
    /// Best lap / Every lap (NS-50): Best lap every time a review opens, and
    /// never remembered, so nobody fills their storage by accident.
    private(set) var clipScope: LapClips.Scope = .best

    var items: [ReviewItem] = []

    /// The shared projection frame: one picked line applies to every trace in the
    /// batch, which only means anything if they are all projected the same way.
    private(set) var origin: Geo.Point?
    private(set) var pickTrace: [Geo.Projected] = []
    private(set) var pickedIndex: Int?
    /// Why the current pick yielded nothing, in the web app's words.
    private(set) var guidance: String?

    private(set) var events: [Event] = []
    /// Whether `events` is an answer, rather than the empty list it starts as.
    private(set) var eventsLoaded = false
    private(set) var loadFailure: String?
    var eventId: Int?
    var notes = ""
    private(set) var isSaving = false
    private(set) var saveError: String?

    // MARK: Grouped review state (NS-57)

    /// One start/finish picker of a grouped review: the files waiting for a
    /// line at one venue, in a projection frame of their own. `auto.js`'s `picker`.
    struct VenuePicker {
        var place: TrackLocate.Place?
        /// Indexes into `items`.
        var itemIndexes: [Int]
        var origin: Geo.Point
        var pickTrace: [Geo.Projected]
        var pickedIndex: Int?
        var gate: Geo.Gate?
        var guidance: String?
        /// The track whose known line timed these files (phase 3). Nil once the
        /// driver picks their own.
        var lineFrom: String?
    }

    struct SavedGroup {
        var eventId: Int
        var name: String
        var dates: String
    }

    /// What the matching reads: the driver's own tracks, the seeded catalog and
    /// the default car a new event starts on. Also read by an event's own
    /// review, for the line its track already has (phase 3).
    private var ownTracks: [TrackLocate.OwnTrack] = []
    private var catalog: [TrackLocate.CatalogRow] = []
    private var defaultCar: String?
    /// Whether the driver has picked a line by hand: a known line never replaces one.
    private var pickedByHand = false

    /// `TrackLocate.groupImports` over the items that have laps and aren't saved.
    private(set) var groups: [TrackLocate.Group] = []
    /// The driver's own answer per item index — a track name.
    private(set) var choices: [Int: String] = [:]
    /// Group keys whose track picker is open (*Change*).
    private(set) var editing: Set<String> = []
    private(set) var placesLoaded = false
    private(set) var placesFailure: String?
    private(set) var venuePickers: [VenuePicker] = []
    private(set) var groupErrors: [String: String] = [:]
    private(set) var savedGroups: [SavedGroup] = []
    /// The track whose known line timed an event's own review with no pick
    /// (phase 3), where `pickTrace` is the picker.
    private(set) var lineFrom: String?
    private var gate: Geo.Gate?
    /// The found line, for the picker to draw — nil once the driver taps their own.
    var knownGate: Geo.Gate? { lineFrom != nil ? gate : nil }

    init(
        api: APIClient,
        recorder: RecordingController?,
        source: ReviewScreen.Source,
        preferredEventId: Int? = nil,
        forNewEvent: Bool = false,
        auto: Bool = false
    ) {
        self.api = api
        self.recorder = recorder
        self.source = source
        self.preferredEventId = preferredEventId
        self.forNewEvent = forNewEvent
        self.auto = auto
    }

    // MARK: - Derived state

    var needsLinePick: Bool {
        !pickTrace.isEmpty
    }

    var pickerHint: String {
        let live = items.allSatisfy { $0.parsed?.kind == .live }
        let prefix = live
            ? "Your recording has a GPS trace"
            : "This footage has GPS data but no lap markers"
        return "\(prefix). Tap the trace where the start/finish line is — laps are timed each pass across it."
    }

    var saveTitle: String {
        if auto { return "Save \(saveableGroups.count) event\(saveableGroups.count == 1 ? "" : "s")" }
        if forNewEvent { return "Add to new event" }
        return selectedCount > 1 ? "Save \(selectedCount) sessions" : "Save session"
    }

    var canSave: Bool {
        if auto { return !saveableGroups.isEmpty && !isSaving }
        return selectedCount > 0 && (forNewEvent || eventId != nil) && !isSaving
    }

    /// Whether *Save to a new event* takes the save button's place (#344): the
    /// events came back and there are none. Not on a failed load — that is no
    /// answer about the logbook — and not for an import begun from the form,
    /// whose event is the one being typed.
    var offersNewEvent: Bool {
        !auto && !forNewEvent && eventsLoaded && events.isEmpty
    }

    var hasSomethingToSave: Bool {
        selectedCount > 0
    }

    private var selectedCount: Int {
        items.filter { $0.include && $0.savedTo == nil && !($0.parsed?.laps.isEmpty ?? true) }.count
    }

    // MARK: - Best-lap video (NS-45)

    private var clipItems: [LapClips.Item] {
        items.map { LapClips.Item(parsed: $0.parsed, include: $0.include && $0.savedTo == nil, fileBytes: $0.fileBytes) }
    }

    /// Which state the video row is in: Best lap's, since that is NS-45's row —
    /// locked, full (Every lap would be full too) or on.
    var clipOffer: LapClips.Offer {
        LapClips.clipOffer(clipItems, entitlement, clipStorage, .best)
    }

    /// Whether the row carries the Best lap / Every lap choice.
    var offersEveryLap: Bool {
        LapClips.offersEveryLap(clipItems)
    }

    /// Every lap alone would go over the storage: its choice is drawn disabled.
    var everyLapFull: Bool {
        offersEveryLap && clipOffer != .full
            && LapClips.clipOffer(clipItems, entitlement, clipStorage, .every) == .full
    }

    /// The scope a save uses: the pick, unless there is no choice or Every lap
    /// no longer fits (an item was ticked back in since it was picked).
    var effectiveClipScope: LapClips.Scope {
        offersEveryLap && !everyLapFull ? clipScope : .best
    }

    func pickClipScope(_ scope: LapClips.Scope) {
        if scope == .every && everyLapFull { return }
        clipScope = scope
    }

    /// The switch as drawn: off whenever storage is full.
    var savesVideo: Bool {
        clipOffer == .on && saveVideo
    }

    /// The row's sentences: the size, Wi-Fi and the coaches — or, full, why
    /// it's off.
    var clipOfferWords: String {
        if clipOffer == .full { return LapClips.clipFullText(clipStorage) }
        let note = LapClips.clipOfferNote(clipStorage)
        if effectiveClipScope == .every {
            let text = LapClips.everyLapOfferText(
                LapClips.reviewClipCount(clipItems, .every), LapClips.reviewClipBytes(clipItems, .every)
            )
            return [text, note].filter { !$0.isEmpty }.joined(separator: " ")
        }
        let estimates = items.compactMap { item -> Int? in
            guard item.include, let parsed = item.parsed, let c = LapClips.clipCandidate(parsed) else { return nil }
            return LapClips.estimateClipBytes(c.lap, item.fileBytes, parsed.durationS)
        }
        // "about N MB each": the typical clip of this review.
        let typical = estimates.isEmpty ? nil : estimates.reduce(0, +) / estimates.count
        return [LapClips.clipOfferText(typical), note].filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// The cuts for one item, when the switch is on: its best lap, or with
    /// Every lap (NS-50) each of a PDR's windowed laps, in lap order, each with
    /// its lap number.
    private func clipRequests(for item: ReviewItem) -> [ClipCutRequest] {
        guard savesVideo, item.include, let source = item.source, let parsed = item.parsed else { return [] }
        return LapClips.clipCandidates(parsed, effectiveClipScope).map {
            ClipCutRequest(source: source, lap: $0.lap, lapNum: $0.lapNum, durationS: parsed.durationS)
        }
    }

    /// For a review that hands its drafts to the New Event form: each clip waits
    /// with its draft until the form posts it.
    func stageClips() {
        guard let clipUploader else { return }
        for item in items {
            guard let parsed = item.parsed, !parsed.laps.isEmpty else { continue }
            let requests = clipRequests(for: item)
            guard !requests.isEmpty else { continue }
            clipUploader.stage(requests, for: sessionDraft(for: item, parsed))
        }
    }

    /// The laps on the clock, which is gone once the session is saved: a
    /// recording's by this phone's, an import's by its file's as the driver left it.
    /// Empty for an import with nothing found, or with *Add heart rate* off.
    private func heartWindows(_ index: Int) -> [HeartRate.Window] {
        guard let parsed = items[index].parsed else { return [] }
        if parsed.kind == .live {
            return HeartRateController.windows(parsed, startedAtMs: recorder?.recording?.startedAtMs)
        }
        return heartImport?.windows(index, of: heartSessions) ?? []
    }

    /// *Save to a new event*, and an import begun from the form: the clock waits
    /// with the draft, as a clip does.
    func stageHeartRate() {
        guard let heart else { return }
        for i in items.indices {
            guard let parsed = items[i].parsed, !parsed.laps.isEmpty else { continue }
            heart.stage(heartWindows(i), clockShiftMin: heartImport?.shift, for: sessionDraft(for: items[i], parsed))
        }
    }

    /// The files a save would post whose names say when they were recorded, each
    /// with its index in `items` as its id. The event is the one picked; with none,
    /// the file's own date stands.
    var heartSessions: [HeartRatePast.Session] {
        guard heartImport != nil else { return [] }
        let event = auto || forNewEvent ? nil : events.first { $0.id == eventId }
        return items.indices.compactMap { i in
            guard items[i].include, items[i].savedTo == nil, let parsed = items[i].parsed, !parsed.laps.isEmpty,
                  let starts = Self.lapStarts(parsed), let recorded = HeartRatePast.clock(items[i].file)
            else { return nil }
            return HeartRatePast.Session(
                id: i, eventId: event?.id ?? 0, trackName: event?.trackName ?? "", startDate: event?.startDate ?? recorded.date,
                days: event.map { Int($0.days.rounded(.up)) } ?? 1, file: items[i].file, recorded: recorded,
                laps: parsed.laps.indices.map { n in
                    .init(lapNum: n + 1, timeMs: parsed.laps[n].timeMs, startMs: n < starts.count ? starts[n] : nil)
                }
            )
        }
    }

    func bestLapMs(_ item: ReviewItem) -> Int? {
        item.parsed?.laps.map(\.timeMs).min()
    }

    /// Does this clip's best beat the event's existing best? Drives the chip and
    /// the celebratory haptic.
    func isPersonalBest(_ item: ReviewItem) -> Bool {
        guard let best = bestLapMs(item), let eventId,
              let event = events.first(where: { $0.id == eventId })
        else { return false }
        guard let previous = event.bestMs else { return true }
        return best < previous
    }

    /// "2026-06-20 09:15:00 · 3 min" — a clip's own header line.
    func meta(for item: ReviewItem) -> String? {
        guard let parsed = item.parsed else { return nil }
        var parts: [String] = []
        if let date = parsed.date { parts.append(date) }
        if let time = parsed.time { parts.append(time) }
        parts.append("\(Int((parsed.durationS / 60).rounded())) min")
        return parts.joined(separator: " · ")
    }

    func metrics(for parsed: ParsedTelemetry) -> String? {
        let summary = Telemetry.metricsSummary(parsed, units)
        return summary.isEmpty ? nil : summary
    }

    func lapNote(for parsed: ParsedTelemetry) -> String? {
        let estCount = parsed.laps.filter(\.estimated).count
        let note = Telemetry.estimatedNote(parsed, estCount: estCount)
        return note.isEmpty ? nil : "~ = \(note)"
    }

    func noLapsHint(for parsed: ParsedTelemetry) -> String {
        if parsed.needsLine {
            return pickedIndex == nil
                ? "\(parsed.gps?.count ?? 0) GPS points — set the start/finish line above to time laps."
                : "No laps cross the picked line — try a different spot."
        }
        if parsed.kind == .pdr, parsed.beaconCount == 0 {
            return "No laps found — no beacons, and the telemetry shows no repeating lap pattern (pit/paddock footage?)."
        }
        return "No complete laps found (no start/finish crossings in telemetry)."
    }

    // MARK: - Loading

    func load() async {
        switch source {
        case .recording:
            if let parsed = recorder?.parsed()?.asTelemetry {
                items = [
                    ReviewItem(
                        id: UUID(),
                        file: "",
                        parsed: parsed,
                        error: nil,
                        include: true,
                        // "Recorded 14:32" — the same default the web app's review flow uses.
                        label: "Recorded \(parsed.time ?? "")"
                    )
                ]
            }
            eventId = recorder?.recording?.eventIdValue
        case .imported(let clips):
            items = clips.map { clip in
                ReviewItem(
                    id: clip.id,
                    file: clip.file,
                    parsed: clip.parsed,
                    error: clip.error,
                    include: !(clip.parsed?.laps.isEmpty ?? true),
                    label: clip.parsed.map { Telemetry.defaultLabel($0, file: clip.file) } ?? clip.file,
                    source: clip.source,
                    fileBytes: clip.fileBytes
                )
            }
            eventId = preferredEventId
        }
        if auto {
            buildVenuePickers()
            await loadPlaces()
            return
        }
        rebuildPickTrace()

        // No event list for a new-event import: there is nothing to pick from,
        // and the form underneath is the event.
        if forNewEvent { return }
        await reloadEvents()
    }

    /// The picker's events, newest first. Also run on coming back from
    /// *Save to a new event*'s form without finishing it.
    func reloadEvents() async {
        guard !forNewEvent else { return }
        do {
            events = try await api.events()
            // Newest first: a session being saved almost always belongs to the
            // most recent event.
            events.sort { $0.startDate > $1.startDate }
            if eventId == nil { eventId = events.first?.id }
            eventsLoaded = true
            loadFailure = nil
            // Something here is waiting for a line, and the event's track may
            // already have one. Best effort: without the tracks, the picker asks.
            if needsLinePick, gate == nil, !pickedByHand,
               let tracks = try? await api.tracks(), let rows = try? await api.catalog() {
                ownTracks = tracks.map(TrackLocate.OwnTrack.init)
                catalog = rows.map(TrackLocate.CatalogRow.init)
                applyEventLine()
            }
        } catch let error as APIError {
            loadFailure = "Couldn't load your events: \(error.message)"
        } catch {
            loadFailure = "Couldn't load your events: \(error.localizedDescription)"
        }
    }

    /// The trace the picker draws: the longest one still waiting for a line, in
    /// the batch's shared frame. `reduce` rather than `max(by:)` so ties keep the
    /// *first* candidate, as the JS does.
    private func rebuildPickTrace() {
        let candidates = items.compactMap(\.parsed).filter { $0.needsLine && !($0.gps ?? []).isEmpty }
        guard let first = candidates.first else {
            origin = nil
            pickTrace = []
            return
        }
        origin = first.gps?.first
        let longest = candidates.dropFirst().reduce(first) {
            ($1.gps?.count ?? 0) > ($0.gps?.count ?? 0) ? $1 : $0
        }
        guard let gps = longest.gps, let origin else {
            pickTrace = []
            return
        }
        pickTrace = Geo.projectTrace(gps, origin: Geo.Origin(lat: origin.lat, lon: origin.lon))
    }

    // MARK: - Picking

    /// Recompute every waiting clip's laps for a picked point.
    func pick(_ index: Int?) {
        pickedByHand = true
        lineFrom = nil
        pickedIndex = index
        guidance = nil
        guard let index, pickTrace.indices.contains(index) else {
            applyGate(nil)
            return
        }
        guard let gate = Geo.buildGate(pickTrace, idx: index) else {
            // The car wasn't moving there, so there's no direction of travel to
            // build a gate across.
            guidance = "The car was stationary here, so there's no line to cross — pick a spot where you were moving."
            Haptics.warn()
            applyGate(nil)
            return
        }
        applyGate(gate)
        if items.allSatisfy({ ($0.parsed?.laps ?? []).isEmpty }) {
            guidance = "No laps cross the picked line — try a different spot."
        }
    }

    private func applyGate(_ gate: Geo.Gate?) {
        self.gate = gate
        for i in items.indices {
            guard var parsed = items[i].parsed, parsed.needsLine else { continue }
            Telemetry.applyGate(&parsed, origin: origin, gate: gate)
            items[i].parsed = parsed
            // A clip that only just produced laps becomes includable, and a pick
            // that took them away must not stay checked — unless the driver has
            // already made that choice themselves.
            if !items[i].includeTouched { items[i].include = !parsed.laps.isEmpty }
        }
    }

    // MARK: - A known line on an event's own review (NS-57 phase 3)

    nonisolated static func knownLineHint(_ track: String) -> String {
        "Start/finish from your last session at \(track). Tap the trace to use a different line."
    }

    /// On an event whose track the driver has timed before, the line is known:
    /// the one their last session there used. Kept only when the laps it cuts
    /// are that track's; a tap on the map replaces it as always.
    private func applyEventLine() {
        guard !auto, !pickedByHand, gate == nil, needsLinePick, let origin,
              let event = events.first(where: { $0.id == eventId }),
              let track = ownTracks.first(where: { $0.id == event.trackId }),
              let known = TrackLocate.gateFromSf(track.geo?.sf, Geo.Origin(lat: origin.lat, lon: origin.lon))
        else { return }
        applyGate(known)
        let places: [TrackLocate.Place?] = items.map { item in
            guard let parsed = item.parsed, parsed.needsLine, !parsed.laps.isEmpty else { return nil }
            return TrackLocate.recordingPlace(parsed)
        }
        if TrackLocate.lineFits(track.id, places, ownTracks, catalog) {
            lineFrom = track.name
            guidance = nil
        } else {
            applyGate(nil)
        }
    }

    // MARK: - A grouped review: no event picked (NS-57)

    /// The groups a save would post: a track, and at least one included file.
    var saveableGroups: [TrackLocate.Group] {
        groups.filter { g in
            g.track != nil && g.itemIds.contains { items.indices.contains($0) && items[$0].include }
        }
    }

    var groupedHeadline: String {
        "\(items.count) file\(items.count == 1 ? "" : "s") · \(groups.count) event\(groups.count == 1 ? "" : "s") found"
    }

    /// Files that parsed but have no laps and no line to wait for.
    var emptyItems: [ReviewItem] {
        items.filter { item in
            guard item.error == nil, let parsed = item.parsed else { return false }
            return parsed.laps.isEmpty && !(parsed.needsLine && !(parsed.gps ?? []).isEmpty)
        }
    }

    func pendingItems(_ picker: VenuePicker) -> [ReviewItem] {
        picker.itemIndexes.compactMap { items.indices.contains($0) ? items[$0] : nil }
            .filter { ($0.parsed?.laps.isEmpty ?? true) && $0.savedTo == nil }
    }

    func venuePickerHint(_ index: Int) -> String {
        guard venuePickers.indices.contains(index) else { return "" }
        let picker = venuePickers[index]
        if let from = picker.lineFrom { return Self.knownLineHint(from) }
        if let guidance = picker.guidance { return guidance }
        if picker.gate != nil {
            return pendingItems(picker).isEmpty
                ? "Line set — tap the trace again to adjust it."
                : "No laps cross the picked line in every file — tap a different spot to adjust it."
        }
        let n = picker.itemIndexes.count
        return "\(n) file\(n == 1 ? " has" : "s have") GPS data but no lap markers. "
            + "Tap the trace where the start/finish line is; laps are timed each pass across it."
    }

    /// "New event at a new track · 2 sessions · 9 laps · best 2:01.24"
    func groupLine(_ group: TrackLocate.Group) -> String {
        let files = group.itemIds.compactMap { items.indices.contains($0) ? items[$0] : nil }
        let laps = files.flatMap { $0.parsed?.laps ?? [] }
        let place: String
        if group.eventId != nil {
            place = "Adds to your event on \(EventDates.fmtDate(group.start))"
        } else if let track = group.track {
            place = "New event" + (track.source == .own ? "" : " at a new track")
        } else if group.venueOnly {
            place = "This lap doesn't fit a layout we know here — pick the track if it is one of these, or name the layout you drove."
        } else if !group.candidates.isEmpty {
            place = "More than one track could be here — pick the one you drove."
        } else {
            place = "No track we know is here. Name it once and it is recognised next time."
        }
        var parts = [
            place,
            "\(files.count) session\(files.count == 1 ? "" : "s")",
            "\(laps.count) lap\(laps.count == 1 ? "" : "s")",
        ]
        if let best = laps.map(\.timeMs).min() { parts.append("best \(LapTime.fmtMs(best))") }
        return parts.joined(separator: " · ")
    }

    /// "2026-06-20 · 09:15:00 · 5 laps" — a file's own line on its card.
    func fileLine(_ parsed: ParsedTelemetry) -> String {
        var parts: [String] = []
        if let date = parsed.date { parts.append(date) }
        if let time = parsed.time { parts.append(time) }
        parts.append("\(parsed.laps.count) lap\(parsed.laps.count == 1 ? "" : "s")")
        return parts.joined(separator: " · ")
    }

    func setInclude(_ index: Int, _ include: Bool) {
        guard items.indices.contains(index) else { return }
        items[index].include = include
        items[index].includeTouched = true
    }

    /// One picker per venue with files waiting for a line.
    private func buildVenuePickers() {
        var pickers: [VenuePicker] = []
        for i in items.indices {
            guard let parsed = items[i].parsed, parsed.needsLine, let gps = parsed.gps, let first = gps.first else { continue }
            let place = TrackLocate.recordingPlace(trace: nil, geo: nil, gps: gps)
            var at: Int?
            if let place {
                at = pickers.firstIndex { p in
                    guard let other = p.place else { return false }
                    return TrackLocate.distanceM(other, place) <= TrackLocate.VENUE_RADIUS_M
                }
            }
            if let at {
                pickers[at].itemIndexes.append(i)
            } else {
                pickers.append(VenuePicker(place: place, itemIndexes: [i], origin: first, pickTrace: []))
            }
        }
        for n in pickers.indices {
            var longest: [Geo.Point] = []
            for i in pickers[n].itemIndexes {
                let gps = items[i].parsed?.gps ?? []
                if gps.count > longest.count { longest = gps }
            }
            let origin = pickers[n].origin
            pickers[n].pickTrace = Geo.projectTrace(longest, origin: Geo.Origin(lat: origin.lat, lon: origin.lon))
        }
        venuePickers = pickers
    }

    /// The tracks, the catalog, the events and the default car, then the cards.
    func loadPlaces() async {
        guard auto else { return }
        do {
            let tracks = try await api.tracks()
            let rows = try await api.catalog()
            events = try await api.events()
            ownTracks = tracks.map(TrackLocate.OwnTrack.init)
            catalog = rows.map(TrackLocate.CatalogRow.init)
            // A default car is a convenience; not having one is not a failure.
            defaultCar = (try? await api.vehicles())?.first(where: \.isDefault)?.name
            eventsLoaded = true
            placesLoaded = true
            placesFailure = nil
        } catch let error as APIError {
            placesFailure = "Couldn't load your tracks: \(error.message)"
            return
        } catch {
            placesFailure = "Couldn't load your tracks: \(error.localizedDescription)"
            return
        }
        // A venue the driver has been to already has a line (phase 3).
        for n in venuePickers.indices { applyKnownLine(n) }
        regroup()
    }

    /// `TrackLocate.groupImports` over what is left to save.
    private func regroup() {
        guard auto, placesLoaded else { return }
        var located: [TrackLocate.Item] = []
        for i in items.indices {
            guard let parsed = items[i].parsed, !parsed.laps.isEmpty, items[i].savedTo == nil else { continue }
            let place = TrackLocate.recordingPlace(parsed)
            located.append(TrackLocate.Item(
                id: i, date: parsed.date, time: parsed.time, place: place,
                located: TrackLocate.locateTrack(place, ownTracks, catalog)
            ))
        }
        groups = TrackLocate.groupImports(
            located,
            events.map(TrackLocate.EventRow.init),
            choices: choices,
            ownTracks: ownTracks,
            today: RemoteRecording.localTodayIso()
        )
    }

    /// Recompute one venue's files for a gate; nil clears their laps.
    private func applyVenueGate(_ pickerIndex: Int, _ gate: Geo.Gate?) {
        let picker = venuePickers[pickerIndex]
        for i in picker.itemIndexes {
            guard items.indices.contains(i), var parsed = items[i].parsed, items[i].savedTo == nil else { continue }
            Telemetry.applyGate(&parsed, origin: picker.origin, gate: gate)
            items[i].parsed = parsed
            if !items[i].includeTouched { items[i].include = !parsed.laps.isEmpty }
        }
        venuePickers[pickerIndex].gate = gate
    }

    /// Time a venue's files from a line the driver already has there, keeping
    /// the first whose laps turn out to be that track's. Leaves the picker as
    /// it was — no line, no laps — when none fits.
    private func applyKnownLine(_ pickerIndex: Int) {
        let picker = venuePickers[pickerIndex]
        guard picker.pickedIndex == nil else { return }
        let origin = Geo.Origin(lat: picker.origin.lat, lon: picker.origin.lon)
        for line in TrackLocate.knownLines(picker.place, ownTracks) {
            guard let known = TrackLocate.gateFromSf(line.sf, origin) else { continue }
            applyVenueGate(pickerIndex, known)
            let places: [TrackLocate.Place?] = picker.itemIndexes.map { i in
                guard let parsed = items[i].parsed, !parsed.laps.isEmpty else { return nil }
                return TrackLocate.recordingPlace(parsed)
            }
            if TrackLocate.lineFits(line.id, places, ownTracks, catalog) {
                venuePickers[pickerIndex].lineFrom = line.name
                return
            }
        }
        applyVenueGate(pickerIndex, nil)
    }

    /// A tap on a venue's trace: its line, and its files' laps, at once.
    func pickVenue(_ pickerIndex: Int, _ index: Int?) {
        guard venuePickers.indices.contains(pickerIndex) else { return }
        venuePickers[pickerIndex].pickedIndex = index
        venuePickers[pickerIndex].lineFrom = nil
        venuePickers[pickerIndex].guidance = nil
        let picker = venuePickers[pickerIndex]
        if let index, picker.pickTrace.indices.contains(index) {
            if let picked = Geo.buildGate(picker.pickTrace, idx: index) {
                applyVenueGate(pickerIndex, picked)
            } else {
                venuePickers[pickerIndex].guidance =
                    "The car was stationary here, so there's no line to cross — pick a spot where you were moving."
                Haptics.warn()
                applyVenueGate(pickerIndex, nil)
            }
        } else {
            applyVenueGate(pickerIndex, nil)
        }
        regroup()
    }

    /// The driver names a group's track. An unanswered place is answered once:
    /// every other date at the same place takes the name too (a group's key is
    /// "<track or place>@<date>").
    func chooseTrack(_ groupKey: String, _ name: String) {
        let chosen = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !chosen.isEmpty, let group = groups.first(where: { $0.key == groupKey }) else { return }
        let place = Self.placeKey(groupKey)
        let same = group.track != nil ? [group] : groups.filter { $0.track == nil && Self.placeKey($0.key) == place }
        for g in same {
            for i in g.itemIds { choices[i] = chosen }
        }
        editing.remove(groupKey)
        groupErrors[groupKey] = nil
        regroup()
    }

    /// A group key without its "@<date>".
    private static func placeKey(_ key: String) -> String {
        guard let at = key.lastIndex(of: "@") else { return key }
        return String(key[..<at])
    }

    /// *Change* on a card: open its track picker.
    func editGroup(_ groupKey: String) {
        editing.insert(groupKey)
    }

    /// Saves a grouped review: per group, `POST /events` (unless it joins one)
    /// and then each included session — the New Event form's order, so it
    /// queues offline the same way. A group that fails keeps its card and the
    /// server's message; the others still save. True once nothing with laps is
    /// left unsaved.
    func saveGroups() async -> Bool {
        let saving = saveableGroups
        guard !saving.isEmpty else { return false }
        isSaving = true
        saveError = nil
        defer { isSaving = false }

        for g in saving {
            let indexes = g.itemIds.filter { items.indices.contains($0) && items[$0].include }
            guard !indexes.isEmpty, let track = g.track else { continue }
            do {
                // A group whose event was created on an earlier, failed attempt
                // posts its remaining sessions onto that event.
                var target = g.eventId ?? indexes.compactMap { items[$0].eventId }.first
                if target == nil, let body = TrackLocate.eventBodyFor(g, defaultCar) {
                    let created = try await api.createEvent(body)
                    target = created
                    for i in g.itemIds where items.indices.contains(i) { items[i].eventId = created }
                }
                guard let eventId = target else { continue }
                for i in indexes {
                    let item = items[i]
                    guard let parsed = item.parsed else { continue }
                    let sessionId = try await api.createSession(eventId: eventId, sessionDraft(for: item, parsed))
                    for request in clipRequests(for: item) {
                        clipUploader?.cutAndQueue(request, sessionId: sessionId)
                    }
                    heart?.sessionSaved(id: sessionId, windows: heartWindows(i), clockShiftMin: heartImport?.shift)
                    items[i].savedTo = eventId
                }
                groupErrors[g.key] = nil
                savedGroups.append(SavedGroup(
                    eventId: eventId, name: track.name, dates: TrackLocate.groupDatesText(g) { EventDates.fmtDate($0) }
                ))
            } catch let error as APIError {
                groupErrors[g.key] = error.message
            } catch {
                groupErrors[g.key] = error.localizedDescription
            }
        }
        regroup()
        let left = items.contains { $0.include && $0.savedTo == nil && !($0.parsed?.laps.isEmpty ?? true) }
        if !left && groups.isEmpty {
            Haptics.confirm()
            return true
        }
        if !groupErrors.isEmpty { Haptics.warn() }
        return false
    }

    // MARK: - Saving

    /// The included items as the bodies of `POST /events/:id/sessions`, in
    /// order. What `save()` posts, and what a new-event import hands to the form.
    func stagedDrafts() -> [SessionDraft] {
        items.compactMap { item in
            guard item.include, let parsed = item.parsed, !parsed.laps.isEmpty else { return nil }
            return sessionDraft(for: item, parsed)
        }
    }

    /// The local date each of `stagedDrafts()` was recorded on, as its card
    /// shows it — nil where the source carried none. What *Save to a new
    /// event* dates the form from.
    func stagedDates() -> [String?] {
        items.compactMap { item in
            guard item.include, let parsed = item.parsed, !parsed.laps.isEmpty else { return nil }
            return .some(parsed.date)
        }
    }

    /// How far into an imported file each lap began, so heart rate can be looked
    /// for later (NS-63). A phone recording's own clock never leaves the phone.
    static func lapStarts(_ parsed: ParsedTelemetry) -> [Int?]? {
        guard parsed.kind != .live else { return nil }
        return HeartRate.lapStarts(parsed.laps.map { .init(timeMs: $0.timeMs, startT: $0.startT, endT: $0.endT) })
    }

    /// One reviewed item as the body of `POST /events/:id/sessions`.
    private func sessionDraft(for item: ReviewItem, _ parsed: ParsedTelemetry) -> SessionDraft {
        let label = item.label.trimmingCharacters(in: .whitespaces)
        return SessionDraft(
            label: label.isEmpty ? nil : label,
            notes: notesFor(item, parsed),
            laps: parsed.laps.map(\.timeMs),
            // The best lap's downsampled polyline, drawn as the racing line on
            // the event page, plus the per-lap channel arrays the lap overlay
            // (NS-23) draws. Both are produced by the same pick that timed the
            // laps, so neither needs recomputing here.
            trace: parsed.bestLapTrace,
            // Where that line lies (NS-53), so it can open on a real map.
            traceGeo: parsed.traceGeo,
            channels: parsed.lapChannels,
            lapStarts: Self.lapStarts(parsed)
        )
    }

    /// `POST /events/:id/sessions` per included clip. Keeps a recording on any
    /// failure — it is only forgotten once the server has it.
    func save() async -> Bool {
        guard let eventId else { return false }
        let selected = items.indices.filter { items[$0].include && !(items[$0].parsed?.laps.isEmpty ?? true) }
        guard !selected.isEmpty else { return false }

        isSaving = true
        saveError = nil
        defer { isSaving = false }

        let personalBest = selected.contains { isPersonalBest(items[$0]) }
        for i in selected {
            let item = items[i]
            guard let parsed = item.parsed else { continue }
            let draft = sessionDraft(for: item, parsed)
            do {
                let sessionId = try await api.createSession(eventId: eventId, draft)
                // The session is saved; its lap clips are cut and uploaded behind
                // it, never holding the save up. A temp id (saved offline) waits
                // in the clip queue for the offline queue to flush it.
                for request in clipRequests(for: item) {
                    clipUploader?.cutAndQueue(request, sessionId: sessionId)
                }
                // Heart rate is looked for behind the save too, and does nothing
                // at all with its switch off (NS-63).
                heart?.sessionSaved(id: sessionId, windows: heartWindows(i), clockShiftMin: heartImport?.shift)
            } catch let error as APIError {
                saveError = error.message
                Haptics.warn()
                return false
            } catch {
                saveError = error.localizedDescription
                Haptics.warn()
                return false
            }
        }
        // Only now is the recording safe to forget.
        recorder?.finishSaving()
        if personalBest { Haptics.personalBest() } else { Haptics.confirm() }
        return true
    }

    /// A recording's notes are whatever the driver typed; an import's are the line
    /// the web importer writes, so the same file reads identically either way.
    private func notesFor(_ item: ReviewItem, _ parsed: ParsedTelemetry) -> String? {
        if parsed.kind == .live {
            let typed = notes.trimmingCharacters(in: .whitespaces)
            return typed.isEmpty ? nil : typed
        }
        return Telemetry.importNotes(parsed, file: item.file, units: units)
    }
}
