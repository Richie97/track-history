package app.trackevolution.navigation

import app.trackevolution.core.DeepLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The routing table, one layer above `DeepLinkTest` in `:core`.
 *
 * That suite proves a URL parses into the right `DeepLink`; this proves the
 * `DeepLink` reaches the right screen. The join between them is where a link
 * quietly goes nowhere, which is exactly what NS-26's "no dead links" criterion
 * is about.
 */
class RoutesTest {

    @Test
    fun `sends each link to its screen`() {
        assertEquals(Route.Event(7), routeFor(DeepLink.Event(7)))
        assertEquals(Route.EventForm(editId = 7), routeFor(DeepLink.EditEvent(7)))
        assertEquals(Route.Track(3), routeFor(DeepLink.Track(3)))
        assertEquals(Route.Settings, routeFor(DeepLink.Settings))
        // Back from connecting YouTube (NS-46): Settings says the outcome.
        assertEquals(Route.Settings, routeFor(DeepLink.YouTubeConnect("connected")))
        assertEquals(Route.Settings, routeFor(DeepLink.YouTubeConnect("denied")))
        assertEquals(Route.Shared("eric"), routeFor(DeepLink.Shared("eric")))
        // One shared event or session (NS-48): the kind travels as its prefix.
        assertEquals(
            Route.SharedItem("s", "AAAAAAAAAAAAAAAAAAAAAA"),
            routeFor(DeepLink.SharedItem(app.trackevolution.core.model.ItemShareKind.SESSION, "AAAAAAAAAAAAAAAAAAAAAA")),
        )
        // A lap, and two laps compared (NS-56): the same route, by prefix.
        val lap = routeFor(DeepLink.SharedItem(app.trackevolution.core.model.ItemShareKind.LAP, "AAAAAAAAAAAAAAAAAAAAAA"))
        assertEquals(Route.SharedItem("l", "AAAAAAAAAAAAAAAAAAAAAA"), lap)
        val compare = routeFor(DeepLink.SharedItem(app.trackevolution.core.model.ItemShareKind.COMPARE, "AAAAAAAAAAAAAAAAAAAAAA"))
        assertEquals(Route.SharedItem("c", "AAAAAAAAAAAAAAAAAAAAAA"), compare)
        assertEquals(app.trackevolution.core.model.ItemShareKind.COMPARE, (compare as Route.SharedItem).itemKind)
    }

    @Test
    fun `carries a preset track name into the new-event form`() {
        assertEquals(
            Route.EventForm(presetTrack = "Virginia International Raceway (Full)"),
            routeFor(DeepLink.NewEvent("Virginia International Raceway (Full)")),
        )
    }

    @Test
    fun `sends the dashboard nowhere, because that is where an empty stack is`() {
        // Not Route.Dashboard: pushing it would put a second dashboard on top of
        // the one already there.
        assertNull(routeFor(DeepLink.Dashboard))
    }

    @Test
    fun `sends a vehicle link to the car it names`() {
        // This landed on the dashboard while the garage was deferred on Android;
        // NS-31 built it, so a link shared from a desk browser now opens the same
        // car it would there.
        assertEquals(Route.Vehicle(2), routeFor(DeepLink.Vehicle(2)))
    }

    // ---- temp-id remapping -------------------------------------------------

    @Test
    fun `follows an offline-created event to its real id`() {
        assertEquals(Route.Event(42), Route.Event(-1).remapTempId(from = -1, to = 42))
        assertEquals(
            Route.EventForm(editId = 42),
            Route.EventForm(editId = -1).remapTempId(from = -1, to = 42),
        )
        assertEquals(
            Route.Record(eventId = 42),
            Route.Record(eventId = -1).remapTempId(from = -1, to = 42),
        )
        // NS-40: a sheet logged on an event created offline follows it too,
        // keeping its day and the sheet it opened with.
        assertEquals(
            Route.SetupForm(42, 2, startFrom = "{}"),
            Route.SetupForm(-1, 2, startFrom = "{}").remapTempId(from = -1, to = 42),
        )
    }

    /** A lap route carries three ids and any of them can be temp (#268). */
    @Test
    fun `follows each of a lap route's temp ids to its real one`() {
        assertEquals(
            Route.Lap(eventId = 41, sessionId = -2, lapId = 7),
            Route.Lap(eventId = -1, sessionId = -2, lapId = 7).remapTempId(from = -1, to = 41),
        )
        assertEquals(
            Route.Lap(eventId = 41, sessionId = 42, lapId = 7),
            Route.Lap(eventId = 41, sessionId = -2, lapId = 7).remapTempId(from = -2, to = 42),
        )
        assertEquals(
            Route.SessionCompare(eventId = 41, sessionId = 42, lapId = 9),
            Route.SessionCompare(eventId = 41, sessionId = 42, lapId = -4).remapTempId(from = -4, to = 9),
        )
        assertEquals(
            Route.SessionCompare(eventId = 41, sessionId = 42, lapId = null),
            Route.SessionCompare(eventId = -1, sessionId = 42).remapTempId(from = -1, to = 41),
        )
    }

    /** The map viewer (NS-53) follows an offline-created event and session; never a leaderboard lap. */
    @Test
    fun `follows a map route's temp ids to its real ones`() {
        assertEquals(
            Route.TrackMap.session(41, -2, student = null),
            Route.TrackMap.session(-1, -2).remapTempId(from = -1, to = 41),
        )
        assertEquals(
            Route.TrackMap.session(41, 42),
            Route.TrackMap.session(41, -2).remapTempId(from = -2, to = 42),
        )
        assertEquals(
            Route.TrackMap.leaderboardLap(3, 991),
            Route.TrackMap.leaderboardLap(3, 991).remapTempId(from = -1, to = 42),
        )
        assertEquals(8, Route.TrackMap.session(1, 2, student = 8).studentId)
    }

    @Test
    fun `leaves rows it was not about alone`() {
        assertEquals(Route.Event(9), Route.Event(9).remapTempId(from = -1, to = 42))
        assertEquals(Route.Track(-1), Route.Track(-1).remapTempId(from = -1, to = 42))
        assertEquals(Route.Settings, Route.Settings.remapTempId(from = -1, to = 42))
    }

    // ---- the pending handoff ----------------------------------------------

    @Test
    fun `parks a link until something can consume it`() {
        val router = Router()
        assertNull(router.pending.value)

        router.offer(DeepLink.Event(7))
        assertEquals(Route.Event(7), router.pending.value)

        assertEquals(Route.Event(7), router.consume())
        assertNull(router.pending.value)
    }

    @Test
    fun `parks nothing for a link that needs no navigation`() {
        val router = Router()
        router.offer(DeepLink.Dashboard)
        assertNull(router.pending.value)
    }

    @Test
    fun `drops a parked link on sign-out`() {
        val router = Router()
        router.offer(DeepLink.Event(7))
        router.clear()
        assertNull(router.pending.value)
    }

    // ---- share with a coach (NS-38) -----------------------------------------

    @Test
    fun `an invite link lands on the accept screen`() {
        assertEquals(Route.CoachInvite("tok"), routeFor(DeepLink.CoachInvite("tok")))
    }

    @Test
    fun `a student's pages say whose logbook they are, and stay in the Events tab`() {
        assertEquals(7, Route.Student(7).studentId)
        assertEquals(7, Route.Event(5, student = 7).studentId)
        assertEquals(7, Route.Track(3, student = 7).studentId)
        assertEquals(7, Route.CompareLaps(3, student = 7).studentId)
        assertEquals(7, Route.Lap(5, 11, 21, student = 7).studentId)
        assertEquals(7, Route.SessionCompare(5, 11, student = 7).studentId)
        assertEquals(7, Route.StudentVehicle(7, 1).studentId)
        assertNull(Route.Event(5).studentId)
        // A student's car is read from the logbook, not the coach's own Garage.
        assertEquals(AppTab.Events, Route.StudentVehicle(7, 1).tab)
        assertEquals(AppTab.Events, Route.Student(7).tab)
        assertEquals(AppTab.Events, Route.Coaching.tab)
    }

    @Test
    fun `remapping a temp id keeps the student a route belongs to`() {
        assertEquals(Route.Lap(42, 11, 21, student = 7), Route.Lap(-1, 11, 21, student = 7).remapTempId(-1, 42))
        assertEquals(Route.Event(42, student = 7), Route.Event(-1, student = 7).remapTempId(-1, 42))
    }

    @Test
    fun `the sample's pages are nobody's, and stay in the Events tab`() {
        assertNull(Route.Event(5, sample = true).studentId)
        assertNull(Route.Sample.studentId)
        // Its car is read from the sample, not the viewer's own Garage.
        assertEquals(AppTab.Events, Route.SampleVehicle(1).tab)
        assertEquals(AppTab.Events, Route.Sample.tab)
        assertEquals(AppTab.Events, Route.SpreadsheetHelp.tab)
        // An event of the viewer's with the same id is another page.
        assertNotEquals(Route.Event(5), Route.Event(5, sample = true))
    }
}
