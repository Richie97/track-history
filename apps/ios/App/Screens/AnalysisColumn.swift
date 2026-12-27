import SwiftUI
import TrackEvolutionKit

/// The event page's right-hand column at expanded width (spec: NS-34 ticket 3).
///
/// The best-lap **track map above the channel panel**, for the session selected in
/// the page beside it, so that map and charts are in one eyeline. That ordering is
/// the point of the column rather than a preference: on a phone the panel is a
/// sheet *over* the map, which is why the web's hover behaviour — mark the
/// distance across the charts, ring the place on the map — has never been worth
/// porting. A window wide enough to show both at once is what makes it worth
/// having, and this is the container that provides it.
///
/// It has **its own `ScrollView`** and is a sibling of the page's `List`, never a
/// row inside it. `LapChannelChart` documents why: a chart of that many marks
/// inside a `List` row never settles.
struct AnalysisColumn: View {
    let detail: EventDetail
    @Binding var selectedSessionId: Int?
    /// The event's coach comments (NS-52), for the ◆ marks on the map and
    /// the charts. nil draws none.
    var comments: CommentsModel? = nil
    /// The driver's heart rate by lap id (NS-63), for the panel's chart.
    var heart: [Int: EventHeartRate.Lap] = [:]

    @Environment(AuthController.self) private var auth
    /// Whose logbook: the student's in a coach's view (NS-38), which decides both
    /// where the reads go and whose tier the channel panel opens by.
    @Environment(\.logbookOwner) private var owner
    @Environment(AppRouter.self) private var router

    /// Where the panel is pointing, if anywhere — the friction circle's tapped
    /// sample. Held here rather than in the panel because the *map* is what
    /// answers it, and the map is this column's, not the panel's.
    @State private var hit: ChannelHit?
    /// The panel's cursor on this column's map: one dot per lit lap, at its own
    /// fraction of the lap. The panel draws no map of its own here — this one is
    /// beside it.
    @State private var dots: [TrackMapView.Dot] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: TESpacing.gridGap) {
                if let session = selected {
                    traceCard(session)
                    panel(session)
                } else {
                    empty
                }
            }
            .padding(TESpacing.pageGutter)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Color(.bgPage))
        .onChange(of: selectedSessionId) {
            // A new session's panel starts with nothing marked.
            hit = nil
            dots = []
        }
        .accessibilityIdentifier("analysisColumn")
    }

    /// The selected session, falling back to nothing rather than to an arbitrary
    /// one: a column showing a session the page has not highlighted would be
    /// answering a question nobody asked.
    private var selected: Session? {
        guard let id = selectedSessionId else { return nil }
        return detail.sessions.first { $0.id == id }
    }

    /// The racing line of the selected session — its own trace, not the event's
    /// best, because the charts under it are this session's.
    @ViewBuilder
    private func traceCard(_ session: Session) -> some View {
        if let trace = session.trace, !trace.isEmpty {
            TECard {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("Brighter is faster")
                            .teStyle(.xs)
                            .foregroundStyle(Color(.textFaint))
                        Spacer()
                        TETime(ms: session.bestLapMs, emphasized: true)
                        if trace.count >= 10, !session.laps.isEmpty {
                            OpenOnMapButton(route: .trackMap(source: .session(eventId: detail.id, sessionId: session.id)))
                        }
                    }
                    let markers = EventScreen.limitMarkers(session)
                    TrackMapView(
                        trace: trace,
                        markers: markers,
                        highlight: ringedIndex(session, trace: trace),
                        dots: dots,
                        marks: comments?.mapFractions(session) ?? []
                    )
                    .frame(height: 240)
                    LimitLegend(markers: markers)
                }
            }
        }
    }

    @ViewBuilder
    private func panel(_ session: Session) -> some View {
        if let channels = session.channels, !ChannelGraphs.presentChannels(channels).isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(session.label ?? "Channel graphs")
                        .teStyle(.h3)
                        .foregroundStyle(Color(.textStrong))
                    Spacer()
                    // NS-51: a session with a lap video opens its two-lap stage —
                    // the video above these charts, with a playhead across them.
                    if session.laps.contains(where: { $0.clip != nil }) {
                        Button {
                            router.push(owner.link(.sessionCompare(eventId: detail.event.id, sessionId: session.id, lapId: nil)))
                        } label: {
                            Label("Watch", systemImage: "play.rectangle")
                                .teStyle(.sm)
                                .foregroundStyle(Color(.accentInk))
                        }
                        // Plain, not `TEButtonStyle`: that style fills its row,
                        // and beside the title it would take half of it.
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("watchSession")
                    }
                }
                LapChannelChart(
                    channels: channels,
                    laps: session.laps,
                    pro: owner.canViewChannels(viewer: auth.entitlement),
                    onHit: { hit = $0 },
                    onCursor: { dots = $0 },
                    commentMarks: comments?.panelMarks(session) ?? [],
                    heart: HeartRate.heartTraces(session.laps, channels, heart)
                )
                    // Keyed by session: `lit` holds *channel-lap indexes*, which
                    // mean different laps in a different session, so carrying them
                    // across would light the wrong ones. Remembering tab and lit
                    // state per session id — which NS-34 asks for — needs the
                    // panel to hand that state back out, and is deferred rather
                    // than faked; see the note on #217.
                    .id(session.id)
            }
        }
    }

    /// The shared empty state (#342), with no action: the page beside the
    /// column already carries the *Add a session* card.
    private var empty: some View {
        TEEmpty(
            title: hasAnyChannels ? "Pick a session" : "No channel data yet",
            hasAnyChannels
                ? "Tap a session's Compare laps to see its channels here."
                : "Import a session, or record laps with the app, and the channels land here."
        )
    }

    /// Where to ring the map for the current hit, or nil for "don't".
    ///
    /// The stored trace is **one lap** — the session's best — so a sample from
    /// any other lap has no place on it, and ringing one anyway would put the
    /// mark where that lap never was. Same constraint the limit marks work under
    /// (`Limits.limitMarkers`), and the same rule the web states in `bindBalance`:
    /// a hit with no lap of its own (`chIdx` nil) is a place every lap shares, so
    /// it rings whichever lap the trace is.
    private func ringedIndex(_ session: Session, trace: [TracePoint]) -> Int? {
        guard let hit else { return nil }
        if let chIdx = hit.chIdx, chIdx != Self.tracedChannelIndex(session) { return nil }
        return TrackMap.traceIndexAtFraction(trace, hit.frac)
    }

    /// The channel-lap the stored trace was drawn from: the session's fastest lap
    /// that has channel data, matched the way the panel matches them.
    private static func tracedChannelIndex(_ session: Session) -> Int? {
        guard let channels = session.channels, !channels.laps.isEmpty else { return nil }
        return ChannelGraphs.matchLapsToChannels(session.laps, channels.laps)
            .filter(\.hasChannels)
            .min { $0.lap.timeMs < $1.lap.timeMs }?
            .chIdx
    }

    private var hasAnyChannels: Bool {
        detail.sessions.contains { session in
            session.channels.map { !ChannelGraphs.presentChannels($0).isEmpty } ?? false
        }
    }
}
