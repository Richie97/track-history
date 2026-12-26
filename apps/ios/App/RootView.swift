import SwiftUI
import TrackEvolutionKit

/// The app shell: auth gate, navigation stack, and the two banners that have to be
/// visible from anywhere.
///
/// The banners are `safeAreaInset`s rather than content, deliberately. A recording
/// keeps running when you navigate away, and unsent writes keep waiting — both are
/// states you must be able to see from whatever screen you happen to be on, so
/// neither can live inside a single view.
struct RootView: View {
    @Environment(ThemeStore.self) private var theme
    @Environment(AuthController.self) private var auth
    @Environment(RecordingController.self) private var recorder
    @Environment(PushController.self) private var push
    @Environment(\.layout) private var layout

    @State private var router = AppRouter()

    /// The window's measurement arrives from `TrackEvolutionApp`, which applies
    /// `measuringLayoutClass()` around this view — a body cannot both install an
    /// environment value and read it.
    @ViewBuilder
    var body: some View {
        #if DEBUG
        // Lets the gallery be opened without tapping through, for screenshots in
        // both appearances and at the largest text size:
        //   xcrun simctl launch <device> app.trackevolution -tokenGallery
        if ProcessInfo.processInfo.arguments.contains("-tokenGallery") {
            TokenGallery()
        } else if ProcessInfo.processInfo.arguments.contains("-recorder") {
            NavigationStack { RecordingScreen(eventId: nil) }
                .publishingFoldGeometry()
        } else if ProcessInfo.processInfo.arguments.contains("-channelGraphs") {
            // The lap overlay on synthetic channel data. Channels only ever come from
            // the *web* telemetry importer, so this is the one way to see the panel
            // without importing a real telemetry file first:
            //   xcrun simctl launch <device> app.trackevolution -channelGraphs
            LapChannelChart.demoScreen
        } else if ProcessInfo.processInfo.arguments.contains("-lapStage") {
            // The lap stage (NS-51) on the same synthetic session, two laps with
            // a generated H.264 clip each and no server — for screenshots and
            // the keyboard test:
            //   xcrun simctl launch <device> app.trackevolution -lapStage
            LapStageDemo()
        } else if ProcessInfo.processInfo.arguments.contains("-trackMap") {
            // The map viewer (NS-53) on a synthetic lap, no server:
            //   xcrun simctl launch <device> app.trackevolution -trackMap
            TrackMapScreen.demo
        } else if ProcessInfo.processInfo.arguments.contains("-wrapped") {
            // Season Wrapped on a sample season, locked Pro cards unless
            // `-wrappedPro` is passed too:
            //   xcrun simctl launch <device> app.trackevolution -wrapped [-wrappedPro]
            WrappedScreen.demo
        } else {
            shell
        }
        #else
        shell
        #endif
    }

    /// The auth gate, plus the two things coach-comment notifications (NS-54)
    /// need from the shell whichever side of it the user is on: a tapped
    /// notification goes to the router — at once when signed in, parked
    /// across a sign-in otherwise — and the app badge follows the unread count.
    private var shell: some View {
        authGate
            .onChange(of: push.tappedLink, initial: true) { _, link in
                guard let link else { return }
                push.tappedLink = nil
                router.open(link, signedIn: auth.isSignedIn)
            }
            .onChange(of: auth.commentsUnread, initial: true) { _, unread in
                push.setBadge(unread)
            }
            .onChange(of: push.permission) { _, _ in
                push.setBadge(auth.commentsUnread)
            }
    }

    @ViewBuilder
    private var authGate: some View {
        switch auth.state {
        case .unknown:
            ZStack {
                Color(.bgPage).ignoresSafeArea()
                ProgressView()
            }
        case .signedOut, .signingIn:
            SignInScreen()
                .onAppear { AppAnalytics.screen(Route.signInAnalyticsPath) }
                // A link that arrived while signed out is held, not dropped: tapping a
                // share link, signing in, and landing on that logbook is one flow.
                .onOpenURL { router.open($0, signedIn: false) }
        case .signedIn:
            signedIn
        }
    }

    /// Events and Garage, one tab each (NS-37), every tab holding the shell NS-34
    /// built — so at expanded width each is its own list-detail.
    ///
    /// The banners go on each tab's content rather than on the `TabView`. An inset
    /// on the tab view itself would sit *below* the tab bar; on the content it sits
    /// above it and still spans the whole window width at every size, which is the
    /// NS-34 rule. Both tabs carry both, so switching tab can never hide a live
    /// recording.
    private var signedIn: some View {
        TabView(selection: $router.tab) {
            navigationShell(.events)
                .withShellBanners(recording: recorder.isRecording)
                .tabItem { Label("Events", systemImage: "flag.checkered") }
                .tag(AppTab.events)
            navigationShell(.garage)
                .withShellBanners(recording: recorder.isRecording)
                .tabItem { Label("Garage", systemImage: "car") }
                .tag(AppTab.garage)
                .badge(router.garageAlertCount)
        }
        // The selected tab in the brand accent rather than the system blue.
        .tint(Color(.accentInk))
        .environment(router)
        // The two routes that own the window rather than a pane. Over the banners
        // as well as the panes: the recorder *is* the recording, so it does not
        // need one above it, and the review inside it must not be dismissable by
        // anything but its own save or discard.
        .fullScreenCover(item: $router.fullWindow) { route in
            NavigationStack {
                destination(route)
                    // The way out.
                    //
                    // A cover has no back button and no swipe — it is the *root* of
                    // its own stack, not a push onto one — so a route that owns the
                    // window has to carry its own, or the recorder is a room with no
                    // door. At compact width the same screen is a push and the system
                    // draws this for us; here it has to be drawn.
                    //
                    // On the root only, which is what the toolbar's own scoping gives
                    // us for free: the review is *pushed* onto this stack, so it keeps
                    // its own back-to-the-recorder and nothing here can dismiss it out
                    // from under an unsaved session.
                    //
                    // Leaving does not stop a recording — that is the whole reason the
                    // banner spans the window — so this is "put the logbook back in
                    // front of me", never "throw the laps away".
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button {
                                router.dismissFullWindow()
                            } label: {
                                Label("Back", systemImage: "chevron.backward")
                                    .labelStyle(.titleAndIcon)
                            }
                            .accessibilityIdentifier("fullWindowBack")
                        }
                    }
            }
            .environment(router)
        }
        .onOpenURL { url in
            // A video handed over by Files or the share sheet is a file URL, not one
            // of our links — `DeepLink` doesn't know about it and shouldn't.
            if url.isFileURL {
                router.show(.importVideo(eventId: nil, incoming: url))
                return
            }
            router.open(url, signedIn: true)
        }
        // Google Analytics: the screen now showing, by its shape (`AppAnalytics`).
        .onChange(of: router.analyticsPath, initial: true) { _, path in
            AppAnalytics.screen(path)
        }
        // Cold start with a pending link, and the moment after signing in: both land
        // here, so the destination survives the auth detour either way.
        .task { router.applyPending() }
        #if DEBUG
        .task {
            // -openLink <url>: hand the app a link as if the OS had, for the UI
            // tests of a Universal Link (`CoachingUITests`) — a localhost dev
            // server has no association file for the simulator to honour.
            let arguments = ProcessInfo.processInfo.arguments
            if let index = arguments.firstIndex(of: "-openLink"), index + 1 < arguments.count,
               let url = URL(string: arguments[index + 1]) {
                router.open(url, signedIn: true)
            }
        }
        .task {
            // -importFixture <clip>: open NS-30's import on a committed fixture,
            // skipping only the system picker. See `DebugImportFixture`.
            if let url = DebugImportFixture.pendingURL {
                router.show(.importVideo(eventId: DebugImportFixture.pendingEventId, incoming: url))
            }
        }
        #endif
        .task {
            // Rows created offline are renumbered when the queue flushes; a screen
            // parked on a temp id has to follow. The web app does the same to
            // `location.hash` in `onSyncChange`.
            await followFlushedIds()
        }
        // Whether the AI Coach's entry points can ask anything (#320): the
        // offline layer's view of the connection, read once for the app.
        .task { await auth.aiCoach.watch(auth.api) }
    }

    /// One column, or two (NS-34).
    ///
    /// The split view is used only at **expanded** width, not handed the whole job
    /// and left to collapse itself. Its own collapsing follows the *size class*,
    /// and an iPad in portrait is `.regular` at 834pt — squarely in medium, where
    /// the spec wants the phone layout with its column capped, not two panes. So
    /// the class decides, as it does everywhere else in this spec.
    ///
    /// The cost is real and worth stating: crossing 840pt swaps one container for
    /// the other, and every screen's `@State` goes with it. That used to include
    /// a half-typed event form — harmless-sounding in Stage Manager, and a real
    /// loss once an iPad mini's rotation (744 → 1133pt) and the iPhone Duo's
    /// (open portrait is medium, open landscape expanded) were the gesture that
    /// crossed it. So typed state lives **above** the swap, on `AppRouter`: the
    /// event form's whole draft (`eventFormDraft`, with Android's `hydrated`
    /// rule) and the short typed fields on other pages (`heldFields`), each kept
    /// while its route is on a stack. What still resets is what re-fetches or
    /// re-derives — models, the channel panel's lit laps and tab, the vehicle
    /// page's selected part — plus any open sheet, which is dismissed with the
    /// view that presented it (epic #277, ticket 1).
    @ViewBuilder
    private func navigationShell(_ tab: AppTab) -> some View {
        if layout.layoutClass == .expanded {
            splitShell(tab)
        } else {
            stackShell(tab)
        }
    }

    /// Each tab's own stack, bound to that tab's path — never to `router.path`,
    /// which follows whichever tab is on screen.
    private func pathBinding(_ tab: AppTab) -> Binding<[Route]> {
        switch tab {
        case .events: $router.eventsPath
        case .garage: $router.garagePath
        }
    }

    /// The tab's list: the dashboard, or the garage.
    @ViewBuilder
    private func tabRoot(_ tab: AppTab) -> some View {
        switch tab {
        case .events: DashboardScreen()
        case .garage: GarageScreen()
        }
    }

    /// What the detail pane says with nothing picked.
    @ViewBuilder
    private func tabPlaceholder(_ tab: AppTab) -> some View {
        switch tab {
        case .events: DetailPlaceholder()
        case .garage: GarageDetailPlaceholder()
        }
    }

    /// Today's shell, unchanged: the tab's list is the root and everything pushes.
    private func stackShell(_ tab: AppTab) -> some View {
        NavigationStack(path: pathBinding(tab)) {
            tabRoot(tab)
                .navigationDestination(for: Route.self) { route in
                    destination(route)
                }
        }
    }

    /// List and detail, sharing the one path.
    ///
    /// `router.path` means exactly what it meant before — the pushes on top of the
    /// root — and only the *root* differs: the dashboard in the stack shell, the
    /// empty state here, because the dashboard is already the pane beside it and
    /// showing it twice is the one thing the spec rules out by name. That is why a
    /// deep link needs no width check: `show(_:)` sets the path, and the path is
    /// the detail either way.
    private func splitShell(_ tab: AppTab) -> some View {
        NavigationSplitView {
            tabRoot(tab)
                // Never narrower than a phone. The dashboard's own content sets
                // this floor — a hero card with a countdown, three stat tiles and
                // track cards carrying lap times were all drawn for ~390pt, and a
                // 320pt sidebar squeezes every one of them for the sake of a
                // detail pane that already has room to spare.
                .navigationSplitViewColumnWidth(min: 390, ideal: 420, max: 520)
                .measuringPaneWidth()
        } detail: {
            NavigationStack(path: pathBinding(tab)) {
                tabPlaceholder(tab)
                    .navigationDestination(for: Route.self) { route in
                        destination(route)
                    }
            }
            .measuringPaneWidth()
        }
        .navigationSplitViewStyle(.balanced)
    }

    /// A destination, keyed by the route it came from.
    ///
    /// The `.id(route)` is load-bearing at expanded width and does nothing at
    /// compact, which is why it is easy to leave out and impossible to notice in a
    /// stack. `AppRouter.open` **replaces** the detail rather than deepening it, so
    /// picking a second event from the list pane rewrites `path[0]` in place —
    /// same stack depth, same view type, so SwiftUI keeps the view's identity and
    /// with it every `@State` it owns. Each screen creates its model in a
    /// `.task { if model == nil … }`, so a preserved model means the pane keeps
    /// showing the *first* event you tapped no matter how many more you pick.
    ///
    /// Tying identity to the route is the general fix rather than a per-screen one:
    /// it resets the model *and* the rest of the screen's state (the analysis
    /// column's selected session, a half-typed lap, an expanded form), all of which
    /// belong to the row that is no longer on screen. In the stack shell a push
    /// lands at a new depth, so identity was already fresh and nothing changes.
    /// It also **measures its own container**, which is the other thing a pushed
    /// screen cannot inherit. `measuringPaneWidth()` applied to a
    /// `NavigationStack` publishes into that stack's root and not into what
    /// `navigationDestination` builds, so until this every detail screen read the
    /// *window's* width while being laid out in a pane a third narrower — and a
    /// column sized for a 1366pt window ran off the side of a 1025pt pane. Here
    /// the reader is inside the container it is measuring, so there is nothing
    /// left to inherit through. It is applied to all three callers: at compact
    /// width, and in a window-owning cover, the container *is* the window, so it
    /// measures the number `measuringLayoutClass()` already published and changes
    /// nothing — no width branch to keep in step, because no branch.
    private func destination(_ route: Route) -> some View {
        keyed(route).measuringPaneWidth()
    }

    @ViewBuilder
    private func keyed(_ route: Route) -> some View {
        if route.ownsTheWindow {
            // Never keyed, and the exclusion is the point rather than an omission.
            // These two are never *replaced* in place — they are a cover or a push,
            // never a list-pane pick — while `remapTempIds` does rewrite their ids
            // when an offline-created event's insert flushes. Keying them would make
            // that rewrite tear the screen down: a video parse in flight would
            // restart, and an unsaved recording's review would be popped out from
            // under the driver. Their state is the state worth keeping.
            routeContent(route)
        } else {
            routeContent(route).id(route)
        }
    }

    @ViewBuilder
    private func routeContent(_ route: Route) -> some View {
        switch route {
        case .event(let id):
            EventScreen(eventId: id)
        case .eventForm(let target):
            EventFormScreen(target: target)
        case .track(let id):
            TrackScreen(trackId: id)
        case .leaderboard(let trackId):
            LeaderboardScreen(trackId: trackId)
        case .vehicle(let id):
            VehicleScreen(vehicleId: id)
        case .settings:
            SettingsScreen()
        case .record(let eventId):
            // Discarding leaves the recorder rather than popping one step onto a
            // Start button: for the dashboard in a stack, for whatever was under the
            // cover when it owns the window.
            RecordingScreen(eventId: eventId, onFinish: { router.finishWindowOwningTask() })
                // The one screen with a tabletop shape (epic #277, ticket 3).
                .publishingFoldGeometry()
        case .importVideo(let eventId, let incoming, let forNewEvent):
            ImportScreen(eventId: eventId, incoming: incoming, forNewEvent: forNewEvent)
        case .shared(let slug):
            SharedLogbookScreen(slug: slug)
        case .sharedItem(let kind, let token):
            // Two laps compared (NS-56) is a screen of its own: two sides, no
            // event page to narrow.
            if kind == .compare {
                SharedCompareScreen(token: token)
            } else {
                SharedItemScreen(kind: kind, token: token)
            }
        case .lap(let eventId, let sessionId, let lapId):
            LapDetailScreen(eventId: eventId, sessionId: sessionId, lapId: lapId)
                .publishingFoldGeometry()
        case .sessionCompare(let eventId, let sessionId, let lapId):
            SessionCompareScreen(eventId: eventId, sessionId: sessionId, lapId: lapId)
                .publishingFoldGeometry()
        case .wrapped(let year):
            WrappedScreen(year: year)
        case .coaching:
            CoachingScreen()
        case .profile:
            ProfileFormScreen()
        case .coachInvite(let token):
            CoachInviteScreen(token: token)
        case .student(let id, let page):
            StudentLogbook(studentId: id, page: page)
        case .sample(let page):
            SampleLogbookPage(page: page)
        case .spreadsheetHelp:
            SpreadsheetHelpScreen()
        case .trackDaysGuide:
            TrackDaysGuideScreen()
        case .setupForm(let eventId, let day, let startFrom):
            SetupFormScreen(eventId: eventId, day: day, startFrom: startFrom)
        case .vehicleSetup(let vehicleId, let date):
            VehicleSetupFormScreen(vehicleId: vehicleId, date: date)
        case .sessionComment(let eventId, let sessionId, let coachId):
            SessionCommentScreen(eventId: eventId, sessionId: sessionId, coachId: coachId)
        case .trackMap(let source):
            TrackMapScreen(source: source)
        case .youtubeUpload(let clipId):
            YouTubeUploadScreen(clipId: clipId)
        }
    }

    /// Watch for the queue draining and remap any temp ids in the path.
    ///
    /// Polled on the same 3-second cadence as `SyncBanner`, and for the same reason:
    /// the store is an actor behind an async boundary, and a flush doesn't announce
    /// itself. The alternative — a notification from the store — would be a second
    /// mechanism for something already being watched.
    private func followFlushedIds() async {
        while !Task.isCancelled {
            if router.allRoutes.contains(where: Self.holdsTempId) {
                var resolved: [Int: Int] = [:]
                for id in router.allRoutes.compactMap(Self.tempId) {
                    if let real = await auth.api.resolveTempId(id) { resolved[id] = real }
                }
                if !resolved.isEmpty {
                    router.remapTempIds { resolved[$0] }
                }
            }
            try? await Task.sleep(for: .seconds(3))
        }
    }

    private static func tempId(_ route: Route) -> Int? {
        let id: Int? = switch route {
        case .event(let id): id
        case .eventForm(.edit(let id)): id
        case .record(let id): id
        case .importVideo(let id, _, _): id
        case .setupForm(let id, _, _): id
        // The first temp id of the three; the 3-second loop below resolves the
        // next one on its next pass, which is soon enough.
        case .lap(let eventId, let sessionId, let lapId):
            [eventId, sessionId, lapId].first(where: OfflineStore.isTemp)
        case .sessionCompare(let eventId, let sessionId, let lapId):
            [eventId, sessionId, lapId].compactMap(\.self).first(where: OfflineStore.isTemp)
        case .sessionComment(let eventId, let sessionId, _):
            [eventId, sessionId].first(where: OfflineStore.isTemp)
        case .trackMap(.session(let eventId, let sessionId)):
            [eventId, sessionId].first(where: OfflineStore.isTemp)
        case .trackMap(.leaderboardLap): nil
        case .track, .leaderboard, .vehicle, .vehicleSetup, .settings, .shared, .sharedItem, .eventForm(.new),
             .wrapped, .coaching, .profile, .coachInvite, .student, .sample, .trackDaysGuide, .spreadsheetHelp,
             .youtubeUpload: nil
        }
        guard let id, OfflineStore.isTemp(id) else { return nil }
        return id
    }

    private static func holdsTempId(_ route: Route) -> Bool {
        tempId(route) != nil
    }
}

#Preview {
    let auth = AuthController()
    RootView()
        .environment(ThemeStore())
        .environment(SyncModeStore())
        .environment(RecordingController())
        .environment(auth)
        .environment(StoreController(auth: auth))
}

private extension View {
    /// The two banners that have to be visible from anywhere: a recording keeps
    /// running when you navigate away, and unsent writes keep waiting.
    func withShellBanners(recording: Bool) -> some View {
        safeAreaInset(edge: .bottom, spacing: 0) {
            if recording {
                RecordingBanner()
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) { SyncBanner() }
    }
}
