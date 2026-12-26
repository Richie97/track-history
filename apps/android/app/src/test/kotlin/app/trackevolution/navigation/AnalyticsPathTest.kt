package app.trackevolution.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/**
 * What Google Analytics is told about a screen (`AppAnalytics`): its shape, in
 * the web's own paths, and never a record id, a share slug or an invite token.
 * iOS's `AnalyticsPathTests` carries the same table.
 */
class AnalyticsPathTest {

    private val table: List<Pair<Route, String>> = listOf(
        Route.Dashboard to "/",
        Route.Event(12) to "/event/:id",
        Route.EventForm() to "/new",
        Route.EventForm(presetTrack = "Road Atlanta") to "/new",
        Route.EventForm(editId = 12) to "/event/:id/edit",
        Route.SetupForm(12, 2) to "/event/:id/setup/:day",
        Route.SetupForm(12, 3, startFrom = "{\"fuel\":12.5}") to "/event/:id/setup/:day",
        Route.Track(3) to "/track/:id",
        Route.CompareLaps(3) to "/track/:id/lap-compare",
        Route.Leaderboard(3) to "/track/:id/leaderboard",
        Route.LeaderboardLap(3, 991) to "/track/:id/leaderboard/:id",
        Route.Settings to "/settings",
        Route.Vehicle(4) to "/vehicle/:id",
        Route.VehicleSetup(4) to "/vehicle/:id/setup",
        Route.VehicleSetup(4, "2026-04-12") to "/vehicle/:id/setup",
        Route.Garage to "/garage",
        Route.Record() to "/record",
        Route.Record(12) to "/record",
        Route.Import(12) to "/import",
        Route.Import(forNewEvent = true) to "/import",
        Route.Shared("eric-r") to "/share/:slug",
        Route.SharedItem("e", "s3cr3tAAAAAAAAAAAAAAAA") to "/share/e/:token",
        Route.SharedItem("s", "s3cr3tAAAAAAAAAAAAAAAA") to "/share/s/:token",
        // NS-56: one lap, and two laps compared.
        Route.SharedItem("l", "s3cr3tAAAAAAAAAAAAAAAA") to "/share/l/:token",
        Route.SharedItem("c", "s3cr3tAAAAAAAAAAAAAAAA") to "/share/c/:token",
        Route.Lap(12, 40, 991) to "/event/:id/lap/:id",
        Route.SessionCompare(12, 40) to "/event/:id/session/:id/compare",
        Route.Wrapped(2026) to "/wrapped/2026",
        Route.Coaching to "/coaching",
        Route.Profile to "/profile",
        Route.CoachInvite("s3cr3t-t0k3n") to "/coach",
        Route.Student(8) to "/student/:id",
        Route.StudentVehicle(8, 4) to "/student/:id/vehicle/:id",
        Route.Event(12, student = 8) to "/student/:id/event/:id",
        Route.Track(3, student = 8) to "/student/:id/track/:id",
        Route.CompareLaps(3, student = 8) to "/student/:id/track/:id/lap-compare",
        Route.Lap(12, 40, 991, student = 8) to "/student/:id/event/:id/lap/:id",
        Route.SessionCompare(12, 40, 991, student = 8) to "/student/:id/event/:id/session/:id/compare",
        Route.TrackDaysGuide to "/guide/track-days",
        // NS-64: the sample logbook, and the page about the web's import.
        Route.SpreadsheetHelp to "/guide/past-track-days",
        Route.Sample to "/sample",
        Route.SampleVehicle(4) to "/sample/vehicle/:id",
        Route.Event(12, sample = true) to "/sample/event/:id",
        Route.Track(3, sample = true) to "/sample/track/:id",
        Route.CompareLaps(3, sample = true) to "/sample/track/:id/lap-compare",
        Route.Lap(12, 40, 991, sample = true) to "/sample/event/:id/lap/:id",
        Route.SessionCompare(12, 40, 991, sample = true) to "/sample/event/:id/session/:id/compare",
        // NS-46: the upload form, a dialog on the web's event page.
        Route.YouTubeUpload(77) to "/event/:id/lap/:id/youtube",
        // NS-53: the web's two map routes.
        Route.TrackMap.session(12, 40) to "/event/:id/session/:id/map",
        Route.TrackMap.session(12, 40, student = 8) to "/student/:id/event/:id/session/:id/map",
        Route.TrackMap.leaderboardLap(3, 991) to "/track/:id/leaderboard/:id/map",
    )

    @Test
    fun `reports each screen by the web's path shape`() {
        for ((route, path) in table) assertEquals(route.toString(), path, route.analyticsPath)
    }

    @Test
    fun `never reports an id, a slug or a token`() {
        for ((route, _) in table) {
            val path = route.analyticsPath
            // Wrapped's year is the one value kept, as on the web.
            if (route !is Route.Wrapped) assertFalse(path, path.any(Char::isDigit))
            assertFalse(path, "eric" in path || "s3cr3t" in path)
        }
    }

    @Test
    fun `an offline-created temp id is an id like any other`() {
        assertEquals("/event/:id", Route.Event(-3).analyticsPath)
    }
}
