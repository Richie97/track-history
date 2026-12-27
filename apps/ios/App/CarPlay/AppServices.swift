import Foundation

/// The app's long-lived objects, in one place.
///
/// This exists for CarPlay. A `CPTemplateApplicationScene` is built by UIKit, outside
/// the SwiftUI view tree, so it has no `@Environment` to read — and NS-19 is explicit
/// that the car screen must drive **the same recorder object the phone UI uses**, not
/// a copy kept in step. The Capacitor app needed a plugin, a notification centre and a
/// mirrored state struct to achieve that across the JS bridge; natively it is a shared
/// reference.
///
/// `TrackEvolutionApp` seeds its `@State` from here rather than constructing its own,
/// so there is exactly one recorder, one auth controller and one theme store however
/// many scenes are attached.
@MainActor
enum AppServices {
    static let theme = ThemeStore()
    /// The lap stage's remembered sync mode (NS-51), per device like the theme.
    static let syncMode = SyncModeStore()
    /// One recorder for the whole app: navigating away, locking the phone, or
    /// plugging into a head unit must not end a recording.
    static let recorder = RecordingController()
    static let auth = AuthController()
    /// Start/stop for callers with no UI — today CarPlay, tomorrow anything else that
    /// has to record without a screen.
    static let remote = RemoteRecorder(recorder: recorder, auth: auth)
    /// The App Store (NS-32): one listener on `Transaction.updates` for the life of
    /// the process, started by `TrackEvolutionApp.init` rather than by any view.
    static let store = StoreController(auth: auth)
    /// Best-lap clips (NS-45): cut at save, uploaded by a background session that
    /// outlives every view — and the process — so it is one object for the app.
    static let clips = ClipUploader(auth: auth)
    /// Coach-comment notifications (NS-54): the FCM token, its registration,
    /// and where a tapped notification goes. One per process, because the
    /// notification centre and Messaging each take exactly one delegate.
    static let push = PushController(auth: auth)
    /// Heart rate on laps (NS-63): the looking goes on after the screen that
    /// saved the session has closed, so it is one object for the app.
    static let heart = HeartRateController(auth: auth)
}
