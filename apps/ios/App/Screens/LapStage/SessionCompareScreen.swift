import SwiftUI
import TrackEvolutionKit

/// A session's laps against each other, on the two-sided lap stage (NS-51).
///
/// A pushed destination (`Route.sessionCompare`), Android's `SessionCompareScreen`:
/// the lap page's *Compare laps*, and the event page's below expanded width,
/// where it used to be a sheet — one fewer `.sheet` on a page that already
/// presents one. The stage's sides follow the panel's lit laps through
/// `VideoSync.stageSides`: A is the lap the view was opened for while it is
/// lit, else the most recently lit, and B the fastest other lit lap. With fewer
/// than two lit, the stage is one-sided.
struct SessionCompareScreen: View {
    let eventId: Int
    let sessionId: Int
    /// The lap the view was opened for, or nil for the session's own default.
    let lapId: Int?

    @Environment(AuthController.self) private var auth
    @Environment(\.logbookOwner) private var owner
    @Environment(AppRouter.self) private var router
    @Environment(SyncModeStore.self) private var syncMode
    @State private var model: EventModel?
    @State private var stage: LapStageModel?
    @State private var lit: [Int] = []
    /// The event's coach comments (NS-52), for the ◆ marks only — the thread
    /// itself is read on the lap page. Through the unscoped client.
    @State private var comments: CommentsModel?
    /// The lit pair's share sheet (NS-56) — this view's one modal presentation;
    /// the stage's full-bleed cover is `LapStageView`'s own.
    @State private var sharing: ItemShareTarget?

    /// The session, once it is loaded and has telemetry — what the page draws.
    private var comparable: (session: Session, channels: SessionChannels)? {
        guard let session = model?.detail?.sessions.first(where: { $0.id == sessionId }),
              let channels = session.channels, !channels.laps.isEmpty
        else { return nil }
        return (session, channels)
    }

    /// What *Share…* shares (NS-56): the first two lit laps, the first lit as A.
    /// Nil with fewer than two lit, or while either lap is still a temp id.
    static func shareTarget(session: Session, channels: SessionChannels, lit: [Int]) -> ItemShareTarget? {
        guard lit.count >= 2 else { return nil }
        let matched = ChannelGraphs.matchLapsToChannels(session.laps, channels.laps)
        let ids = lit.prefix(2).compactMap { chIdx in
            matched.first { $0.chIdx == chIdx && $0.hasChannels }?.lap.id
        }
        guard ids.count == 2, ids[0] != ids[1] else { return nil }
        let target = ItemShareTarget.compare(a: ids[0], b: ids[1])
        return target.hasTempId ? nil : target
    }

    private var litShareTarget: ItemShareTarget? {
        guard let comparable else { return nil }
        return Self.shareTarget(session: comparable.session, channels: comparable.channels, lit: lit)
    }

    var body: some View {
        TELoadable(state: model?.state ?? .loading, retry: { await model?.load() }) {
            if let model, let detail = model.detail {
                if let session = detail.sessions.first(where: { $0.id == sessionId }),
                   let channels = session.channels, !channels.laps.isEmpty, let stage {
                    content(session, channels, stage)
                } else {
                    TEPage {
                        TEEmpty("This session has no laps with telemetry to compare.")
                    }
                }
            }
        }
        .loadsHeartRate(model)
        .background(Color(.bgPage))
        .navigationTitle("Compare laps")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            // Offered wherever there is something to compare, and enabled once
            // two laps are lit. Never in a coach's read-only view.
            if !owner.isReadOnly, comparable != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        stage?.pause(announce: false)
                        sharing = litShareTarget
                    } label: {
                        Label("Share…", systemImage: "square.and.arrow.up")
                    }
                    .disabled(litShareTarget == nil)
                    .accessibilityIdentifier("shareCompare")
                    .accessibilityHint("Shares the first two lit laps, compared.")
                }
            }
        }
        .sheet(item: $sharing) { target in
            ItemShareSheet(target: target)
        }
        .task {
            if model == nil {
                // Held on the router, keyed by this page's route, so a resize
                // that rebuilds the page — an iPhone Duo opening sideways, a
                // rotation across 840 pt — finds the same models and the video
                // carries on (NS-51; `AppRouter.held`).
                let api = auth.api.scoped(to: owner)
                let route = owner.link(.sessionCompare(eventId: eventId, sessionId: sessionId, lapId: lapId))
                let model = router.held(route, "event") { EventModel(api: api, eventId: eventId) }
                self.model = model
                let stage = router.held(route, "stage") {
                    LapStageModel(mode: syncMode.mode, store: syncMode) { clip in
                        try await api.clipURL(id: clip.id).url
                    }
                }
                // A rebuilt page starts from the laps it had lit, not from
                // none: configuring the held stage with no sides would drop its
                // players before the panel reported the remembered laps, and the
                // video would stop and jump back to the run-up.
                if let remembered = stage.panelMemory.lit { lit = remembered }
                self.stage = stage
                comments = router.held(route, "comments") {
                    CommentsModel(api: auth.api, owner: owner, eventId: eventId, viewerId: auth.me?.user.id)
                }
                if model.detail == nil { await model.load() }
            }
            await comments?.load()
        }
    }

    private var pro: Bool { owner.canViewChannels(viewer: auth.entitlement) }

    private var playsVideo: Bool {
        Entitlement.canSaveLapVideo(owner.channelEntitlement(viewer: auth.entitlement))
    }

    private func content(_ session: Session, _ channels: SessionChannels, _ stage: LapStageModel) -> some View {
        let matched = ChannelGraphs.matchLapsToChannels(session.laps, channels.laps)
        let opened = lapId.flatMap { id in matched.first { $0.lap.id == id && $0.hasChannels }?.chIdx }
        return LapStageView(model: stage, compare: true) {
            VStack(alignment: .leading, spacing: 4) {
                Text(session.label ?? "Session")
                    .teStyle(.h2)
                    .foregroundStyle(Color(.textStrong))
                Text("Light laps to compare — the fastest lit lap is B. Tap a chart to move the videos there.")
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textFaint))
            }
        } content: {
            LapChannelPanel(
                channels: channels,
                laps: session.laps,
                preselect: Self.preselect(matched, opened: opened),
                pro: pro,
                playhead: stage.playhead,
                onSeek: { stage.seek(toGridA: $0) },
                onLitChange: { lit = $0 },
                memory: stage.panelMemory,
                commentMarks: comments?.panelMarks(session) ?? [],
                heart: HeartRate.heartTraces(session.laps, channels, model?.heart ?? [:])
            )
        }
        .task(id: StageKey(lit: lit, clips: session.laps.map(\.clip), playsVideo: playsVideo, pro: pro)) {
            // Nothing lit yet — the panel hasn't reported — is not "show
            // nothing": a held stage keeps its sides until it has.
            guard !lit.isEmpty || stage.inputs.isEmpty else { return }
            stage.configure(
                Self.inputs(
                    session: session, channels: channels, matched: matched, lit: lit, opened: opened,
                    playsVideo: playsVideo, pro: pro
                ),
                trace: session.trace.flatMap { $0.count >= 10 ? $0 : nil },
                corners: Corners.sessionCorners(channels)
            )
            stage.mapRoute = (session.trace?.count ?? 0) >= 10
                ? .trackMap(source: .session(eventId: eventId, sessionId: session.id)) : nil
        }
        .task(id: comments?.mapFractions(session) ?? []) {
            stage.commentMarks = comments?.mapFractions(session) ?? []
        }
    }

    private struct StageKey: Hashable {
        var lit: [Int]
        var clips: [LapClip?]
        var playsVideo: Bool
        var pro: Bool
    }

    /// What the panel lights first: the opened lap and its reference beside it
    /// (`VideoSync.referenceLap` — the session best, or the next-best when the
    /// opened lap is the best, which is the lap page's own B), or the panel's
    /// own default (the fastest) with no lap named.
    static func preselect(_ matched: [ChannelGraphs.LapMatch], opened: Int?) -> [Int]? {
        guard let opened else { return nil }
        guard let reference = VideoSync.referenceLap(matched, opened) else { return [opened] }
        return [opened, reference.chIdx]
    }

    /// The stage's sides from the lit laps. A free account's stage is one-sided:
    /// the delta and B are Pro.
    static func inputs(
        session: Session, channels: SessionChannels, matched: [ChannelGraphs.LapMatch],
        lit: [Int], opened: Int?, playsVideo: Bool, pro: Bool
    ) -> [StageSideInput] {
        guard let picks = VideoSync.stageSides(lit, channels.laps, opened) else { return [] }
        let best = session.laps.map(\.timeMs).min()
        let side = { (key: VideoSync.SideKey, chIdx: Int) -> StageSideInput? in
            guard channels.laps.indices.contains(chIdx), let match = matched.first(where: { $0.chIdx == chIdx })
            else { return nil }
            return StageSideInput(
                key: key, entry: channels.laps[chIdx], dStepM: channels.dStepM,
                clip: playsVideo ? match.lap.clip : nil, chIdx: chIdx,
                lapNum: match.lap.lapNum, timeMs: match.lap.timeMs, isBest: match.lap.timeMs == best
            )
        }
        var out = [side(.A, picks.a)].compactMap(\.self)
        if pro, let b = picks.b, let input = side(.B, b) { out.append(input) }
        return out
    }
}
