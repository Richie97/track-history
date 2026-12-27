import AuthenticationServices
import Foundation
import UIKit
import OSLog
import TrackEvolutionKit

/// Sign-in, sign-out, and who's signed in.
///
/// The whole flow already exists server-side (`src/routes/auth.ts`) and this
/// changes none of it: generate a PKCE verifier, open
/// `/auth/login?client=app&code_challenge=…` **in the system browser** (Google
/// forbids OAuth in an embedded web view), catch the `trackevolution://auth?code=`
/// redirect, and trade the code for a bearer token within its 60-second life.
@MainActor
@Observable
final class AuthController {
    private static let log = Logger(subsystem: "app.trackevolution", category: "auth")

    enum State: Equatable {
        case unknown
        case signedOut
        case signingIn
        /// Signed in. `Me` is nil until the account loads — which it might not, if
        /// the app started offline; that is not the same as being signed out.
        case signedIn(Me?)
    }

    private(set) var state: State = .unknown {
        didSet {
            switch state {
            // `/me`'s count is the newest word on unread comments whenever an
            // account arrives; the inbox keeps it until the next one.
            case .signedIn(let me): if let n = me?.user.commentsUnread { inbox.setUnread(n) }
            case .signedOut: inbox.clear()
            case .unknown, .signingIn: break
            }
        }
    }
    /// Which buttons the sign-in screen should draw. Apple only when the server
    /// advertises it — seeded from what this server said last time, so a failed
    /// fetch doesn't silently drop back to Google-only. See `refreshProviders`.
    private(set) var providers: AuthProviders
    /// Surfaced by the sign-in screen; a failed exchange must read as retryable,
    /// because it is — with a fresh code.
    var error: String?

    /// The signed-in account, when it has loaded.
    var me: Me? {
        if case .signedIn(let me) = state { return me }
        return nil
    }

    /// A token exists, whether or not the account has loaded. What `StoreController`
    /// asks before posting a transaction: a purchase needs an account to land on.
    var isSignedIn: Bool {
        if case .signedIn = state { return true }
        return false
    }

    /// The account's tier as the server last said it (NS-32). Nil when nothing has
    /// loaded, which the Kit's predicates read as free. Offline, this is the cached
    /// `/api/me` — and the value the recorder and import gates deliberately trust.
    var entitlement: Entitlement? {
        me?.entitlement
    }

    /// A billing route answered with the fresh entitlement: keep the account in step
    /// without a round trip, so Settings and the gates agree at once.
    func applyEntitlement(_ entitlement: Entitlement) {
        guard var current = me else { return }
        current.entitlement = entitlement
        state = .signedIn(current)
    }

    /// Coach comments (NS-52) waiting to be read, both roles: the one value
    /// the dashboard's card, Settings' Coaching row and the Coaching page read
    /// (`CommentInbox`), so a thread read beside the dashboard at expanded
    /// width clears the card the same moment.
    let inbox: CommentInbox

    var commentsUnread: Int { inbox.unread }

    /// A fresher count than the cached account's, from a `/me` another screen
    /// read (the dashboard's).
    func setCommentsUnread(_ count: Int?) {
        if let count { inbox.setUnread(count) }
    }

    /// `POST …/comments/seen` marked `seen` comments read: the count drops by as
    /// many at once, and the feed is read again.
    func noteCommentsSeen(_ seen: Int) async {
        await inbox.seen(seen)
    }

    // MARK: - YouTube (NS-46)

    /// The newest answer about each clip's YouTube upload this session — the
    /// form's 202 and every poll — keyed by clip id. The event detail's
    /// `clip.youtube` is only as fresh as its last read, and the form is a
    /// different page from the lap that shows the status line, so the two share
    /// this. An entry goes once the event has been re-read past it.
    private(set) var youtubeUploads: [Int: YouTubeUpload] = [:]

    func noteYouTubeUpload(_ clipId: Int, _ upload: YouTubeUpload) {
        youtubeUploads[clipId] = upload
    }

    func forgetYouTubeUploads() {
        youtubeUploads = [:]
    }

    /// What a lap's video offers, with the freshest upload state known.
    func youtubeOffer(for clip: LapClip, readOnly: Bool) -> YouTubeOffer {
        var clip = clip
        if let latest = youtubeUploads[clip.id] {
            clip.youtube = LapClipYouTube(
                status: latest.status, videoId: clip.youtube?.videoId, url: latest.url, privacy: latest.privacy
            )
        }
        return YouTubeUpload.youtubeOffer(clip, entitlement, me?.user.youtube, readOnly)
    }

    /// Connect a YouTube channel: a single-use ticket address from the server,
    /// opened in the system browser, coming back to
    /// `trackevolution://youtube?result=…`. Answers `connected`, `denied` or
    /// `error` (`YOUTUBE_RESULT_TEXT`'s keys), or nil when the browser was
    /// dismissed. The account is re-read either way.
    func connectYouTube() async -> String? {
        let result: String?
        do {
            let url = try await api.youTubeConnectURL()
            let callback = try await webAuth.authenticate(url: url, callbackScheme: TrackEvolutionKit.callbackScheme)
            result = YouTubeUpload.connectResult(callback)
        } catch is CancellationError {
            result = nil
        } catch let authError as ASWebAuthenticationSessionError where authError.code == .canceledLogin {
            result = nil
        } catch {
            result = "error"
        }
        await refreshAccount()
        return result
    }

    /// Re-fetch the account, best effort. Failing leaves whatever was there — the
    /// caller has usually just applied a fresher entitlement than the cache holds.
    /// The fetch itself writes the offline cache, which is the point: the paddock
    /// gate reads the cached `/api/me`.
    func refreshAccount() async {
        guard isSignedIn, let fresh = try? await api.me() else { return }
        state = .signedIn(fresh)
    }

    /// The prep list a new event's checklist starts from: the user's own when they
    /// have edited one in Settings, else the app's built-in default.
    ///
    /// It lives here rather than being re-fetched per screen because two screens
    /// need it — the event page's "Use my list" button and the Settings editor —
    /// and they must not disagree the moment one of them changes it.
    var checklistTemplate: [String] {
        me?.user.effectiveChecklistTemplate ?? EventDates.DEFAULT_CHECKLIST
    }

    /// Whether the list above is the user's own rather than the built-in default.
    var hasCustomChecklistTemplate: Bool {
        me?.user.checklistTemplate != nil
    }

    /// Save a new template, and keep the cached account in step so the event page
    /// agrees without a round trip. An empty list clears it.
    func setChecklistTemplate(_ items: [String]) async throws {
        try await api.updateChecklistTemplate(items)
        guard var current = me else { return }
        current.user.checklistTemplate = items.isEmpty ? nil : items
        state = .signedIn(current)
    }

    /// The unit system the logbook is shown in — the account's choice, imperial
    /// until the account loads (what the app always showed, and the server's own
    /// answer for an account that never chose). Installed as the `\.unitSystem`
    /// environment value by `TrackEvolutionApp`, which is how the charts read it.
    var units: UnitSystem {
        me?.user.effectiveUnits ?? Units.DEFAULT_UNITS
    }

    /// Save a new unit system, and keep the cached account in step so every screen
    /// re-renders in it without a round trip. Display-only on the server too:
    /// nothing stored changes, so switching is safe to do on a whim.
    func setUnits(_ units: UnitSystem) async throws {
        try await api.setUnits(units)
        guard var current = me else { return }
        current.user.units = units
        state = .signedIn(current)
    }

    /// Heart rate's switch (NS-63), live only: off deletes what is stored, and
    /// that is not a thing to replay later.
    func setHeartRate(on: Bool) async throws {
        try await api.setHeartRate(on: on)
        guard var current = me else { return }
        current.user.heartRate = on
        state = .signedIn(current)
        // The stored copy of the account follows, so a start with no signal finds
        // the switch as it was left. The answer isn't used: it may be that copy.
        _ = try? await api.me()
    }

    let api: APIClient
    let server: ServerSettings
    /// The AI Coach's provider keys, in this device's Keychain (#320).
    let aiCoach: AICoachStore
    private let tokens: KeychainTokenStore
    private let webAuth: any WebAuthenticating
    private let providersStore: AuthProvidersStore

    init(
        tokens: KeychainTokenStore = KeychainTokenStore(),
        server: ServerSettings = ServerSettings(),
        webAuth: (any WebAuthenticating)? = nil,
        providersStore: AuthProvidersStore = AuthProvidersStore()
    ) {
        self.tokens = tokens
        self.server = server
        self.providersStore = providersStore
        self.providers = providersStore.providers(for: server.url)
        // The offline cache and write queue (NS-21). If it can't be opened the app
        // still works, online-only — better than refusing to launch.
        let offline = try? OfflineStore(url: Self.offlineStoreURL())
        if offline == nil {
            Self.log.error("offline store unavailable; running online-only")
        }
        let api = APIClient(baseURL: server.url, tokens: tokens, offline: offline)
        self.api = api
        self.aiCoach = AICoachStore { server.url.host() }
        self.inbox = CommentInbox { try await api.commentFeed() }
        self.webAuth = webAuth ?? WebAuthSession()
    }

    private static func offlineStoreURL() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL.temporaryDirectory
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base.appending(path: "offline.sqlite")
    }

    // MARK: - Launch

    /// Decide what to show at launch, and refresh who's signed in.
    func restore() async {
        #if DEBUG
        // Test hook: the Keychain outlives an app reinstall in the simulator, so
        // the UI test needs a way to start from a genuinely signed-out state.
        //   xcrun simctl launch <device> app.trackevolution -resetAuth
        if ProcessInfo.processInfo.arguments.contains("-resetAuth") {
            tokens.clear()
        }
        // Test hook: start signed in with a session the *test* obtained, so a suite
        // that isn't about signing in doesn't have to sign in.
        //   xcrun simctl launch <device> app.trackevolution -authToken <session>
        //
        // This is not a way around authentication — it is a way around the
        // *browser*. The token is a real one, minted by the dev server's `DEV_MODE`
        // bypass through the same PKCE exchange the app performs, and it is rejected
        // like any other if it is wrong. What it skips is `ASWebAuthenticationSession`:
        // a system service these suites do not mean to exercise, which on this
        // machine takes the app down with an XPC fault inside BoardServices before
        // any assertion runs — leaving every screen test unrunnable for reasons that
        // have nothing to do with the screens. `SignInUITests` still drives the real
        // browser flow, so the coverage moves rather than disappears.
        //
        // DEBUG-only, so no release build can carry it, and it is applied *after*
        // -resetAuth so the pair reads in the order it happens: clear, then seed.
        if let token = Self.launchArgument("-authToken") {
            tokens.save(token)
        }
        #endif
        // Deliberately *not* awaited. This used to gate the auth decision, which
        // put a launch-blocking network request in front of every cold start: on a
        // weak connection the app sat on its launch spinner until `/auth/providers`
        // timed out — a minute of nothing — and only then showed a sign-in screen
        // whose Apple button the failed request had just hidden. Nothing here needs
        // the answer; `SignInScreen` asks for itself when it appears.
        Task { await refreshProviders() }
        guard tokens.isSignedIn else {
            state = .signedOut
            return
        }
        do {
            state = .signedIn(try await api.me())
        } catch let error as APIError where error.isUnauthorized {
            // Expired or revoked server-side: drop to sign-in, don't retry.
            handleUnauthorized()
        } catch {
            // Offline at launch is not signed out — keep the token and carry on.
            Self.log.notice("could not refresh the account: \(error.localizedDescription, privacy: .public)")
            state = .signedIn(nil)
        }
    }

    #if DEBUG
    /// The value after a `-flag value` launch argument, if it is there.
    ///
    /// Read from `ProcessInfo` rather than `UserDefaults`: the argument domain would
    /// answer too, but `-resetAuth` beside it is a bare flag that `UserDefaults`
    /// would parse as taking the *next* argument as its value. One reader for both
    /// keeps that from mattering.
    private static func launchArgument(_ flag: String) -> String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else {
            return nil
        }
        let value = arguments[index + 1]
        return value.hasPrefix("-") ? nil : value
    }
    #endif

    /// Ask the server which sign-in buttons to draw, and remember the answer.
    ///
    /// A failure deliberately leaves the last known answer standing rather than
    /// downgrading to Google-only — see `AuthProvidersStore` for why that matters.
    func refreshProviders() async {
        guard let advertised = try? await api.authProviders() else { return }
        providers = advertised
        providersStore.save(advertised, for: server.url)
    }

    // MARK: - Sign in

    func signIn(with provider: AuthProvider) async {
        state = .signingIn
        error = nil
        let pkce = PKCE()
        guard let url = await api.signInURL(provider: provider, challenge: pkce.challenge) else {
            fail("That server URL isn't valid.")
            return
        }
        do {
            let callback = try await webAuth.authenticate(
                url: url,
                callbackScheme: TrackEvolutionKit.callbackScheme
            )
            try await complete(callback: callback, verifier: pkce.verifier)
        } catch is CancellationError {
            state = .signedOut
        } catch let authError as ASWebAuthenticationSessionError
            where authError.code == .canceledLogin {
            state = .signedOut
        } catch let apiError as APIError {
            // The code is burned on first use, so there is nothing to retry with —
            // starting over is the recovery, and the message says so.
            fail("\(apiError.message) Try signing in again.")
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// Finish a flow from the `trackevolution://auth?code=…` redirect.
    private func complete(callback: URL, verifier: String) async throws {
        guard let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "code" })?.value
        else {
            throw APIError.server(status: 400, message: "The sign-in redirect carried no code.")
        }
        let token = try await api.exchange(code: code, verifier: verifier)
        tokens.save(token)
        state = .signedIn(try await api.me())
        Self.log.notice("signed in")
    }

    // MARK: - Sign out

    /// Revoke server-side, then clear the token. Cached logbook data goes too, once
    /// NS-21 has a cache — a shared device must not keep the previous user's
    /// history.
    func signOut() async {
        try? await api.logout()
        tokens.clear()
        // A shared device must not retain the previous user's logbook or their
        // unsent writes — nor their lap videos waiting to upload.
        await api.clearOffline()
        AppServices.clips.clear()
        AppServices.heart.clear()
        youtubeUploads = [:]
        // …nor the AI Coach keys they pay for (#320).
        aiCoach.clear()
        state = .signedOut
    }

    /// A 401 from anywhere means the session is gone. Clear and show sign-in; never
    /// silently retry.
    func handleUnauthorized() {
        tokens.clear()
        state = .signedOut
    }

    /// Replay anything queued — called when the app comes back to the foreground.
    func syncNow() async {
        await api.flushQueue()
    }

    // MARK: - Server override

    /// Point the app at another instance — `wrangler dev`, or a self-hosted deploy.
    func useServer(_ url: URL) async {
        server.url = url
        await api.setServerURL(url)
        tokens.clear()
        // Another server means another logbook: keeping the old cache would show one
        // user's data under another's account.
        await api.clearOffline()
        AppServices.clips.clear()
        AppServices.heart.clear()
        aiCoach.clear()
        state = .signedOut
        // Another server, another set of buttons — drop to its own last known
        // answer rather than leaving the previous server's on screen.
        providers = providersStore.providers(for: url)
        await refreshProviders()
    }

    private func fail(_ message: String) {
        error = message
        state = .signedOut
    }
}

/// The web sign-in step, behind a protocol so the controller is testable without a
/// browser.
@MainActor
protocol WebAuthenticating {
    func authenticate(url: URL, callbackScheme: String) async throws -> URL
}

/// `ASWebAuthenticationSession`: the system browser, sharing Safari's cookies.
///
/// `prefersEphemeralWebBrowserSession` stays **false** on purpose — reusing an
/// existing Google session is the difference between a two-tap sign-in and
/// retyping a password.
@MainActor
final class WebAuthSession: NSObject, WebAuthenticating {
    /// **Load-bearing.** `ASWebAuthenticationSession` must be retained until its
    /// completion handler runs: as a local it is released the moment `start()`
    /// returns, the browser sheet closes again immediately, and the completion
    /// handler never fires — which reads as "sign-in does nothing", with the UI
    /// stuck on its spinner forever.
    private var session: ASWebAuthenticationSession?

    func authenticate(url: URL, callbackScheme: String) async throws -> URL {
        // A second tap while one is in flight would otherwise strand the first
        // continuation.
        session?.cancel()
        return try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(
                url: url, callbackURLScheme: callbackScheme
            ) { [weak self] callback, error in
                MainActor.assumeIsolated { self?.session = nil }
                if let callback {
                    continuation.resume(returning: callback)
                } else {
                    continuation.resume(throwing: error ?? CancellationError())
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            if !session.start() {
                self.session = nil
                continuation.resume(
                    throwing: APIError.transport(
                        "Couldn't open the sign-in browser. Check the server URL is http or https."
                    )
                )
            }
        }
    }
}

extension WebAuthSession: ASWebAuthenticationPresentationContextProviding {
    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            // Any window will do as an anchor, and there must be one — falling
            // back to a bare `ASPresentationAnchor()` would hand the system an
            // unattached window and the sheet would never appear.
            let windows = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap(\.windows)
            return windows.first(where: \.isKeyWindow) ?? windows.first ?? ASPresentationAnchor()
        }
    }
}

/// Which server the app talks to, persisted. The Capacitor shell had a
/// server-settings panel for pointing at `wrangler dev`; this is its equivalent.
///
/// Note the server's `DEV_MODE` bypass only answers on `localhost`, `127.0.0.1`,
/// `[::1]` and `10.0.2.2` — a real device on the LAN reaches the dev server but
/// still has to use real OAuth.
@Observable
final class ServerSettings {
    static let storageKey = "server.url"

    private let defaults: UserDefaults

    var url: URL {
        didSet { defaults.set(url.absoluteString, forKey: Self.storageKey) }
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        url = defaults.string(forKey: Self.storageKey).flatMap(URL.init(string:))
            ?? TrackEvolutionKit.defaultBaseURL
    }

    var isDefault: Bool { url == TrackEvolutionKit.defaultBaseURL }
}
