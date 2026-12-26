import SwiftUI
import TrackEvolutionKit

/// One page of the sample logbook (NS-64) — `routeSample` in `public/app.js`.
///
/// A made-up driver's two seasons, answered by `/api/sample` from files with no
/// account behind them and drawn by the logbook's own screens under
/// `LogbookOwner.sample`, the way `StudentLogbook` draws a student's. Two things
/// are simpler here: there is no grant to ask about first, so a wrong address is
/// an ordinary *Not found*, and nothing of it is ever the viewer's, so there is
/// nothing to clear away afterwards.
struct SampleLogbookPage: View {
    let page: StudentPage

    @Environment(AuthController.self) private var auth

    /// Whether the viewer has an event of their own, which decides the bar's
    /// button. Nil until it is known, and then there is no button to change
    /// under a thumb.
    @State private var viewerHasEvents: Bool?

    var body: some View {
        content
            .environment(\.logbookOwner, .sample)
            .safeAreaInset(edge: .top, spacing: 0) { SampleBanner(viewerHasEvents: viewerHasEvents) }
            .task {
                if viewerHasEvents == nil {
                    viewerHasEvents = (try? await auth.api.events()).map { !$0.isEmpty } ?? false
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        switch page {
        case .event(let id):
            EventScreen(eventId: id)
        case .track(let id):
            TrackScreen(trackId: id)
        case .lap(let eventId, let sessionId, let lapId):
            LapDetailScreen(eventId: eventId, sessionId: sessionId, lapId: lapId)
                .publishingFoldGeometry()
        case .sessionCompare(let eventId, let sessionId, let lapId):
            SessionCompareScreen(eventId: eventId, sessionId: sessionId, lapId: lapId)
                .publishingFoldGeometry()
        case .vehicle(let id):
            VehicleScreen(vehicleId: id)
        // The two pages a student's logbook has and this one doesn't: nobody to
        // comment to, and a circuit that is nowhere. `LogbookOwner.link` never
        // makes a route to either.
        case .home, .sessionComment, .trackMap:
            SampleHomeScreen()
        }
    }
}

/// What this is, and the one way out, on every page of it — the web's
/// `sampleBannerHtml`.
struct SampleBanner: View {
    let viewerHasEvents: Bool?

    @Environment(AppRouter.self) private var router

    var body: some View {
        HStack(spacing: 8) {
            Text("**Sample logbook.** This driver is made up.")
                .teStyle(.xs)
                .foregroundStyle(Color(.textBody))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("sampleBanner")
            Spacer(minLength: 0)
            if let viewerHasEvents {
                Button(viewerHasEvents ? "Back to your logbook" : "Add your first event") {
                    router.leaveSample(to: viewerHasEvents ? nil : .eventForm(.new(presetTrack: nil)))
                }
                // Plain, not `TEButtonStyle`, which fills its row.
                .buttonStyle(.plain)
                .teStyle(.xs)
                .foregroundStyle(Color(.accentInk))
                .accessibilityIdentifier("sampleExit")
            }
        }
        .padding(.horizontal, TESpacing.pageGutter)
        .padding(.vertical, 10)
        .background(Color(.accentTint))
    }
}

/// The sample's front page — `viewSampleHome` in `public/app.js`: three places
/// to start, then the logbook.
struct SampleHomeScreen: View {
    @Environment(AuthController.self) private var auth

    @State private var state: LoadState = .loading
    @State private var driver = ""
    @State private var tracks: [Track] = []
    @State private var events: [Event] = []
    @State private var vehicles: [Vehicle] = []
    /// The session whose laps the third door compares: the last with channels on
    /// the day the second one opens.
    @State private var compareSessionId: Int?

    var body: some View {
        TELoadable(state: state, retry: load) {
            content
        }
        .navigationTitle("Sample logbook")
        .navigationBarTitleDisplayMode(.inline)
        .task { if state == .loading { await load() } }
    }

    private var past: [Event] { events.filter { !EventDates.isUpcoming($0.startDate) } }
    private var upcoming: [Event] {
        events.filter { EventDates.isUpcoming($0.startDate) }.sorted { $0.startDate < $1.startDate }
    }
    private var tracksWithData: [Track] {
        tracks.filter { $0.eventCount > 0 }.sorted { ($0.lastDate ?? "") > ($1.lastDate ?? "") }
    }

    private var content: some View {
        TEPage {
            Text("\(driver)'s logbook")
                .teStyle(.h1)
                .foregroundStyle(Color(.textStrong))
            Text("What yours could look like after two seasons. Open anything.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
                .fixedSize(horizontal: false, vertical: true)

            startHere

            TEStatRow(tiles: [
                TEStatTile(label: "Events", value: "\(past.count)"),
                TEStatTile(label: "Track days", value: fmtDays(past.reduce(0) { $0 + $1.days })),
                TEStatTile(label: "Tracks", value: "\(tracksWithData.count)")
            ])

            TESectionHeader("Tracks")
            TECardGrid(items: tracksWithData) { track in
                TrackCard(track: track)
            }

            TESectionHeader("Latest events")
            ForEach(past.prefix(8)) { ReadOnlyEventCard(event: $0) }

            if !upcoming.isEmpty {
                TESectionHeader("Coming up")
                ForEach(upcoming) { ReadOnlyUpcomingCard(event: $0) }
            }

            TESectionHeader("Cars")
            ForEach(vehicles) { ReadOnlyCarCard(vehicle: $0, events: events) }
        }
        .refreshable { await load() }
    }

    @ViewBuilder
    private var startHere: some View {
        let start = SampleLogbook.sampleStarts(tracks, past)
        if let track = start.track, let event = start.event {
            TESectionHeader("Start here")
            door(
                "How the times came down at \(track.name)", "\(track.eventCount) visits on one chart",
                .track(track.id), "sampleStartTrack"
            )
            door(
                "A session with telemetry", "The racing line, speed, throttle and brakes, lap by lap",
                .event(event.id), "sampleStartEvent"
            )
            if let compareSessionId {
                door(
                    "Two laps compared", "Where the quicker lap found its time",
                    .sessionCompare(eventId: event.id, sessionId: compareSessionId, lapId: nil), "sampleStartCompare"
                )
            }
        }
    }

    private func door(_ title: String, _ detail: String, _ route: Route, _ identifier: String) -> some View {
        TENavCard(route: route, identifier: identifier) {
            Text(title)
                .teStyle(.bodyStrong)
                .foregroundStyle(Color(.textStrong))
                .multilineTextAlignment(.leading)
            Text(detail)
                .teStyle(.xs)
                .foregroundStyle(Color(.textMuted))
                .multilineTextAlignment(.leading)
        }
    }

    private func load() async {
        let api = auth.api.scoped(to: .sample)
        do {
            async let trackList = api.tracks()
            async let eventList = api.events()
            async let vehicleList = api.vehicles()
            async let who = api.profile()
            let loaded = try await (tracks: trackList, events: eventList, vehicles: vehicleList, who: who)
            tracks = loaded.tracks
            events = loaded.events
            vehicles = loaded.vehicles
            driver = loaded.who.name ?? "The driver"
            if let event = SampleLogbook.sampleStarts(tracks, past).event {
                // A courtesy: without it the front page has two doors, not three.
                compareSessionId = (try? await api.event(id: event.id))?.sessions
                    .last { ($0.channels?.laps.count ?? 0) > 1 }?.id
            }
            state = .ready
        } catch let error as APIError {
            if error.isUnauthorized { auth.handleUnauthorized() }
            state = .failed(error.message)
        } catch {
            state = .failed(error.localizedDescription)
        }
    }
}

/// Where to bring in a spreadsheet of past track days (NS-64), from the
/// dashboard's first-run card. Words only: the import is desk work and lives on
/// the web, and there is deliberately no link to it, because the site also sells
/// Pro and the app doesn't point there for that (NS-49).
struct SpreadsheetHelpScreen: View {
    /// The steps, in Android's words too.
    static let steps = [
        "On a computer, sign in at trackevolution.app with the account you use here.",
        "Open the + menu and choose Bring in past track days.",
        "Copy the cells from your spreadsheet and paste them in. You check every line before anything is added."
    ]

    var body: some View {
        TEPage {
            Text("Past track days from a spreadsheet")
                .teStyle(.h1)
                .foregroundStyle(Color(.textStrong))
            Text("If you've kept a list of dates, tracks and best laps, you can add it all at once on a computer. It shows up here when it's done.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textBody))
                .fixedSize(horizontal: false, vertical: true)
            TECard {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(Array(Self.steps.enumerated()), id: \.offset) { index, step in
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text("\(index + 1).")
                                .teStyle(.bodyStrong)
                                .foregroundStyle(Color(.accentInk))
                            Text(step)
                                .teStyle(.sm)
                                .foregroundStyle(Color(.textBody))
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Text("Only have a few? Add each one here with the + button.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
                .fixedSize(horizontal: false, vertical: true)
        }
        .navigationTitle("Past track days")
        .navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("spreadsheetHelp")
    }
}
