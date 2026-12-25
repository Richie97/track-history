import Foundation
import TrackEvolutionKit

/// Where you can be in the app, as a value.
///
/// A typed `NavigationStack` path rather than the web app's hash router: the stack
/// *is* the history, so "back" is the system gesture and a screen's state survives
/// a push instead of being re-rendered from a template string.
enum Route: Hashable {
    case event(Int)
    case eventForm(EventFormTarget)
    case track(Int)
    /// A track's leaderboard, behind the track page's button. Keyed by the
    /// viewer's own track, because that is what the server keys the board on.
    case leaderboard(trackId: Int)
    /// A car's garage page: its logbook for everyone, and for Pro its
    /// consumables and wear (NS-37).
    case vehicle(Int)
    case settings
    /// NS-17's recorder. Deliberately not reachable from a link — see `DeepLink`.
    case record(eventId: Int?)
    /// NS-30's video import. `incoming` is set when Files or the share sheet handed
    /// the app a clip directly, so the picker is skipped.
    ///
    /// `forNewEvent` is the New Event form's door: there is no event to save onto
    /// yet, so the review hands its session drafts back to the form through
    /// ``AppRouter/stagedSessions`` instead of posting them, and the form posts
    /// them itself once the event exists. Same chooser, same review — only where
    /// the sessions go differs.
    case importVideo(eventId: Int?, incoming: URL?, forNewEvent: Bool = false)
    /// Someone's public logbook, read-only.
    case shared(slug: String)
    /// One shared event or session (NS-48), read-only: where a
    /// `/share/e/<token>` or `/share/s/<token>` link lands. Its own screen
    /// rather than an `EventScreen` under an owner, because nothing about it is
    /// the viewer's — not the read, not the tier, not a single link out of it.
    case sharedItem(kind: ItemShareKind, token: String)
    /// One lap of one session, from its row on the event page (#267). Carries the
    /// event id because the screen reads the event detail — the same cached read
    /// the page made — and finds the session and lap in it. Not a `DeepLink`:
    /// a lap id means nothing away from the page it came from.
    case lap(eventId: Int, sessionId: Int, lapId: Int)
    /// A session's laps against each other on the two-sided lap stage (NS-51):
    /// the lap page's *Compare laps*, and the event page's below expanded
    /// width, where it used to be a sheet. `lapId` is the lap the view was
    /// opened for — side A while it is lit — or nil for the session's own
    /// default. Android's `Route.SessionCompare`, the same shape.
    case sessionCompare(eventId: Int, sessionId: Int, lapId: Int?)
    /// Season Wrapped (NS-36): one calendar year as a story of cards, opened from
    /// the dashboard's November banner. Not a `DeepLink` — the web's
    /// `#/wrapped/:year` is a web route, and the app's door is the banner.
    case wrapped(year: Int)
    /// Share with a coach (NS-38): your students, your coaches, your invites and
    /// your driver profile. Reached from Settings, like Settings itself from
    /// either tab.
    case coaching
    /// The driver-profile form, from the Coaching page.
    case profile
    /// Where a `https://<host>/coach/<token>` Universal Link lands: the invite's
    /// preview, and Accept. Parked across a sign-in like any other link.
    case coachInvite(token: String)
    /// A student's logbook, read-only (NS-38) — the owner's own screens under a
    /// `LogbookOwner.student`, which `StudentLogbook` resolves from the
    /// student's profile under the coach mount each time a page opens. One case
    /// with a page rather than a student flavour of every route, so the ones
    /// that write — the form, the recorder, the importer, the leaderboard — have
    /// no student counterpart to reach by accident.
    case student(id: Int, page: StudentPage)
    /// The sample logbook (NS-64): a made-up driver's, on a student's pages under
    /// `LogbookOwner.sample`. From the dashboard's first-run card, and from
    /// Settings.
    case sample(page: StudentPage)
    /// How to bring in a spreadsheet of past track days (NS-64): a page of words,
    /// since the import itself is on the web.
    case spreadsheetHelp
    /// *Your first track day*, the docs site's guide, in an in-app web view —
    /// from the dashboard's first-run card and from Settings. Opens wherever you
    /// are, like Settings.
    case trackDaysGuide
    /// One day's setup sheet, logged or edited (NS-40), from the event page's
    /// notebook. `startFrom` is the pressure loop's next-day sheet with its
    /// suggested colds; nil opens the day's own sheet or the copy-forward
    /// prefill. A pushed page, never a sheet — see `SetupFormScreen`.
    case setupForm(eventId: Int, day: Int, startFrom: SetupSheet?)
    /// One entry of a car's dated baseline setup (NS-61), from the car page's
    /// Setup section: `date` is the entry being edited, nil for a new one. A
    /// pushed page, never a sheet — see `VehicleSetupFormScreen`.
    case vehicleSetup(vehicleId: Int, date: String?)
    /// A coach comment on a whole session, or the driver's reply into one
    /// coach's thread (NS-52): a pushed page, since the event page's one
    /// `.sheet` is taken. `coachId` is the thread an owner replies into; nil for
    /// a coach, whose own thread it is.
    case sessionComment(eventId: Int, sessionId: Int, coachId: Int?)
    /// The racing line on a real map (NS-53): a session's best lap, or a
    /// leaderboard lap, over MapKit's imagery. A pushed page, never a sheet —
    /// the pages that open it already present one, and the map owns its
    /// gestures outright.
    case trackMap(source: TrackMapSource)
    /// Publish a lap's stored video to YouTube (NS-46): the consent step while
    /// there's no live grant, then the form. A pushed page, never a sheet — the
    /// lap page already presents one. Keyed by the clip, which only exists on a
    /// real lap, so there is no temp id to follow. Never a student's page.
    case youtubeUpload(clipId: Int)
}

/// Whose line the map viewer draws (NS-53).
enum TrackMapSource: Hashable {
    /// One session's best lap, read from its event's cached detail.
    case session(eventId: Int, sessionId: Int)
    /// A leaderboard lap — always a catalog circuit.
    case leaderboardLap(trackId: Int, lapId: Int)
}

/// The pages of a student's logbook a coach can open (NS-38) — the web's
/// `#/student/:id/…` routes, less the two-lap compare, which opens from the
/// track page here as it does in your own logbook.
enum StudentPage: Hashable {
    /// Their dashboard: profile, tiles, upcoming, latest events, tracks, cars.
    case home
    case event(Int)
    case track(Int)
    case lap(eventId: Int, sessionId: Int, lapId: Int)
    case sessionCompare(eventId: Int, sessionId: Int, lapId: Int?)
    case vehicle(Int)
    /// The coach's comment on a session (NS-52) — the one page of a student's
    /// logbook that writes, through the coach's own routes.
    case sessionComment(eventId: Int, sessionId: Int)
    /// One of their sessions on the map (NS-53). A coach reads the anchor the
    /// student's own view would.
    case trackMap(eventId: Int, sessionId: Int)
}

extension LogbookOwner {
    /// A route as this logbook's pages link it — the web's `L()`. Your own
    /// logbook's routes are themselves; in a student's, a page they have is
    /// kept inside their logbook, and anything else (a form, the recorder, the
    /// leaderboard) lands on their dashboard rather than on the coach's own
    /// logbook. The sample's (NS-64) are the same pages, less the two it hasn't:
    /// a comment and the map. Those doors are hidden in a student's pages anyway; this is the
    /// net under them.
    func link(_ route: Route) -> Route {
        switch self {
        case .me: route
        case .student(let id, _, _): Self.page(for: route).map { Route.student(id: id, page: $0) } ?? route
        case .sample:
            switch Self.page(for: route) {
            case .sessionComment, .trackMap: .sample(page: .home)
            case let page?: .sample(page: page)
            case nil: route
            }
        }
    }

    /// The page of a read-only logbook a route is, its home for one it hasn't,
    /// and nil for a route already inside one.
    private static func page(for route: Route) -> StudentPage? {
        switch route {
        case .event(let eventId): .event(eventId)
        case .track(let trackId): .track(trackId)
        case .vehicle(let vehicleId): .vehicle(vehicleId)
        case .lap(let eventId, let sessionId, let lapId):
            .lap(eventId: eventId, sessionId: sessionId, lapId: lapId)
        case .sessionCompare(let eventId, let sessionId, let lapId):
            .sessionCompare(eventId: eventId, sessionId: sessionId, lapId: lapId)
        case .sessionComment(let eventId, let sessionId, _):
            .sessionComment(eventId: eventId, sessionId: sessionId)
        case .trackMap(.session(let eventId, let sessionId)):
            .trackMap(eventId: eventId, sessionId: sessionId)
        case .student, .sample: nil
        case .eventForm, .leaderboard, .settings, .record, .importVideo, .shared, .sharedItem, .wrapped,
             .coaching, .profile, .coachInvite, .trackDaysGuide, .spreadsheetHelp, .setupForm, .vehicleSetup,
             .trackMap(.leaderboardLap), .youtubeUpload:
            .home
        }
    }
}

extension Route {
    /// Whether this destination needs the **whole window** rather than a pane
    /// (NS-34).
    ///
    /// Three of them do, for the same reason rather than three: each is a task you
    /// are doing *instead of* reading the logbook, not alongside it. Season Wrapped
    /// is the third — a story told one full-screen card at a time, which a pane
    /// would make a postcard of. The record screen
    /// is a phone-in-a-mount layout meant to be read at a glance, and half an iPad
    /// is a worse version of it rather than a bigger one; the importer ends in the
    /// review, which is modal by nature and which NS-26 keeps above the graph on
    /// Android for exactly this reason.
    ///
    /// Below expanded width this changes nothing — the stack already fills the
    /// window, so a push is full-window and keeps the back gesture.
    var ownsTheWindow: Bool {
        switch self {
        case .record, .importVideo, .wrapped: true
        case .event, .eventForm, .track, .leaderboard, .vehicle, .settings, .shared, .sharedItem, .lap,
             .sessionCompare, .coaching, .profile, .coachInvite, .student, .sample, .trackDaysGuide,
             .spreadsheetHelp, .setupForm,
             .vehicleSetup, .sessionComment, .trackMap, .youtubeUpload: false
        }
    }
}

extension Route {
    /// This route on a machine that may have no recorder (epic #230), or nil for
    /// the dashboard.
    ///
    /// On a Mac the record route goes to the event it was for, or to the dashboard
    /// when it had none — never to `RecordingScreen`, whose Start would be dead
    /// over Wi-Fi location. Every other route is itself; the importer included,
    /// since Finder is a better import door than a phone. `AppRouter` applies this
    /// to every push, show and presentation, so a stale path, a banner or a door
    /// `Platform`'s two surface rules missed cannot reach the recorder either.
    /// Off the Mac it is the identity, which is what keeps the phone byte-for-byte
    /// unchanged.
    func resolved(runsOnMac: Bool) -> Route? {
        guard runsOnMac, case .record(let eventId) = self else { return self }
        return eventId.map { .event($0) }
    }
}

/// The two halves of the app (NS-37): the logbook and the garage, one tab each.
/// Each keeps its own navigation path, so switching tabs never loses your place
/// in the other.
enum AppTab: Hashable {
    case events
    case garage
}

extension Route {
    /// The tab a route belongs to when it is **opened** — a deep link, the list
    /// pane, `show` — or nil for one that belongs to neither and opens wherever
    /// you already are (Settings, reached from either tab's account button).
    ///
    /// A *push* ignores this on purpose: an event page linking to its car keeps
    /// the car on the Events stack, so Back returns to the event you came from
    /// rather than to a different tab.
    var tab: AppTab? {
        switch self {
        case .vehicle, .vehicleSetup: .garage
        case .settings, .coaching, .profile, .trackDaysGuide, .spreadsheetHelp: nil
        // A student's logbook is a pushed destination on the Events tab, never a
        // third tab (NS-38) — their car included, which is theirs, not your
        // garage's.
        case .event, .eventForm, .track, .leaderboard, .record, .importVideo, .shared, .sharedItem, .lap,
             .sessionCompare, .wrapped, .coachInvite, .student, .sample, .setupForm, .sessionComment, .trackMap,
             .youtubeUpload: .events
        }
    }
}

/// A route identifies itself, so it can drive a `fullScreenCover(item:)` without
/// a wrapper type. Safe because `Route` is already `Hashable` and carries no
/// mutable state — two equal routes *are* the same destination.
extension Route: Identifiable {
    var id: Self { self }
}

/// New or existing, in one value so the form has a single input.
enum EventFormTarget: Hashable {
    /// A new event, optionally starting at a known track (the track page's
    /// "+ Add event at …") or in a known car (a car page's "Add an event", #342).
    case new(presetTrack: String?, presetCar: String? = nil)
    case edit(Int)
}

/// An object ``AppRouter/held(_:_:make:)`` keeps for a page, told when its page
/// has gone for good.
@MainActor
protocol HeldOnRouter: AnyObject {
    func released()
}

/// Owns the navigation path, and turns outside links into pushes.
@MainActor
@Observable
final class AppRouter {
    /// Which tab is showing (NS-37).
    var tab: AppTab = .events
    /// Each tab's own stack. Bound one to each tab's `NavigationStack`; everything
    /// else goes through ``path``, the stack of the tab on screen.
    var eventsPath: [Route] = [] { didSet { dropOrphanedDraft() } }
    var garagePath: [Route] = [] { didSet { dropOrphanedDraft() } }

    /// The stack of the tab on screen — what every screen means by "the path".
    var path: [Route] {
        get { self.path(for: tab) }
        set { setPath(newValue, for: tab) }
    }

    func path(for tab: AppTab) -> [Route] {
        switch tab {
        case .events: eventsPath
        case .garage: garagePath
        }
    }

    private func setPath(_ routes: [Route], for tab: AppTab) {
        switch tab {
        case .events: eventsPath = routes
        case .garage: garagePath = routes
        }
    }

    /// Every route on either stack — what the temp-id follower watches.
    var allRoutes: [Route] { eventsPath + garagePath }

    /// The Garage tab's badge: maintenance reminders (due or low) across the
    /// cars, for Pro. Written by whichever screen last read `GET /api/garage` —
    /// the dashboard on launch, the Garage and a car's page after that — and read
    /// by nothing but the tab item, so the count costs no request of its own.
    var garageAlertCount = 0

    /// Bumped by every garage write a car's page makes (NS-37). The Garage list
    /// watches it: beside the detail at expanded width the list never leaves the
    /// screen, so "reload when it reappears" would never fire and a deleted or
    /// renamed car would stay listed.
    var garageRevision = 0

    /// Whether the iPad build is running on a Mac (epic #230). Injected so the
    /// tests can drive both answers; the app passes `Platform.runsOnMac`.
    let runsOnMac: Bool

    init(runsOnMac: Bool = Platform.runsOnMac) {
        self.runsOnMac = runsOnMac
    }

    /// A route that must own the **whole window** rather than a pane (NS-34).
    ///
    /// Only two things are ever put here, and both for the same reason: the record
    /// screen is a phone-in-a-mount layout that a half-width detail pane would
    /// ruin, and the importer ends in the review, which is modal by nature. At
    /// compact and medium width this stays nil and both are ordinary pushes — the
    /// stack already fills the window there.
    var fullWindow: Route?

    /// Session drafts an import staged for the New Event form — the outcome of a
    /// review begun with `importVideo(forNewEvent: true)`, handed back along the
    /// path the way Android's `RecordingFlow.staged` does it. The form takes them
    /// the moment it is back on screen and empties this; nothing else reads it.
    var stagedSessions: [SessionDraft] = []

    /// The event form's typing, held above the shell swap (epic #277, ticket 1).
    ///
    /// Here rather than in `@SceneStorage`, which would also survive the system
    /// killing a backgrounded app: scene storage takes only property-list values,
    /// and a draft carries the import review's staged sessions — `Encodable`-only
    /// `SessionDraft`s whose channel blobs run to megabytes, which is no size for
    /// state restoration. The bug being fixed is a *resize*, and the router
    /// already outlives every resize; it is also per window, so two windows on the
    /// inner display of an iPhone Duo keep two drafts.
    ///
    /// Written by `EventFormScreen` on every change once its form is ready, read
    /// back when the form is rebuilt, and cleared by the form on save — and here,
    /// by ``dropOrphanedDraft()``, the moment its route leaves both stacks, which
    /// is what "discard" means for a form with no Cancel button.
    var eventFormDraft: EventFormDraft?

    /// Short typed text on pages other than the event form — a hand-entered
    /// session on the event page, a lap being appended, a checklist item, a wear
    /// measurement — held above the shell swap for the same reason as
    /// ``eventFormDraft``, keyed by the route of the page it was typed on and a
    /// name the page chooses.
    ///
    /// Plain strings in a dictionary rather than a type per page: each of these
    /// is a field or two that a page would otherwise keep in `@State`, and the
    /// only rule they share is the draft's — kept while the route is on a stack,
    /// dropped the moment it is not. Read and written through ``heldText(_:_:)``
    /// and ``hold(_:_:_:)``.
    private(set) var heldFields: [Route: [String: String]] = [:]

    func heldText(_ route: Route, _ key: String) -> String {
        heldFields[route]?[key] ?? ""
    }

    /// Hold `text` for `key` on `route`; an empty string lets it go. Ignored for
    /// a route on neither stack, which would otherwise be held forever.
    func hold(_ text: String, _ key: String, _ route: Route) {
        if text.isEmpty {
            heldFields[route]?[key] = nil
            if heldFields[route]?.isEmpty == true { heldFields[route] = nil }
        } else if allRoutes.contains(route) {
            heldFields[route, default: [:]][key] = text
        }
    }

    /// A page's **live objects**, held above the shell swap the way
    /// ``heldFields`` holds its typing — keyed by the page's route and a name
    /// the page chooses.
    ///
    /// For what cannot simply be re-fetched without the person noticing: the
    /// lap stage's model (NS-51) owns its `AVPlayer`s, and rebuilding it on a
    /// resize meant the video stopped and jumped back to the run-up whenever the
    /// window crossed 840 pt — unfolding an iPhone Duo held sideways, or
    /// rotating it open. Apple's guidance for the Duo is that a fold *resizes*
    /// the app and the experience stays continuous; continuity of what is
    /// playing is the app's to keep.
    ///
    /// Not observed: holding an object is bookkeeping, not state a view draws.
    /// Released (``HeldOnRouter/released()``) the moment its route leaves both
    /// stacks, which is what stops a video when you go Back.
    @ObservationIgnored private var heldObjects: [Route: [String: AnyObject]] = [:]

    /// The object held for `key` on `route`, made on first ask. A route on
    /// neither stack — a preview, a `-lapStage` launch — gets a fresh object
    /// that is not held, which the caller keeps in its own `@State`.
    func held<T: AnyObject>(_ route: Route, _ key: String, make: () -> T) -> T {
        if let existing = heldObjects[route]?[key] as? T { return existing }
        let made = make()
        if allRoutes.contains(route) { heldObjects[route, default: [:]][key] = made }
        return made
    }

    @ObservationIgnored private var remapping = false

    private func dropOrphanedDraft() {
        guard !remapping else { return }
        if let held = eventFormDraft, EventFormDraft.isOrphaned(held, routes: allRoutes) {
            eventFormDraft = nil
        }
        let live = Set(allRoutes)
        if heldFields.keys.contains(where: { !live.contains($0) }) {
            heldFields = heldFields.filter { live.contains($0.key) }
        }
        for (route, objects) in heldObjects where !live.contains(route) {
            heldObjects[route] = nil
            for object in objects.values { (object as? HeldOnRouter)?.released() }
        }
    }

    /// What the list pane has selected: the detail's root, or nil for its empty
    /// state.
    ///
    /// `path.first` rather than a second stored property, so there is one source
    /// of truth for where the app is. A deep link that calls ``show(_:)`` moves
    /// the selection with it for free, and nothing can get out of step.
    var selection: Route? { path.first }

    /// A link that arrived before there was a stack to put it on — at cold start,
    /// or while signed out. Applied by `applyPending()` once the app is signed in,
    /// so tapping a share link, signing in, and landing on that logbook is one
    /// uninterrupted flow.
    private var pending: Route?

    func push(_ route: Route) {
        guard let route = route.resolved(runsOnMac: runsOnMac) else { popToRoot(); return }
        path.append(route)
    }

    func popToRoot() {
        path.removeAll()
    }

    /// Open a student's logbook from the Coaching page (NS-38): a push onto the
    /// **Events** stack, whichever tab Settings was opened from — a student is
    /// a logbook, and the spec keeps them off the Garage tab and out of a tab
    /// of their own. From the Events tab it is an ordinary push, so Back returns
    /// to Coaching.
    func openStudent(_ studentId: Int) {
        let route = Route.student(id: studentId, page: .home)
        if tab == .events {
            eventsPath.append(route)
        } else {
            tab = .events
            eventsPath = [route]
        }
    }

    /// Leave the sample logbook (NS-64) for your own: every page of it comes off
    /// the stack it is on, then `route`, if there is one, goes where a link to it
    /// would.
    func leaveSample(to route: Route? = nil) {
        let keep: (Route) -> Bool = { route in
            if case .sample = route { return false }
            return true
        }
        eventsPath = Array(eventsPath.prefix { keep($0) })
        garagePath = Array(garagePath.prefix { keep($0) })
        if let route { show(route) } else { tab = .events; eventsPath = [] }
    }

    /// Leave a student's logbook whose grant has gone (NS-38): every page of
    /// theirs comes off the stack, so nothing is left parked on a logbook this
    /// account can no longer read.
    func dropStudent(_ studentId: Int) {
        let keep: (Route) -> Bool = { route in
            if case .student(let id, _) = route { return id != studentId }
            return true
        }
        if !eventsPath.allSatisfy(keep) { eventsPath = Array(eventsPath.prefix { keep($0) }) }
        if !garagePath.allSatisfy(keep) { garagePath = Array(garagePath.prefix { keep($0) }) }
    }

    /// Replace the stack with a single destination — what a deep link should do,
    /// rather than burying the dashboard under an arbitrary history. On the tab
    /// the route belongs to (NS-37), so a link to a car lands in the Garage.
    func show(_ route: Route) {
        guard let route = route.resolved(runsOnMac: runsOnMac) else {
            // The dashboard: the Events tab's root.
            tab = .events
            eventsPath = []
            return
        }
        if let home = route.tab { tab = home }
        path = [route]
    }

    /// Open a route **from the list pane** (NS-34).
    ///
    /// Replaces the detail rather than deepening it: the dashboard is beside the
    /// detail at expanded width, not behind it, so picking a second track from it
    /// means "show me this one", never "push this on top of the last one".
    ///
    /// At compact and medium width this is indistinguishable from ``push(_:)``,
    /// and not by coincidence — the dashboard is the stack's *root* there, so its
    /// cards are only ever tapped while the path is empty, and appending to an
    /// empty path is the same operation. That is what lets one dashboard serve
    /// both shells with no width check in it.
    func open(_ route: Route) {
        show(route)
    }

    /// Present a route over the whole window, at any width. See ``fullWindow``.
    ///
    /// On a Mac the recorder resolves to its event, and an event is a detail, not
    /// a cover — so it is opened where the list pane would have opened it.
    func presentFullWindow(_ route: Route) {
        guard let route = route.resolved(runsOnMac: runsOnMac) else { popToRoot(); return }
        if route.ownsTheWindow {
            fullWindow = route
        } else {
            open(route)
        }
    }

    func dismissFullWindow() {
        fullWindow = nil
    }

    /// Whether `route` covers the window rather than taking a pane, at this
    /// layout class (NS-34): only a route that ``Route/ownsTheWindow``, and only
    /// at expanded width. Below it the stack already fills the window, so a push
    /// is full-window and keeps the system's back gesture.
    ///
    /// The **window's** class, which is what `\.layout` carries in a pane too —
    /// a pane narrows the content width, never the class.
    static func coversTheWindow(_ route: Route, at layoutClass: LayoutClass) -> Bool {
        layoutClass == .expanded && route.ownsTheWindow
    }

    /// ``push(_:)``, except that a route which owns the window is presented over
    /// it at expanded width (#270) — the event page's Record and Import doors.
    /// The path underneath is left alone, so leaving the cover puts you back on
    /// the page you started from.
    func push(_ route: Route, at layoutClass: LayoutClass) {
        guard let route = route.resolved(runsOnMac: runsOnMac) else { popToRoot(); return }
        if Self.coversTheWindow(route, at: layoutClass) {
            fullWindow = route
        } else {
            path.append(route)
        }
    }

    /// ``open(_:)``, the list pane's counterpart of ``push(_:at:)``.
    func open(_ route: Route, at layoutClass: LayoutClass) {
        if Self.coversTheWindow(route, at: layoutClass) {
            presentFullWindow(route)
        } else {
            open(route)
        }
    }

    /// Done with a window-owning task — a discarded recording, a finished
    /// import: close the cover if it is in one, else pop to the dashboard.
    ///
    /// Not `popToRoot()` alone, which in a cover empties the path *underneath*
    /// it — the event page the task was started from — and leaves the cover up.
    func finishWindowOwningTask() {
        if fullWindow != nil {
            dismissFullWindow()
        } else {
            popToRoot()
        }
    }

    /// Handle a URL from the OS. Returns false when it isn't ours, so the caller
    /// can leave it alone (the OAuth redirect is the case that matters: consuming
    /// it here would race the sign-in flow).
    @discardableResult
    func open(_ url: URL, signedIn: Bool) -> Bool {
        guard let link = DeepLink.parse(url) else { return false }
        open(link, signedIn: signedIn)
        return true
    }

    /// Open a link that didn't come as a URL — a tapped coach-comment
    /// notification (NS-54) — on the same rules: parked while signed out.
    func open(_ link: DeepLink, signedIn: Bool) {
        let route = Self.route(for: link)
        guard signedIn else {
            // Held rather than dropped: the destination outlives the sign-in detour.
            pending = route
            return
        }
        if let route { show(route) } else { tab = .events; eventsPath = [] }
    }

    /// Apply a link that arrived while signed out. Called once auth settles.
    func applyPending() {
        guard let route = pending else { return }
        pending = nil
        show(route)
    }

    /// nil means the dashboard, which is the empty path rather than a destination.
    private static func route(for link: DeepLink) -> Route? {
        switch link {
        case .dashboard: nil
        case .event(let id): .event(id)
        case .editEvent(let id): .eventForm(.edit(id))
        case .newEvent(let track): .eventForm(.new(presetTrack: track))
        case .track(let id): .track(id)
        case .vehicle(let id): .vehicle(id)
        case .settings: .settings
        case .shared(let slug): .shared(slug: slug)
        case .sharedItem(let kind, let token): .sharedItem(kind: kind, token: token)
        case .coachInvite(let token): .coachInvite(token: token)
        case .comment(let target): commentRoute(target)
        }
    }

    /// Where a tapped comment notification lands (NS-54): the lap, or the event
    /// for a comment on a whole session — in a student's logbook when the
    /// recipient is their coach. The page's own read marks it seen.
    static func commentRoute(_ target: CommentPushTarget) -> Route {
        let own: Route = if let lapId = target.lapId {
            .lap(eventId: target.eventId, sessionId: target.sessionId, lapId: lapId)
        } else {
            .event(target.eventId)
        }
        guard let studentId = target.studentId else { return own }
        return LogbookOwner.student(id: studentId, name: nil, pro: false).link(own)
    }

    /// Rewrite temp ids in the path once their creates have flushed.
    ///
    /// The web app does the same to `location.hash` (`onSyncChange` in `app.js`): an
    /// event created offline is `-3` until the queue drains, and a screen parked on
    /// it has to follow the row to its real id or it starts 404ing against the
    /// server the moment connectivity returns.
    func remapTempIds(_ resolve: (Int) -> Int?) {
        // All three move together, and the orphan check waits for the last: a
        // form on either stack would otherwise be checked against the draft
        // while one of the two still named the temp id.
        remapping = true
        eventFormDraft = eventFormDraft?.remapped(resolve)
        heldObjects = Dictionary(
            heldObjects.map { (Self.remapped([$0.key], resolve)[0], $0.value) },
            uniquingKeysWith: { first, _ in first }
        )
        heldFields = Dictionary(
            heldFields.map { (Self.remapped([$0.key], resolve)[0], $0.value) },
            uniquingKeysWith: { first, _ in first }
        )
        eventsPath = Self.remapped(eventsPath, resolve)
        garagePath = Self.remapped(garagePath, resolve)
        remapping = false
        dropOrphanedDraft()
    }

    private static func remapped(_ routes: [Route], _ resolve: (Int) -> Int?) -> [Route] {
        routes.map { route in
            switch route {
            case .event(let id):
                guard OfflineStore.isTemp(id), let real = resolve(id) else { return route }
                return .event(real)
            case .eventForm(.edit(let id)):
                guard OfflineStore.isTemp(id), let real = resolve(id) else { return route }
                return .eventForm(.edit(real))
            case .record(let id):
                guard let id, OfflineStore.isTemp(id), let real = resolve(id) else { return route }
                return .record(eventId: real)
            case .importVideo(let id, let incoming, let forNewEvent):
                guard let id, OfflineStore.isTemp(id), let real = resolve(id) else { return route }
                return .importVideo(eventId: real, incoming: incoming, forNewEvent: forNewEvent)
            case .setupForm(let id, let day, let startFrom):
                // An event created offline can have its setup logged before the
                // create flushes; the held draft follows the route's new key.
                guard OfflineStore.isTemp(id), let real = resolve(id) else { return route }
                return .setupForm(eventId: real, day: day, startFrom: startFrom)
            case .lap(let eventId, let sessionId, let lapId):
                // Three ids, any of which can be temp: an event, a session and a
                // lap can each be created offline. Each follows its own row.
                return .lap(
                    eventId: Self.followed(eventId, resolve),
                    sessionId: Self.followed(sessionId, resolve),
                    lapId: Self.followed(lapId, resolve)
                )
            case .sessionCompare(let eventId, let sessionId, let lapId):
                return .sessionCompare(
                    eventId: Self.followed(eventId, resolve),
                    sessionId: Self.followed(sessionId, resolve),
                    lapId: lapId.map { Self.followed($0, resolve) }
                )
            case .sessionComment(let eventId, let sessionId, let coachId):
                // A comment can't be sent about a session that hasn't synced,
                // but the page can be open while it does; it follows its rows.
                return .sessionComment(
                    eventId: Self.followed(eventId, resolve),
                    sessionId: Self.followed(sessionId, resolve),
                    coachId: coachId
                )
            case .trackMap(.session(let eventId, let sessionId)):
                // A session recorded offline can open on the map before it
                // syncs (Line mode, from the cache); it follows its rows.
                return .trackMap(source: .session(
                    eventId: Self.followed(eventId, resolve),
                    sessionId: Self.followed(sessionId, resolve)
                ))
            // A vehicle id is never temp: garage writes don't queue offline, so a
            // vehicle only ever exists once the server has given it a real id.
            // A student's ids are never temp either: a coach cannot write to the
            // logbook, so every row in it came from the server. Nor are the
            // sample's, which are its files' own.
            // A shared item is someone else's, read by its token: no id in it is ours.
            case .track, .leaderboard, .vehicle, .vehicleSetup, .settings, .shared, .sharedItem, .eventForm(.new),
                 .wrapped, .coaching, .profile, .coachInvite, .student, .sample, .trackDaysGuide, .spreadsheetHelp,
                 .trackMap(.leaderboardLap), .youtubeUpload:
                return route
            }
        }
    }

    /// A temp id's real one when the store has it; any other id as it is.
    private static func followed(_ id: Int, _ resolve: (Int) -> Int?) -> Int {
        guard OfflineStore.isTemp(id), let real = resolve(id) else { return id }
        return real
    }
}
