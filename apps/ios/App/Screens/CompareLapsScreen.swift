import SwiftUI
import TrackEvolutionKit

/// Compare any two laps with telemetry at one track — different sessions, events,
/// even years apart (#165). `viewLapCompare` in `public/app.js` is the reference:
/// the same "current me vs best me" default picks, head-to-head numbers and
/// length-mismatch warning, with the maths in the Kit's `CompareLaps`, pinned to
/// the web implementation by `contracts/logic/compare-laps.json`.
///
/// Presented as a sheet from the track screen, like the event page's channel
/// graphs and for the same reason: the stacked charts want the full height.
struct CompareLapsScreen: View {
    let trackId: Int
    /// The track's name, for "Add an event" here when it has nothing to compare.
    var trackName: String?
    /// The two laps to open on instead of the default picks — a Corners row's
    /// *Compare these laps* (NS-59). Laps the picker does not hold leave the
    /// defaults standing.
    var preselect: CornerTrendCard.ComparePick?
    /// Leaves for another screen — the container closes itself first, since this
    /// is a sheet or a column. nil hides the empty state's action.
    var onNavigate: ((Route) -> Void)?

    @Environment(AuthController.self) private var auth
    /// Whose logbook: the student's in a coach's view (NS-38), which decides both
    /// where the reads go and whose tier the channel panel opens by.
    @Environment(\.logbookOwner) private var owner
    @Environment(SyncModeStore.self) private var syncMode
    @Environment(\.layout) private var layout
    @State private var model: CompareLapsModel?
    @State private var stage: LapStageModel?
    /// The picked pair's share sheet (NS-56) or the AI Coach on it (#320) —
    /// this view's one modal presentation; the stage's full-bleed cover is
    /// `LapStageView`'s own.
    @State private var modal: Modal?

    private enum Modal: Identifiable {
        case share(ItemShareTarget)
        case aiCoach(AICoachConversation)

        var id: String {
            switch self {
            case .share(let target): "share-\(target.id)"
            case .aiCoach: "ai-coach"
            }
        }
    }

    var body: some View {
        TELoadable(state: model?.state ?? .loading, retry: { await model?.load() }) {
            if let model {
                content(model)
            }
        }
        .background(Color(.bgPage))
        .sheet(item: $modal) { modal in
            switch modal {
            case .share(let target): ItemShareSheet(target: target)
            case .aiCoach(let conversation): AICoachSheet(conversation: conversation)
            }
        }
        .task {
            if model == nil {
                let api = auth.api.scoped(to: owner)
                let model = CompareLapsModel(api: api, trackId: trackId, preselect: preselect)
                self.model = model
                stage = LapStageModel(mode: syncMode.mode, store: syncMode) { clip in
                    try await api.clipURL(id: clip.id).url
                }
                await model.load()
            }
        }
        // The stage's tabletop shape (NS-51) on a half-open Duo.
        .publishingFoldGeometry()
    }

    private var playsVideo: Bool {
        Entitlement.canSaveLapVideo(owner.channelEntitlement(viewer: auth.entitlement))
    }

    private struct StageKey: Hashable {
        var selA: Int
        var selB: Int
        var clipA: LapClip?
        var clipB: LapClip?
        var playsVideo: Bool
    }

    /// The pair on the stage: A and B are the picks, on the aligned grid.
    private func stageInputs(_ pair: CompareLapsModel.Pair) -> [StageSideInput] {
        let best = min(pair.laps[0].timeMs, pair.laps[1].timeMs)
        return pair.aligned.laps.indices.prefix(2).map { i in
            StageSideInput(
                key: i == 0 ? .A : .B, entry: pair.aligned.laps[i], dStepM: pair.aligned.dStepM,
                clip: playsVideo ? (i == 0 ? pair.clipA : pair.clipB) : nil, chIdx: i,
                lapNum: pair.laps[i].lapNum, timeMs: pair.laps[i].timeMs, isBest: pair.laps[i].timeMs == best
            )
        }
    }

    @ViewBuilder
    private func content(_ model: CompareLapsModel) -> some View {
        if let pair = model.pair, let stage {
            // Pickers, then the stage (A and B are the picks), then the
            // head-to-head and the panel — the head-to-head after the charts on
            // a phone, where the stage already pins the top of the screen.
            let phone = layout.contentWidth < StageLayout.MEDIUM_MIN
            LapStageView(model: stage, compare: true) {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Compare two laps")
                        .teStyle(.h1)
                        .foregroundStyle(Color(.textStrong))
                    picker("Lap A", selection: model.selA, color: Color(.chartLine), model) { model.pick(a: $0) }
                    picker("Lap B", selection: model.selB, color: Color(.chartLineB), model) { model.pick(b: $0) }
                    // Share the picked pair, A against B (NS-56). Never for a
                    // coach's read-only view, nor for a lap not yet synced.
                    if !owner.isReadOnly, let target = model.shareTarget {
                        Button {
                            stage.pause(announce: false)
                            modal = .share(target)
                        } label: {
                            Label("Share…", systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(TEButtonStyle(kind: .quiet))
                        .accessibilityIdentifier("shareCompare")
                    }
                    // *Explain the difference* (#320): both laps, A the
                    // reference. Your own logbook only, and only for laps the
                    // server knows by id.
                    if !owner.isReadOnly, let launch = model.aiCoachLaunch(api: auth.api) {
                        AICoachButton(entry: .compare) {
                            stage.pause(announce: false)
                            modal = .aiCoach(AICoachConversation(
                                launch: launch, api: auth.api, store: auth.aiCoach, entitlement: auth.entitlement,
                                onUnauthorized: { [auth] in auth.handleUnauthorized() }
                            ))
                        }
                    }
                    if pair.mismatch > CompareLaps.LENGTH_MISMATCH_WARN {
                        Text("⚠️ These laps cover driven distances \(Int((pair.mismatch * 100).rounded()))% apart — likely a different layout or start/finish line.")
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textMuted))
                    }
                }
            } content: {
                VStack(alignment: .leading, spacing: 14) {
                    if !phone { CompareHeadToHead(pair: pair) }
                    Text("Delta shows where time is gained or lost; the channels show why. Tap a chart to move the videos.")
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textFaint))
                    LapChannelPanel(
                        channels: pair.aligned, laps: pair.laps, preselect: [0, 1],
                        playhead: stage.playhead, onSeek: { stage.seek(toGridA: $0) }
                    )
                    // Recreate the panel when the picks change: its highlight
                    // selection is @State seeded on appear, and a stale selection
                    // against new channel data would highlight the wrong laps.
                    .id("\(model.selA)-\(model.selB)")
                    if phone { CompareHeadToHead(pair: pair) }
                }
            }
            .task(id: StageKey(selA: model.selA, selB: model.selB, clipA: pair.clipA, clipB: pair.clipB, playsVideo: playsVideo)) {
                stage.configure(stageInputs(pair), trace: pair.trace, corners: Corners.sessionCorners(pair.aligned))
            }
        } else {
            TEPage {
                Text("Compare two laps")
                    .teStyle(.h1)
                    .foregroundStyle(Color(.textStrong))
                TEEmpty(
                    "Comparing needs two laps with telemetry here — import or record a session.",
                    action: owner.isReadOnly ? nil : noTelemetryAction(model)
                )
            }
        }
    }

    /// The next step when there is nothing to compare (#342): import into the
    /// event that day belongs to, or — nothing here has happened yet — add one.
    private func noTelemetryAction(_ model: CompareLapsModel) -> TEEmpty.Action? {
        guard let onNavigate else { return nil }
        if let target = EventDates.importTargetEvent(model.events, today: EventDates.todayISO(), startDate: \.startDate) {
            return TEEmpty.Action("Import a session") { onNavigate(.importVideo(eventId: target.id, incoming: nil)) }
        }
        return TEEmpty.Action("Add an event") { onNavigate(.eventForm(.new(presetTrack: trackName))) }
    }

    // MARK: - Lap pickers

    private func picker(
        _ label: String, selection: Int, color: Color, _ model: CompareLapsModel, set: @escaping (Int) -> Void
    ) -> some View {
        HStack(spacing: 8) {
            Circle()
                .fill(color)
                .frame(width: 10, height: 10)
            Menu {
                ForEach(model.rows.indices, id: \.self) { index in
                    Button {
                        set(index)
                    } label: {
                        if index == selection {
                            Label(model.pickLabel(index), systemImage: "checkmark")
                        } else {
                            Text(model.pickLabel(index))
                        }
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Text(model.pickLabel(selection))
                        .teStyle(.bodyStrong)
                        .foregroundStyle(Color(.textStrong))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(Color(.textFaint))
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(Color(.surfaceRaised), in: .rect(cornerRadius: TERadius.sm))
                .overlay(
                    RoundedRectangle(cornerRadius: TERadius.sm)
                        .strokeBorder(Color(.borderHairline), lineWidth: 1)
                )
            }
            .accessibilityLabel("\(label): \(model.pickLabel(selection))")
        }
    }
}

/// The two laps' numbers side by side — lap time, speeds, RPM, lateral G and
/// the throttle / brake shares — with the delta, B against A. Its own view so
/// the track's compare and a shared comparison (NS-56, `SharedCompareScreen`)
/// draw one table rather than two copies.
struct CompareHeadToHead: View {
    let pair: CompareLapsModel.Pair

    @Environment(AuthController.self) private var auth

    var body: some View {
        TECard {
            VStack(spacing: 0) {
                statRow("Lap time", fmt: { LapTime.fmtMs($0.timeMs) }, delta: deltaMs(pair), pair)
                divider()
                metric("Top speed", pair, \.topSpeedKph, mph, deltaFmt: mphDelta)
                divider()
                metric("Min speed", pair, \.minSpeedKph, mph, deltaFmt: mphDelta)
                divider()
                metric("Avg speed", pair, \.avgSpeedKph, mph, deltaFmt: mphDelta)
                divider()
                metric("Max RPM", pair, \.maxRpm, { "\(Int($0.rounded()))" }, deltaFmt: { signed($0, "\(Int(abs($0).rounded()))") })
                divider()
                metric("Max lateral G", pair, \.maxLatG, { String(format: "%.2f", $0) }, deltaFmt: { signed($0, String(format: "%.2f", abs($0))) })
                divider()
                metric("Full throttle", pair, \.fullThrottlePct, { "\(Int($0.rounded()))% of lap" }, deltaFmt: ppDelta)
                divider()
                metric("On the brakes", pair, \.brakingPct, { "\(Int($0.rounded()))% of lap" }, deltaFmt: ppDelta)
            }
        }
    }

    private func divider() -> some View {
        Divider().overlay(Color(.borderHairline))
    }

    private func statRow(
        _ label: String, fmt: (CompareLaps.Metrics) -> String, delta: String?, _ pair: CompareLapsModel.Pair
    ) -> some View {
        HStack(spacing: 8) {
            Text(label)
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
            Spacer(minLength: 8)
            Text(fmt(pair.metricsA))
                .teStyle(.lapTime)
                .foregroundStyle(Color(.textStrong))
            Text(fmt(pair.metricsB))
                .teStyle(.lapTime)
                .foregroundStyle(Color(.textStrong))
            Text(delta ?? "—")
                .teStyle(.lapTime)
                .foregroundStyle(Color(.textMuted))
                .frame(minWidth: 56, alignment: .trailing)
        }
        .padding(.vertical, 8)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(label): lap A \(fmt(pair.metricsA)), lap B \(fmt(pair.metricsB)), delta \(delta ?? "none")")
    }

    private func metric(
        _ label: String,
        _ pair: CompareLapsModel.Pair,
        _ key: KeyPath<CompareLaps.Metrics, Double?>,
        _ fmt: (Double) -> String,
        deltaFmt: (Double) -> String
    ) -> some View {
        let a = pair.metricsA[keyPath: key]
        let b = pair.metricsB[keyPath: key]
        let delta = (a != nil && b != nil) ? deltaFmt(b! - a!) : nil
        return statRow(
            label,
            fmt: { $0[keyPath: key].map(fmt) ?? "—" },
            delta: delta,
            pair
        )
    }

    private func deltaMs(_ pair: CompareLapsModel.Pair) -> String {
        LapTime.fmtDelta(pair.metricsB.timeMs - pair.metricsA.timeMs)
    }

    private func mph(_ kph: Double) -> String {
        Units.fmtSpeedKph(kph, auth.units)
    }

    private func mphDelta(_ kph: Double) -> String {
        signed(kph, Units.fmtSpeedKph(abs(kph), auth.units))
    }

    private func ppDelta(_ d: Double) -> String {
        signed(d, String(format: "%.1fpp", abs(d)))
    }

    /// The sign is the message, so it is always shown.
    private func signed(_ value: Double, _ magnitude: String) -> String {
        value < 0 ? "−\(magnitude)" : "+\(magnitude)"
    }
}

/// The compare screen's data: every event detail at the track with channel data,
/// flattened to pickable laps, and the currently selected pair.
@MainActor
@Observable
final class CompareLapsModel {
    private let api: APIClient
    let trackId: Int

    private(set) var state: LoadState = .loading
    private(set) var rows: [CompareLaps.Row] = []
    /// The track's events, for the empty state's next step.
    private(set) var events: [Event] = []
    /// `sessions.channels` by session id, so a picked row finds its entry.
    private var channelsBySession: [Int: SessionChannels] = [:]
    /// Each session's laps and best-lap trace, kept from the event details the
    /// rows were built from: a pick's real `Lap` carries its `clip` (NS-51),
    /// and side A's session trace is what the stage's map draws. `Row` is pinned
    /// and stays as it is.
    private var lapsBySession: [Int: [Lap]] = [:]
    private var traceBySession: [Int: [TracePoint]] = [:]

    /// Indexes into `rows` — seeded by `CompareLaps.defaultComparePicks`.
    var selA = 0
    var selB = 0

    /// Lap ids to seed the picks with, when both are in the picker (NS-59).
    private let preselect: CornerTrendCard.ComparePick?

    init(api: APIClient, trackId: Int, preselect: CornerTrendCard.ComparePick? = nil) {
        self.api = api
        self.trackId = trackId
        self.preselect = preselect
    }

    func load() async {
        do {
            let events = try await api.events(trackId: trackId)
            self.events = events
            var details: [EventDetail] = []
            for event in events where event.lapCount > 0 {
                details.append(try await api.event(id: event.id))
            }
            rows = CompareLaps.comparableLaps(details.map(CompareLaps.EventLaps.init(detail:)))
            channelsBySession = details.reduce(into: [:]) { acc, detail in
                for session in detail.sessions {
                    acc[session.id] = session.channels
                }
            }
            for session in details.flatMap(\.sessions) {
                lapsBySession[session.id] = session.laps
                traceBySession[session.id] = session.trace
            }
            if let picks = CompareLaps.defaultComparePicks(rows) {
                selA = picks.a
                selB = picks.b
            }
            // Asked for by lap id: A the latest visit's lap, B the one it is
            // measured against.
            if let preselect,
               let a = rows.firstIndex(where: { lapId($0) == preselect.a }),
               let b = rows.firstIndex(where: { lapId($0) == preselect.b }),
               a != b {
                selA = a
                selB = b
            }
            state = .ready
        } catch let error as APIError {
            state = .failed(error.message)
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    /// Picking the lap the other side already shows swaps the two instead of
    /// comparing a lap to itself — the web view's rule.
    func pick(a index: Int) {
        if index == selB { selB = selA }
        selA = index
    }

    func pick(b index: Int) {
        if index == selA { selA = selB }
        selB = index
    }

    /// "May 3, 2026 · Sat AM · Lap 2 — 1:30.480", trimmed to what the row has.
    func pickLabel(_ index: Int) -> String {
        guard rows.indices.contains(index) else { return "—" }
        let row = rows[index]
        let parts = [EventDates.fmtDate(row.date), row.sessionLabel, "Lap \(String(row.lapNum))"]
        return "\(parts.compactMap(\.self).joined(separator: " · ")) — \(LapTime.fmtMs(row.timeMs))"
    }

    /// Everything the view needs for the current pair, or nil when fewer than two
    /// laps have channel data.
    struct Pair {
        var aligned: SessionChannels
        /// Synthetic lap rows for the panel's chips: ids 0 and 1, the rows' own lap
        /// numbers, and the entries' times so `matchLapsToChannels` pairs them.
        var laps: [Lap]
        var metricsA: CompareLaps.Metrics
        var metricsB: CompareLaps.Metrics
        var mismatch: Double
        /// Each pick's clip, resolved by `(sessionId, lapNum)` — nil without one.
        var clipA: LapClip?
        var clipB: LapClip?
        /// Side A's session trace, for the stage's map.
        var trace: [TracePoint]?
    }

    private func clip(_ row: CompareLaps.Row) -> LapClip? {
        lapsBySession[row.sessionId]?.first { $0.lapNum == row.lapNum }?.clip
    }

    /// A pick's real lap id — `Row` is pinned and carries none — found the way
    /// its clip is.
    private func lapId(_ row: CompareLaps.Row) -> Int? {
        lapsBySession[row.sessionId]?.first { $0.lapNum == row.lapNum }?.id
    }

    /// What *Share…* shares (NS-56): the picked pair, A against B — nil without
    /// two different laps, or while either is still a temp id.
    var shareTarget: ItemShareTarget? {
        guard rows.indices.contains(selA), rows.indices.contains(selB), selA != selB,
              let a = lapId(rows[selA]), let b = lapId(rows[selB]), a != b
        else { return nil }
        let target = ItemShareTarget.compare(a: a, b: b)
        return target.hasTempId ? nil : target
    }

    /// The AI Coach's *Explain the difference* on the picked pair (#320), or nil
    /// without two different laps the server knows. A kept explanation goes to
    /// the notes of the more recent of the two laps' events — the day the
    /// driver is working from — read fresh, as the web does.
    func aiCoachLaunch(api: APIClient) -> AICoachLaunch? {
        guard rows.indices.contains(selA), rows.indices.contains(selB), selA != selB else { return nil }
        let (rowA, rowB) = (rows[selA], rows[selB])
        guard let context = AICoach.coachContext(
            .compare, .init(lapId: lapId(rowA), compareLapId: lapId(rowB), trackId: trackId)
        ) else { return nil }
        let target = rowB.date > rowA.date ? rowB.eventId : rowA.eventId
        return AICoachLaunch(
            entry: .compare, context: context,
            subtitle: "Lap \(rowA.lapNum) (\(LapTime.fmtMs(rowA.timeMs))) vs lap \(rowB.lapNum) (\(LapTime.fmtMs(rowB.timeMs)))"
        ) { reply in
            let event = try await api.event(id: target).event
            var patch = EventPatch()
            patch.notes = .set(AICoach.appendCoachNote(event.notes, reply, Date()))
            try await api.updateEvent(id: target, patch)
        }
    }

    var pair: Pair? {
        guard rows.count >= 2,
              rows.indices.contains(selA), rows.indices.contains(selB), selA != selB,
              let chanA = channelsBySession[rows[selA].sessionId],
              let chanB = channelsBySession[rows[selB].sessionId],
              chanA.laps.indices.contains(rows[selA].chIdx),
              chanB.laps.indices.contains(rows[selB].chIdx)
        else { return nil }
        let entryA = chanA.laps[rows[selA].chIdx]
        let entryB = chanB.laps[rows[selB].chIdx]
        let aligned = CompareLaps.alignLapPair(entryA, chanA.dStepM, entryB, chanB.dStepM)
        return Pair(
            aligned: aligned,
            laps: [
                Lap(id: 0, sessionId: rows[selA].sessionId, lapNum: rows[selA].lapNum, timeMs: entryA.timeMs),
                Lap(id: 1, sessionId: rows[selB].sessionId, lapNum: rows[selB].lapNum, timeMs: entryB.timeMs),
            ],
            metricsA: CompareLaps.lapMetrics(entryA),
            metricsB: CompareLaps.lapMetrics(entryB),
            mismatch: CompareLaps.lengthMismatchRatio(entryA, chanA.dStepM, entryB, chanB.dStepM),
            clipA: clip(rows[selA]),
            clipB: clip(rows[selB]),
            trace: traceBySession[rows[selA].sessionId].flatMap { $0.count >= 10 ? $0 : nil }
        )
    }
}
