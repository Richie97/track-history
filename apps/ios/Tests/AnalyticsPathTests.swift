import TrackEvolutionKit
import XCTest

@testable import TrackEvolution

/// What Google Analytics is told about a screen (`AppAnalytics`): its shape, in
/// the web's own paths, and never a record id, a share slug or an invite token.
/// Android's `AnalyticsPathTest` carries the same table.
@MainActor
final class AnalyticsPathTests: XCTestCase {

    private let table: [(Route, String)] = [
        (.event(12), "/event/:id"),
        (.eventForm(.new(presetTrack: nil)), "/new"),
        (.eventForm(.new(presetTrack: "Road Atlanta")), "/new"),
        (.eventForm(.edit(12)), "/event/:id/edit"),
        (.track(3), "/track/:id"),
        (.leaderboard(trackId: 3), "/track/:id/leaderboard"),
        (.vehicle(4), "/vehicle/:id"),
        (.settings, "/settings"),
        (.record(eventId: nil), "/record"),
        (.record(eventId: 12), "/record"),
        (.importVideo(eventId: 12, incoming: nil), "/import"),
        (.importVideo(eventId: nil, incoming: URL(fileURLWithPath: "/tmp/clip-2026.mp4")), "/import"),
        (.shared(slug: "eric-r"), "/share/:slug"),
        (.sharedItem(kind: .event, token: "s3cr3tT0k3nAAAAAAAAAAA"), "/share/e/:token"),
        (.sharedItem(kind: .session, token: "s3cr3tT0k3nAAAAAAAAAAA"), "/share/s/:token"),
        (.sharedItem(kind: .lap, token: "s3cr3tT0k3nAAAAAAAAAAA"), "/share/l/:token"),
        (.sharedItem(kind: .compare, token: "s3cr3tT0k3nAAAAAAAAAAA"), "/share/c/:token"),
        (.lap(eventId: 12, sessionId: 40, lapId: 991), "/event/:id/lap/:id"),
        (.sessionCompare(eventId: 12, sessionId: 40, lapId: 991), "/event/:id/session/:id/compare"),
        (.sessionCompare(eventId: 12, sessionId: 40, lapId: nil), "/event/:id/session/:id/compare"),
        (.wrapped(year: 2026), "/wrapped/2026"),
        (.coaching, "/coaching"),
        (.profile, "/profile"),
        (.coachInvite(token: "s3cr3t-t0k3n"), "/coach"),
        (.student(id: 8, page: .home), "/student/:id"),
        (.student(id: 8, page: .event(12)), "/student/:id/event/:id"),
        (.student(id: 8, page: .track(3)), "/student/:id/track/:id"),
        (.student(id: 8, page: .lap(eventId: 12, sessionId: 40, lapId: 991)), "/student/:id/event/:id/lap/:id"),
        (.student(id: 8, page: .vehicle(4)), "/student/:id/vehicle/:id"),
        (
            .student(id: 8, page: .sessionCompare(eventId: 12, sessionId: 40, lapId: nil)),
            "/student/:id/event/:id/session/:id/compare"
        ),
        // The sample logbook (NS-64): the web's own routes.
        (.sample(page: .home), "/sample"),
        (.sample(page: .event(12)), "/sample/event/:id"),
        (.sample(page: .track(3)), "/sample/track/:id"),
        (.sample(page: .vehicle(4)), "/sample/vehicle/:id"),
        (.spreadsheetHelp, "/guide/past-track-days"),
        (.trackDaysGuide, "/guide/track-days"),
        (.setupForm(eventId: 12, day: 2, startFrom: nil), "/event/:id/setup/:day"),
        (.setupForm(eventId: 12, day: 3, startFrom: SetupSheet()), "/event/:id/setup/:day"),
        (.vehicleSetup(vehicleId: 4, date: nil), "/vehicle/:id/setup"),
        (.vehicleSetup(vehicleId: 4, date: "2026-04-12"), "/vehicle/:id/setup"),
        (.sessionComment(eventId: 12, sessionId: 40, coachId: 3), "/event/:id/session/:id/comment"),
        (.sessionComment(eventId: 12, sessionId: 40, coachId: nil), "/event/:id/session/:id/comment"),
        (
            .student(id: 8, page: .sessionComment(eventId: 12, sessionId: 40)),
            "/student/:id/event/:id/session/:id/comment"
        ),
        // The racing line on a map (NS-53): the web's own routes.
        (.trackMap(source: .session(eventId: 12, sessionId: 40)), "/event/:id/session/:id/map"),
        (.trackMap(source: .leaderboardLap(trackId: 3, lapId: 991)), "/track/:id/leaderboard/:id/map"),
        (.youtubeUpload(clipId: 77), "/event/:id/lap/:id/youtube"),
        (
            .student(id: 8, page: .trackMap(eventId: 12, sessionId: 40)),
            "/student/:id/event/:id/session/:id/map"
        ),
    ]

    func testReportsEachScreenByTheWebsPathShape() {
        for (route, path) in table {
            XCTAssertEqual(route.analyticsPath, path, "\(route)")
        }
    }

    func testNeverReportsAnIdASlugOrAToken() {
        for (route, _) in table {
            let path = route.analyticsPath
            // Wrapped's year is the one value kept, as on the web.
            if case .wrapped = route {} else {
                XCTAssertFalse(path.contains(where: \.isNumber), path)
            }
            XCTAssertFalse(path.contains("eric") || path.contains("s3cr3t"), path)
        }
    }

    /// The router reports what is on top: a window-owning route, else the top of
    /// the visible tab's stack, else that tab's root.
    func testTheRouterReportsTheScreenOnTop() {
        let router = AppRouter(runsOnMac: false)
        XCTAssertEqual(router.analyticsPath, "/")
        router.tab = .garage
        XCTAssertEqual(router.analyticsPath, "/garage")
        router.push(.vehicle(4))
        XCTAssertEqual(router.analyticsPath, "/vehicle/:id")
        router.tab = .events
        router.push(.event(12))
        router.push(.lap(eventId: 12, sessionId: 40, lapId: 991))
        XCTAssertEqual(router.analyticsPath, "/event/:id/lap/:id")
        router.fullWindow = .record(eventId: 12)
        XCTAssertEqual(router.analyticsPath, "/record")
    }
}
