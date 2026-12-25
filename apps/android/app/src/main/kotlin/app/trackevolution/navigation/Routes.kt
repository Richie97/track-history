package app.trackevolution.navigation

import app.trackevolution.core.DeepLink
import app.trackevolution.core.model.ItemShareKind
import kotlinx.serialization.Serializable

/**
 * The logbook's routes (NS-26).
 *
 * Type-safe rather than string templates: a route is a `@Serializable` class,
 * so its arguments are checked by the compiler and a renamed field breaks the
 * build instead of a tap. The set mirrors iOS's `Route` enum, which is what
 * keeps `DeepLink` — the shared, unit-tested routing table in `:core` — able to
 * feed both clients.
 */
public sealed interface Route {

    @Serializable
    public data object Dashboard : Route

    /**
     * [student] set is that driver's event, read by their coach (NS-38) — the
     * same destination and screen, read-only, through the coach mount. The
     * same optional field rides on every logbook route a coach can reach, so
     * the owner's pages are reused rather than copied.
     */
    @Serializable
    public data class Event(val id: Int, val student: Int? = null, val sample: Boolean = false) : Route

    /**
     * One route for both "new" and "edit", as iOS does with `EventFormTarget`.
     * [editId] null means a new event; [presetTrack] is the track page's
     * "+ Add event at <track>" carrying its name across, and [presetCar] a car
     * page's "Add an event" (#342) carrying the car's.
     */
    /**
     * One day's setup sheet, logged or edited (NS-40). [startFrom] is a sheet to
     * open the form with instead of the day's own or the copy-forward prefill —
     * the pressure loop's next-day sheet with its suggested colds — carried as
     * its JSON, since a route argument has to be a Bundle value. Not a
     * `DeepLink` case: the web reaches the notebook only from the event page.
     */
    @Serializable
    public data class SetupForm(val eventId: Int, val day: Int, val startFrom: String? = null) : Route

    /**
     * One entry of a car's dated baseline setup (NS-61), from the car page's
     * Setup section: [date] is the entry being edited, null for a new one. A
     * destination in the Garage graph, never a dialog. Not a `DeepLink` case.
     */
    @Serializable
    public data class VehicleSetup(val vehicleId: Int, val date: String? = null) : Route

    @Serializable
    public data class EventForm(
        val editId: Int? = null,
        val presetTrack: String? = null,
        val presetCar: String? = null,
    ) : Route

    @Serializable
    public data class Track(val id: Int, val student: Int? = null, val sample: Boolean = false) : Route

    /**
     * Compare any two laps with telemetry at one track (#165). [lapA] and
     * [lapB] are lap ids to open on — a Corners row's two laps (NS-59) — and
     * absent for the ordinary door, which opens on the default picks.
     */
    @Serializable
    public data class CompareLaps(
        val trackId: Int,
        val student: Int? = null,
        val lapA: Int? = null,
        val lapB: Int? = null,
        val sample: Boolean = false,
    ) : Route

    /**
     * A track's leaderboard, behind the track page's button. Keyed by the
     * viewer's own track, because that is what the server keys the board on.
     * Not a `DeepLink` case: the web reaches it as `#/track/:id/leaderboard`,
     * a hash the share page never advertises.
     */
    @Serializable
    public data class Leaderboard(val trackId: Int) : Route

    /**
     * One leaderboard row, opened (NS-35). [trackId] is the viewer's own track,
     * because a shared lap is only reachable from a track the viewer has — the
     * server checks that, so this is not merely how the screen finds its way
     * back.
     *
     * Deliberately **not** a `DeepLink` case: a lap id is only meaningful next
     * to the leaderboard it came from, and a link to one would go stale the
     * moment its owner set a faster lap or turned sharing off.
     */
    @Serializable
    public data class LeaderboardLap(val trackId: Int, val lapId: Int) : Route

    @Serializable
    public data object Settings : Route

    /**
     * *Your first track day*, the docs site's guide, in an in-app web view —
     * from the dashboard's first-run card and from Settings. In the Events
     * graph beside Settings.
     */
    @Serializable
    public data object TrackDaysGuide : Route

    /**
     * How to bring in a spreadsheet of past track days (NS-64): a page of
     * words, since the import itself is on the web.
     */
    @Serializable
    public data object SpreadsheetHelp : Route

    /**
     * A car's page: its logbook for every account, and for Pro its consumables
     * and wear (NS-37). Lives in the Garage tab's graph.
     */
    @Serializable
    public data class Vehicle(val id: Int) : Route

    /** The Garage tab's root: a tile per car and **+ Add car** (NS-37). */
    @Serializable
    public data object Garage : Route

    /** The recorder. Null [eventId] is a recording with no event yet (NS-18). */
    @Serializable
    public data class Record(val eventId: Int? = null) : Route

    /**
     * Video telemetry import: the chooser half. [eventId] is the event whose
     * page it was opened from, pre-selected in the review that follows; null
     * for a clip handed in by the share sheet.
     *
     * [forNewEvent] is the New Event form's door: there is no event to save
     * onto yet, so the review hands its session drafts back to the form
     * ([RecordingFlow.staged]) instead of posting them, and the form posts
     * them itself once the event exists. Same chooser, same review — only
     * where the sessions go differs.
     */
    @Serializable
    public data class Import(val eventId: Int? = null, val forNewEvent: Boolean = false) : Route

    @Serializable
    public data class Shared(val slug: String) : Route

    /**
     * One shared event or session (NS-48), lap or two-lap comparison (NS-56),
     * where a `/share/(e|s|l|c)/<token>` App Link lands. [kind] is the link's one-letter
     * prefix (`ItemShareKind.prefix`) rather than the enum, so the argument is a
     * plain string. The token is the link's whole permission: it rides the back
     * stack's saved state and never reaches analytics.
     */
    @Serializable
    public data class SharedItem(val kind: String, val token: String) : Route {
        /** The link's kind; an unknown prefix (never produced by `DeepLink`) reads as an event. */
        val itemKind: ItemShareKind get() = ItemShareKind.forPrefix(kind) ?: ItemShareKind.EVENT
    }

    /**
     * One lap of one session, from its row on the event page (#268). Carries
     * the event id because the screen reads the event detail — the same cached
     * read the page made — and finds the session and lap in it. Not a
     * `DeepLink` case: a lap id means nothing away from the page it came from.
     */
    @Serializable
    public data class Lap(
        val eventId: Int,
        val sessionId: Int,
        val lapId: Int,
        val student: Int? = null,
        val sample: Boolean = false,
    ) : Route

    /**
     * A session's multi-lap channel overlay as a destination of its own (#268)
     * — the panel the session card used to inline. [lapId] is the lap to light
     * first, beside the session's best; null lights the best alone.
     */
    @Serializable
    public data class SessionCompare(
        val eventId: Int,
        val sessionId: Int,
        val lapId: Int? = null,
        val student: Int? = null,
        val sample: Boolean = false,
    ) : Route

    /**
     * The racing line on a real map (NS-53): one session's best lap
     * ([eventId] + [sessionId], with [student] for a coach's view), or one
     * leaderboard row ([trackId] + [lapId]). Flat nullable ids rather than a
     * nested source, because a route argument has to be a Bundle value;
     * [source] is the two halves as a value. A plain `composable`, not a
     * `pageComposable`: a map wants the whole pane. Not a `DeepLink` case.
     */
    @Serializable
    public data class TrackMap(
        val eventId: Int? = null,
        val sessionId: Int? = null,
        val trackId: Int? = null,
        val lapId: Int? = null,
        val student: Int? = null,
    ) : Route {
        val source: app.trackevolution.screens.MapSource
            get() = if (trackId != null && lapId != null) {
                app.trackevolution.screens.MapSource.LeaderboardLap(trackId, lapId)
            } else {
                app.trackevolution.screens.MapSource.Session(eventId ?: 0, sessionId ?: 0)
            }

        public companion object {
            public fun session(eventId: Int, sessionId: Int, student: Int? = null): TrackMap =
                TrackMap(eventId = eventId, sessionId = sessionId, student = student)

            public fun leaderboardLap(trackId: Int, lapId: Int): TrackMap = TrackMap(trackId = trackId, lapId = lapId)
        }
    }

    /**
     * The *Upload to YouTube* form for one best-lap clip (NS-46), from its lap
     * page. A clip only exists on a real lap, so nothing here is ever a temp
     * id; never under a student (a coach can't publish a student's video), and
     * not a `DeepLink` case.
     */
    @Serializable
    public data class YouTubeUpload(val clipId: Int) : Route

    /**
     * Season Wrapped (NS-36): one calendar year as a story of cards, opened from
     * the dashboard's November banner. It **owns the window** — the scaffold
     * drops to one pane for it, as for the recorder — and it is not a
     * `DeepLink` case: the web's `#/wrapped/:year` is a web route, and the app's
     * door is the banner.
     */
    @Serializable
    public data class Wrapped(val year: Int) : Route

    /**
     * Share with a coach (NS-38): your students, your coaches, invite links and
     * the driver profile card. Reached from Settings; in the Events graph, as
     * Settings is.
     */
    @Serializable
    public data object Coaching : Route

    /** The driver-profile form (NS-38), built from `Profile.PROFILE_GROUPS`. */
    @Serializable
    public data object Profile : Route

    /**
     * The screen an invite link lands on (NS-38). The token is the link's
     * single-use secret; it rides the back stack's saved state, never a URL.
     */
    @Serializable
    public data class CoachInvite(val token: String) : Route

    /**
     * A student's logbook, read by their coach (NS-38): their dashboard — a
     * pushed destination on the Events tab, **not** a third tab. Everything
     * under it is an owner route carrying `student`.
     */
    @Serializable
    public data class Student(val id: Int) : Route

    /**
     * A student's car (NS-38). Its own route rather than [Vehicle] with a
     * student, because [Vehicle] lives in the Garage graph and a coach reading a
     * student's car is still in the Events tab — the coach's own Garage is not
     * where the student's cars are.
     */
    @Serializable
    public data class StudentVehicle(val studentId: Int, val vehicleId: Int) : Route

    /**
     * The sample logbook's front page (NS-64), a made-up driver's, from the
     * dashboard's first-run card and from Settings. The pages under it are the
     * owner routes with `sample` set, as a student's carry `student`; the map
     * viewer has no such flag, since the circuit is nowhere.
     */
    @Serializable
    public data object Sample : Route

    /** The sample driver's car: its own route for [StudentVehicle]'s reason. */
    @Serializable
    public data class SampleVehicle(val vehicleId: Int) : Route
}

/**
 * The student whose logbook a route shows (NS-38), or null for the account's
 * own. The one place that knows which routes can carry one.
 */
public val Route.studentId: Int?
    get() = when (this) {
        is Route.Student -> id
        is Route.StudentVehicle -> studentId
        is Route.Event -> student
        is Route.Track -> student
        is Route.CompareLaps -> student
        is Route.Lap -> student
        is Route.SessionCompare -> student
        is Route.TrackMap -> student
        else -> null
    }

/**
 * Where a parsed deep link lands.
 *
 * Null means the dashboard — an empty back stack rather than a screen pushed on
 * top of one, which is why it is not simply [Route.Dashboard].
 *
 * `DeepLink.Vehicle` sent people to the dashboard while the garage was deferred
 * on Android; NS-31 built it, so it now lands on the car. An id that doesn't
 * parse never becomes a `DeepLink.Vehicle` in the first place, so nothing here
 * has to defend against one.
 */
public fun routeFor(link: DeepLink): Route? = when (link) {
    is DeepLink.Dashboard -> null
    is DeepLink.Event -> Route.Event(link.id)
    is DeepLink.EditEvent -> Route.EventForm(editId = link.id)
    is DeepLink.NewEvent -> Route.EventForm(presetTrack = link.presetTrack)
    is DeepLink.Track -> Route.Track(link.id)
    is DeepLink.Settings -> Route.Settings
    is DeepLink.Shared -> Route.Shared(link.slug)
    is DeepLink.SharedItem -> Route.SharedItem(link.kind.prefix, link.token)
    is DeepLink.Vehicle -> Route.Vehicle(link.id)
    // Parked until sign-in by `PendingInvite` before it ever gets here; mapped
    // anyway so the table has no hole.
    is DeepLink.CoachInvite -> Route.CoachInvite(link.token)
    // A tapped coach-comment notification (NS-54): the lap, else the event,
    // in the student's logbook when the recipient was their coach.
    // Back from connecting YouTube (NS-46): Settings is where the outcome is
    // said — `MainActivity` has already re-read `/me` and parked the sentence.
    is DeepLink.YouTubeConnect -> Route.Settings
    is DeepLink.CommentPush -> when (val lapId = link.lapId) {
        null -> Route.Event(link.eventId, student = link.studentId)
        else -> Route.Lap(link.eventId, link.sessionId, lapId, student = link.studentId)
    }
}

/**
 * The signed-in shell's two tabs (NS-37): the logbook and the garage.
 *
 * Settings is not a third tab — it stays behind the dashboard's top bar, and so
 * lives in the Events graph.
 */
public enum class AppTab { Events, Garage }

/** The Events tab's nested graph; its start destination is [Route.Dashboard]. */
@Serializable
public data object EventsGraph

/** The Garage tab's nested graph; its start destination is [Route.Garage]. */
@Serializable
public data object GarageGraph

/**
 * Which tab a route lives in — iOS's `Route.tab`. Deep links and cross-tab
 * navigation read it to switch the tab *before* navigating, which is what makes
 * `/vehicle/:id` land in the Garage at every width. Everything but the car and
 * the garage itself belongs to the logbook.
 */
public val Route.tab: AppTab
    get() = when (this) {
        is Route.Vehicle, is Route.VehicleSetup, Route.Garage -> AppTab.Garage
        else -> AppTab.Events
    }

/** The start destination of a tab's graph — what `popUpTo` resets it to. */
public val AppTab.root: Route
    get() = when (this) {
        AppTab.Events -> Route.Dashboard
        AppTab.Garage -> Route.Garage
    }
